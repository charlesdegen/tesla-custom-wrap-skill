// Run against generated files in an isolated, offline browser. See references/workflows.md.
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

async function check(browser, directory, width, height, fallback) {
  const page = await browser.newPage({ viewport: {width, height}, offline: true });
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });

  try {
    const path = name => resolve(directory, name);
    await page.goto(pathToFileURL(path(fallback ? 'CDN.html' : 'Offline.html')).href);
    await page.waitForFunction(() => document.querySelector('#uv').naturalWidth > 0 &&
      !document.querySelector('#status').textContent.includes('Loading'));
    assert.equal(await page.locator('#shell').inputValue(), 'suv');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    if (fallback) {
      assert.match(await page.locator('#status').textContent(), /fallback/);
      assert.ok(await page.locator('#fallback').isVisible());
      assert.ok(await page.locator('#snapshot').isDisabled());
    } else {
      assert.equal(await page.locator('#status').textContent(), '');
      const canvas = page.locator('#gl');
      await canvas.waitFor({ state: 'visible' });
      const before = await canvas.screenshot();
      await page.check('#spin');
      await page.selectOption('#viewpreset', 'side');
      assert.equal(await page.isChecked('#spin'), false);
      await page.selectOption('#finish', 'satin');
      await page.check('#truecolor');
      assert.ok(!before.equals(await canvas.screenshot()), 'Camera and material changes had no effect');

      const png = await readFile(path('Pulse.png'));
      const transfer = await page.evaluateHandle(data => {
        const drop = new DataTransfer();
        drop.items.add(new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))],
          'Pulse.png', { type: 'image/png' }));
        return drop;
      }, png.toString('base64'));
      await page.dispatchEvent('#drop', 'drop', { dataTransfer: transfer });
      await page.waitForFunction(() => document.querySelector('#uv').src.startsWith('blob:'));

      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#snapshot')]);
      const image = await readFile(await download.path());
      assert.ok(image.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')));
      const [w, h] = await canvas.evaluate(el => [el.clientWidth, el.clientHeight]);
      assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [2*w, 2*h]);
      assert.deepEqual(requests, [], 'Self-contained HTML attempted a network request');
    }
    assert.deepEqual(errors, []);
    console.log('PASS', width, height, fallback ? 'offline fallback' : 'WebGL, PNG swap and 2x export');
  } finally {
    await page.close();
  }
}

async function main() {
  const directory = process.argv[2] || 'output/browser';
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    await check(browser, directory, 1360, 810, false);
    await check(browser, directory, 390, 844, false);
    await check(browser, directory, 1200, 770, true);
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
