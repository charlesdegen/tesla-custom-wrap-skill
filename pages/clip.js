// SDXS uses CLIP's byte-level BPE with a 77-position context. UTF-8 bytes
// outside the printable ranges are assigned successive code points from U+0100.
const encoder = new TextEncoder();
let next = 256;
const alphabet = Array.from({ length: 256 }, (_, byte) => {
  const direct = (byte >= 33 && byte <= 126) || (byte >= 161 && byte <= 172) || byte >= 174;
  return String.fromCharCode(direct ? byte : next++);
});

const start = "<|startoftext|>";
const end = "<|endoftext|>";
const words = /<\|(?:start|end)oftext\|>|'(?:s|t|re|ve|m|ll|d)|\p{L}+|\p{N}|[^\s\p{L}\p{N}]+/gu;

function bpe(word, ranks) {
  if (word === start || word === end) return [word];
  let parts = Array.from(encoder.encode(word), (byte) => alphabet[byte]);
  parts[parts.length - 1] += "</w>";
  while (parts.length > 1) {
    // Select the highest-priority adjacent pair, then merge all its disjoint
    // occurrences from the left before considering newly adjacent pairs.
    let best = Infinity,
      first,
      second;
    for (let i = 1; i < parts.length; i++) {
      const rank = ranks.get(parts[i - 1] + " " + parts[i]);
      if (rank < best) {
        best = rank;
        first = parts[i - 1];
        second = parts[i];
      }
    }
    if (best === Infinity) break;
    const merged = [];
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] === first && parts[i + 1] === second) {
        merged.push(first + second);
        i++;
      } else merged.push(parts[i]);
    }
    parts = merged;
  }
  return parts;
}

export function clipTokenizer(vocab, mergesText) {
  const [header, ...merges] = mergesText.trim().split(/\r?\n/);
  if (
    header !== "#version: 0.2" ||
    merges.length !== 48894 ||
    vocab[start] !== 49406 ||
    vocab[end] !== 49407
  ) {
    throw new Error("Invalid SDXS tokenizer files.");
  }
  const ranks = new Map(merges.map((pair, rank) => [pair, rank]));
  return (text) => {
    // The source tokenizer_config.json uses EOS for all padding positions.
    const ids = new BigInt64Array(77).fill(BigInt(vocab[end]));
    ids[0] = BigInt(vocab[start]);
    let position = 1;
    const normalized = text.normalize("NFC").toLowerCase();
    for (const [word] of normalized.matchAll(words)) {
      for (const token of bpe(word, ranks)) {
        if (position === ids.length - 1) return { ids, truncated: true };
        ids[position++] = BigInt(vocab[token] ?? vocab[end]);
      }
    }
    return { ids, truncated: false };
  };
}
