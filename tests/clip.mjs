// node tests/clip.mjs [dist/pages/vendor/sdxs] or [vocab.json merges.txt]
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { clipTokenizer } from "../pages/clip.js";

const [root = "dist/pages/vendor/sdxs", mergesPath] = process.argv.slice(2);
const dir = existsSync(join(root, "tokenizer/vocab.json")) ? join(root, "tokenizer") : root;
const vocab = JSON.parse(readFileSync(mergesPath ? root : join(dir, "vocab.json"), "utf8"));
const merges = readFileSync(mergesPath ?? join(dir, "merges.txt"), "utf8");
const encode = clipTokenizer(vocab, merges);

// Body IDs from transformers 5.12.1 CLIPTokenizer with the SDXS vocabulary
// and merges at skillsafeai/sdxs-512-dreamshaper-onnx-webgpu b23bf8f4f80.
function check(prompt, body, truncated = false) {
  const result = encode(prompt);
  assert.ok(result.ids instanceof BigInt64Array);
  assert.equal(result.ids.length, 77);
  assert.equal(result.truncated, truncated, prompt);
  assert.deepEqual(
    Array.from(result.ids, Number),
    [49406, ...body, ...Array(76 - body.length).fill(49407)],
    prompt,
  );
}

check("", []);
check(" \n  a PHOTO  of\ta cat ", [320, 1125, 539, 320, 2368]);
check(
  "Geometric racing stripes, teal & gold on charcoal",
  [22419, 3699, 14239, 267, 22821, 261, 2209, 525, 19268],
);
check("It's 2025 — we're racing!", [585, 568, 273, 271, 273, 276, 2005, 649, 982, 3699, 256]);
check("Café 東京 🚀", [15304, 48338, 21078, 361, 13542]);
check("Cafe\u0301", [15304]);
check("👩🏾‍💻", [18800, 10230, 4244, 18135]);
check("<|startoftext|> blue <|endoftext|>", [49406, 1746, 49407]);
check("supercalifragilisticexpialidocious", [1642, 2857, 13093, 2076, 5868, 26850, 835, 639, 38466]);

// Preserve EOS even when truncation splits a multi-token word.
check("a ".repeat(75), Array(75).fill(320));
check("a ".repeat(76), Array(75).fill(320), true);
check("red ".repeat(73) + "東京", [...Array(73).fill(736), 48338, 21078], true);
check("red blue", [736, 1746]);
console.log("PASS SDXS CLIP tokens, Unicode, EOS padding and truncation");
