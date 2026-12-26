import { Readable, addAbortSignal } from 'node:stream';

/**
 * A download's bytes in one buffer. Storage says how many are coming, so they
 * go straight into a buffer of that size: joining the pieces at the end would
 * hold every byte twice, and one recording is up to 100 MB. When no size is
 * given, or more arrives than was said, the pieces are joined.
 *
 * `signal` destroys the download when it fires, also between two chunks.
 */
export async function readBody({ contentLength, readableStreamBody }, signal = null) {
  if (signal && readableStreamBody instanceof Readable) addAbortSignal(signal, readableStreamBody);
  const sized = Number.isInteger(contentLength) && contentLength > 0 ? Buffer.allocUnsafe(contentLength) : null;
  const extra = [];
  let filled = 0;
  for await (const chunk of readableStreamBody) {
    if (sized && extra.length === 0 && filled + chunk.length <= sized.length) {
      sized.set(chunk, filled);
      filled += chunk.length;
    } else {
      extra.push(chunk);
    }
  }
  const start = sized ? sized.subarray(0, filled) : null;
  if (extra.length === 0) return start ?? Buffer.alloc(0);
  return Buffer.concat(start ? [start, ...extra] : extra);
}
