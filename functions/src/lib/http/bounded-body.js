/**
 * bounded-body.js — read a JSON request body with a byte limit.
 *
 * Moved here from drafts-handlers.js so the Drafts upload and the Doc Vault
 * read a body the same way. The bytes are counted as they arrive and the read
 * is abandoned the moment the total passes `maxBytes`, so an oversize body is
 * never copied whole here or parsed. (The host has usually loaded the body
 * before the handler runs, HTTP streams being off in this app, so this saves
 * the parse and the second copy, not the first; see public-body.js.) A
 * declared Content-Length over the limit is
 * refused first, without reading anything; a missing or false one changes
 * nothing, because the count is of the bytes received. A request with no
 * readable stream (the test doubles) falls back to request.json().
 * Unparseable JSON, and JSON that is not an object, read as {}.
 *
 * Nothing here logs, and nothing here keeps the body: the caller gets the
 * parsed object or the word that it was too large.
 */

const asObject = (value) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};

/**
 * @param {{ headers?: { get?: Function }, body?: { getReader?: Function }, json?: Function }} request
 * @param {number} maxBytes
 * @returns {Promise<{ tooLarge: true } | { tooLarge: false, body: object }>}
 */
export async function readJsonBodyWithin(request, maxBytes) {
  const declared = Number(request.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return { tooLarge: true };
  const reader = request.body?.getReader?.();
  if (!reader) {
    return { tooLarge: false, body: asObject(await request.json().catch(() => null)) };
  }
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return { tooLarge: true };
    }
    chunks.push(value);
  }
  try {
    return { tooLarge: false, body: asObject(JSON.parse(Buffer.concat(chunks).toString('utf8'))) };
  } catch {
    return { tooLarge: false, body: {} };
  }
}

/**
 * The body as text, read under the same limit and in the same way: a
 * declared Content-Length over the limit is refused unread, and the bytes are
 * counted as they arrive, so the read stops the moment the total passes
 * `maxBytes`. For a caller that must tell unparseable JSON from an object
 * (the MCP route answers a parse error of its own). A request with no
 * readable stream (the test doubles) falls back to request.text(), checked
 * after.
 *
 * @param {{ headers?: { get?: Function }, body?: { getReader?: Function }, text?: Function }} request
 * @param {number} maxBytes
 * @returns {Promise<{ tooLarge: true } | { tooLarge: false, text: string }>}
 */
export async function readTextWithin(request, maxBytes) {
  const declared = Number(request.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return { tooLarge: true };
  const reader = request.body?.getReader?.();
  const chunks = reader ? await readChunksWithin(reader, maxBytes) : [Buffer.from(await textOf(request), 'utf8')];
  const total = chunks ? chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0) : Infinity;
  return total > maxBytes ? { tooLarge: true } : { tooLarge: false, text: withoutBom(Buffer.concat(chunks).toString('utf8')) };
}

/**
 * Text without one leading byte-order mark (U+FEFF). `request.text()` and
 * `request.json()` drop it; a Buffer turned into a string keeps it, and
 * `JSON.parse` then refuses the text. So both ways of reading agree.
 */
export const withoutBom = (text) => (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);

/**
 * The body as raw bytes, under the same limit. A request with no readable
 * stream (the test doubles) falls back to request.arrayBuffer().
 *
 * @param {{ headers?: { get?: Function }, body?: { getReader?: Function }, arrayBuffer?: Function }} request
 * @param {number} maxBytes
 * @returns {Promise<{ tooLarge: true } | { tooLarge: false, bytes: Buffer }>}
 */
export async function readBytesWithin(request, maxBytes) {
  const declared = Number(request.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return { tooLarge: true };
  const reader = request.body?.getReader?.();
  const chunks = reader ? await readChunksWithin(reader, maxBytes) : [Buffer.from((await request.arrayBuffer?.()) ?? [])];
  const bytes = chunks && Buffer.concat(chunks);
  return !bytes || bytes.length > maxBytes ? { tooLarge: true } : { tooLarge: false, bytes };
}

const textOf = async (request) => (typeof request.text === 'function' ? String(await request.text()) : '');

/** The chunks of a stream, or null the moment their total passes `maxBytes` (the stream is cancelled). */
async function readChunksWithin(reader, maxBytes) {
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return chunks;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
}
