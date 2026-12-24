/** Zip reading with a hard cap on the output, for archives from untrusted sources. */
import { Unzip, UnzipInflate } from 'fflate';

export class InflateLimitError extends Error {}

/** Compressed bytes fed per step: one step can inflate to at most ~1032× this (deflate's max ratio). */
const INFLATE_FEED_BYTES = 4 * 1024;

/**
 * Decompress one archive entry, aborting as soon as its output passes `cap`
 * bytes — a zip bomb is stopped after at most `cap` + ~4 MB, whatever sizes
 * its headers declare. Returns null when the entry is not found.
 */
export function inflateEntryCapped(bytes: Uint8Array, name: string, cap: number): Uint8Array | null {
  const chunks: Uint8Array[] = [];
  let total = 0;
  let done = false;
  const unzip = new Unzip((file) => {
    if (file.name !== name || done) return;
    file.ondata = (err, chunk, final) => {
      if (err) throw err;
      total += chunk.byteLength;
      if (total > cap) throw new InflateLimitError();
      chunks.push(chunk);
      if (final) done = true;
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  for (let off = 0; off < bytes.byteLength && !done; off += INFLATE_FEED_BYTES) {
    const end = Math.min(off + INFLATE_FEED_BYTES, bytes.byteLength);
    unzip.push(bytes.subarray(off, end), end === bytes.byteLength);
  }
  if (!done) return null;
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}
