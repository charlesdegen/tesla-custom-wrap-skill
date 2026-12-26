// Run against generated files in an isolated, offline browser. See references/workflows.md.
const assert = require('node:assert/strict');
const { readFile, readdir } = require('node:fs/promises');
const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright-core');

async function check(browser, directory, width, height, fallback) {
  const page = await browser.newPage({ viewport: { width, height }, offline: true });
  // Software WebGL on a shared runner can take over 30s to stabilize.
  page.setDefaultTimeout(90000);
  const errors = [],
    requests = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) requests.push(request.url());
  });

  try {
    const path = (name) => resolve(directory, name);
    await page.goto(pathToFileURL(path(fallback ? 'CDN.html' : 'Offline.html')).href);
    await page.waitForFunction(
      () =>
        document.querySelector('#uv').naturalWidth > 0 &&
        !document.querySelector('#status').textContent.includes('Loading'),
    );
    assert.equal(await page.locator('#shell').textContent(), 'Model Y (2025+) Premium');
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

      // Open the neighboring trim first. A rejection must preserve the previous preview.
      const original = await page.locator('#uv').getAttribute('src');
      await page.setInputFiles('#upload', resolve('templates/modely-2025-performance/template.png'));
      await page.waitForFunction(() =>
        document.querySelector('#status').textContent.includes('does not match'),
      );
      assert.equal(await page.locator('#uv').getAttribute('src'), original);
      await page.check('#grid');
      assert.ok(await page.locator('#map canvas').isVisible());
      await page.uncheck('#grid');
      const png = await readFile(path('Pulse.png'));
      const transfer = await page.evaluateHandle((data) => {
        const drop = new DataTransfer();
        drop.items.add(
          new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], 'Pulse.png', { type: 'image/png' }),
        );
        return drop;
      }, png.toString('base64'));
      await page.dispatchEvent('#drop', 'drop', { dataTransfer: transfer });
      await page.waitForFunction(() => document.querySelector('#uv').src.startsWith('blob:'));

      await page.selectOption('#viewpreset', 'right');
      assert.equal(await page.locator('#status').textContent(), '');
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#snapshot')]);
      const image = await readFile(await download.path());
      assert.ok(image.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')));
      const [w, h] = await canvas.evaluate((el) => [el.clientWidth, el.clientHeight]);
      assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [2 * w, 2 * h]);
      assert.deepEqual(requests, [], 'Self-contained HTML attempted a network request');
    }
    assert.deepEqual(errors, []);
    console.log('PASS', width, height, fallback ? 'offline fallback' : 'WebGL, PNG swap and 2x export');
  } finally {
    await page.close();
  }
}

// Compare actual WebGL pixels against the UV picked by a ray through their centers.
// A flipped texture, a swapped side or a second transform in the material fails here.
async function checkPixels(browser, directory, name) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 780 }, offline: true });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) errors.push(request.url());
  });
  try {
    await page.goto(pathToFileURL(resolve(directory, name)).href);
    await page.waitForFunction(() => !document.querySelector('#snapshot').disabled);
    const trimFaces = {
      'cybertruck.html': 822,
      'model3.html': 17480,
      'model3-2024-base.html': 9502,
      'model3-2024-performance.html': 9649,
      'modely.html': 12843,
      'modely-2025-base.html': 12256,
      'modely-2025-premium.html': 5602,
      'modely-2025-performance.html': 4316,
      'modely-l.html': 21154,
      'models-2021.html': 8991,
      'models-2025-plaid.html': 9619,
      'modelx-2021.html': 8280,
    };
    assert.equal(Number(await page.locator('#gl').getAttribute('data-trim-triangles')), trimFaces[name]);
    await page.check('#truecolor');
    for (const side of ['side', 'right']) {
      await page.selectOption('#viewpreset', side);
      const samples = await page.evaluate(async () => {
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const gl = document.querySelector('#gl'),
          box = gl.getBoundingClientRect();
        const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        ctx.canvas.width = gl.width;
        ctx.canvas.height = gl.height;
        ctx.drawImage(gl, 0, 0);
        return [0.41, 0.59].map((fraction) => {
          const x = Math.floor(fraction * box.width),
            y = Math.floor(0.585 * box.height);
          gl.dispatchEvent(
            new PointerEvent('pointermove', { clientX: box.left + x + 0.5, clientY: box.top + y + 0.5 }),
          );
          const text = document.querySelector('#coords').textContent;
          const uv = text.startsWith('x ') && text.match(/\d+/g).map(Number);
          return { uv, rgb: Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3) };
        });
      });
      for (const { uv, rgb } of samples) {
        assert.ok(uv, name + ' ' + side + ' missing door surface');
        const left = name === 'cybertruck.html' ? uv[1] > 384 : uv[0] < 512;
        assert.equal(left, side === 'side', name + ' wrong side');
        const target = [uv[0] >> 2, uv[1] >> 2, 185];
        assert.ok(
          rgb.every((v, i) => Math.abs(v - target[i]) <= 3),
          name + ' ' + side + ' ' + rgb + ' vs ' + target,
        );
      }
    }
    assert.deepEqual(errors, []);
    console.log('PASS', name, 'left/right source pixels');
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
    if (process.argv[3] === '--matrix') {
      const files = (await readdir(directory)).filter((name) => /^(model|cybertruck).*\.html$/.test(name));
      assert.equal(files.length, 12);
      for (const name of files) await checkPixels(browser, directory, name);
      return;
    }
    await check(browser, directory, 1360, 810, false);
    await check(browser, directory, 390, 844, false);
    await check(browser, directory, 1200, 770, true);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
