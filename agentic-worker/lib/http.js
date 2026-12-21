/**
 * Two small pieces of web plumbing the clients share.
 *
 * readCapped reads an answer's body as it arrives and stops at a byte limit, so a
 * server that sends far too much cannot fill the worker's memory first (the
 * timeouts limit how long a read takes, not how much it holds).
 *
 * directFetch is what the model client calls instead of the global fetch. With
 * NODE_USE_ENV_PROXY=1 and HTTP_PROXY or HTTPS_PROXY set, Node's fetch (and its
 * default http agent) send requests through that proxy, even to 127.0.0.1 unless
 * NO_PROXY lists it, which would carry the model key and the prompt off this
 * computer. directFetch uses http agents made here, which never read the proxy
 * settings, so a model call always goes straight to the address given (a test
 * holds this). It follows no redirect: a 3xx answer is returned as it is.
 */
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';

/** The body as text, or null when it is larger than `maxBytes` (the rest is not read). */
export async function readCapped(response, maxBytes) {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await response.body?.cancel().catch(() => {});
    return null;
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Agents of our own: unlike the default one, they never use a proxy from the environment. */
const AGENTS = { 'http:': new http.Agent({ keepAlive: false }), 'https:': new https.Agent({ keepAlive: false }) };
const NO_BODY = new Set([101, 204, 205, 304]);

function toResponse(res) {
  const headers = new Headers();
  for (let i = 0; i + 1 < res.rawHeaders.length; i += 2) headers.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
  const status = res.statusCode >= 200 && res.statusCode <= 599 ? res.statusCode : 502;
  if (NO_BODY.has(status)) {
    res.resume();
    return new Response(null, { status, headers });
  }
  return new Response(Readable.toWeb(res), { status, headers });
}

/**
 * A fetch for the model server: method, headers, body and signal, straight to the
 * address, with no proxy and no redirect. Answers a standard Response.
 */
export function directFetch(input, { method = 'GET', headers = {}, body, signal } = {}) {
  const url = new URL(input);
  const client = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.request(url, { method, headers, agent: AGENTS[url.protocol], signal }, (res) => {
      try {
        resolve(toResponse(res));
      } catch (error) {
        res.destroy();
        reject(error);
      }
    });
    req.on('error', reject);
    req.end(body);
  });
}
