/**
 * streamed-body.test-helper.js — a request body that arrives in pieces, for
 * tests of a size limit. It hands out 1 KiB at a time and remembers how much
 * was taken and whether the reader gave up, so a test can show that a route
 * stopped reading at its limit and did not take the whole body first.
 */

const CHUNK_BYTES = 1024;

/**
 * @param {string|Buffer} content - the whole body
 * @param {{ chunkBytes?: number }} [options] - the size of each piece; Infinity
 *   hands the whole body over as one piece, which is what the host does when
 *   it has already loaded the request
 * @returns {{ body: { getReader: Function }, taken: () => number, cancelled: () => boolean }}
 */
export function streamedBody(content, { chunkBytes = CHUNK_BYTES } = {}) {
  const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  let offset = 0;
  let gaveUp = false;
  const reader = {
    read: async () => {
      if (gaveUp || offset >= bytes.length) return { done: true, value: undefined };
      const value = bytes.subarray(offset, offset + chunkBytes);
      offset += value.byteLength;
      return { done: false, value };
    },
    cancel: async () => {
      gaveUp = true;
    },
  };
  return { body: { getReader: () => reader }, taken: () => offset, cancelled: () => gaveUp };
}

/** JSON text of about `bytes` bytes: one field padded to size. */
export const jsonOfBytes = (bytes, extra = {}) => JSON.stringify({ ...extra, padding: 'x'.repeat(bytes) });
