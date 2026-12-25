/**
 * The guarded fetch over HTTP/2. Since undici 8 the pinned Agent offers
 * HTTP/2, so a site that speaks it is read over it. These cases send real
 * requests to a local HTTP/2 server and hold the guard to the same promises:
 * the socket goes to the checked address, a redirect is checked again, and
 * the size and time limits end the read and close the connection.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import http2 from 'node:http2';
import tls from 'node:tls';
import { guardedFetch, guardedFetchStream, pinnedDispatcher } from './guarded-fetch.js';

// The name resolves nowhere, so only the pinned lookup can reach the server.
const HOST = 'pinned.invalid';

/** One DER value: its tag, its length, its content. */
function der(tag, ...parts) {
  const body = Buffer.concat(parts);
  const size = body.length;
  const length = size < 128 ? [size] : size < 256 ? [0x81, size] : [0x82, size >> 8, size & 255];
  return Buffer.concat([Buffer.from([tag, ...length]), body]);
}

/** A certificate for HOST made for this run, so no private key is kept in the repository. */
function selfSigned() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const oid = (hex) => der(0x06, Buffer.from(hex, 'hex'));
  const algorithm = der(0x30, oid('2a8648ce3d040302')); // ecdsa-with-SHA256
  const name = der(0x30, der(0x31, der(0x30, oid('550403'), der(0x0c, Buffer.from(HOST)))));
  const day = (offset) => {
    const iso = new Date(Date.now() + offset * 86400000).toISOString();
    return der(0x18, Buffer.from(`${iso.slice(0, 19).replace(/[-T:]/g, '')}Z`));
  };
  const spki = publicKey.export({ type: 'spki', format: 'der' });
  const serial = createHash('sha256').update(spki).digest().subarray(0, 8);
  serial[0] = (serial[0] & 0x7f) | 0x40;
  const altName = der(0x30, oid('551d11'), der(0x04, der(0x30, der(0x82, Buffer.from(HOST)))));
  const unsigned = der(
    0x30,
    der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, serial),
    algorithm,
    name,
    der(0x30, day(-1), day(1)),
    name,
    spki,
    der(0xa3, der(0x30, altName))
  );
  const signature = der(0x03, Buffer.from([0]), sign('sha256', unsigned, privateKey));
  const cert = der(0x30, unsigned, algorithm, signature).toString('base64');
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: `-----BEGIN CERTIFICATE-----\n${cert.match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`,
  };
}

/** Answers with the method and the body it was sent. */
function echo(request, response) {
  let sent = '';
  request.on('data', (chunk) => (sent += chunk));
  request.on('end', () => response.end(`${request.method} ${sent}`));
}

/** The local site: one answer per path. */
function answer(request, response) {
  switch (request.url) {
    case '/page':
      return echo(request, response);
    case '/redirect': // never ends its own body, which nobody reads
      response.writeHead(302, { location: '/page' });
      return response.write('moved');
    case '/declared': // says it is too large, and sends only the start of it
      response.writeHead(200, { 'content-length': '5000000' });
      return response.write('x');
    case '/large': // says nothing, and is too large
      return response.end('x'.repeat(50000));
    case '/stall': // sends the start and then nothing more
      return response.write('x');
    default:
      return response.writeHead(404).end();
  }
}

describe('the guarded fetch over HTTP/2', () => {
  const trusted = tls.getCACertificates('default');
  const sockets = new Set();
  let server;
  let base;
  let seen;

  beforeAll(async () => {
    const { key, cert } = selfSigned();
    tls.setDefaultCACertificates([...trusted, cert]);
    // HTTP/1.1 is on offer too, as it is on a real site.
    server = http2.createSecureServer({ key, cert, allowHTTP1: true }, (request, response) => {
      seen.push(`${request.httpVersion} ${request.url}`);
      answer(request, response);
    });
    server.on('secureConnection', (socket) => {
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
    base = `https://${HOST}:${server.address().port}`;
  });

  afterAll(() => {
    tls.setDefaultCACertificates(trusted);
    for (const socket of sockets) socket.destroy();
    server.close();
  });

  beforeEach(() => {
    seen = [];
  });

  const options = (extra = {}) => ({
    // The check sees a public address; the socket goes to the local server.
    resolve: vi.fn(async () => ({ address: '93.184.216.34' })),
    dispatcherFor: vi.fn(() => pinnedDispatcher('127.0.0.1')),
    maxBytes: 20000,
    timeoutMs: 5000,
    ...extra,
  });
  const allClosed = () => vi.waitFor(() => expect(sockets.size).toBe(0), { timeout: 2000 });

  it('reads a page, and sends a body', async () => {
    const page = await guardedFetch(`${base}/page`, options());
    expect(page.response.status).toBe(200);
    expect(page.text()).toBe('GET ');
    const sent = await guardedFetch(`${base}/page`, options({ method: 'POST', body: 'hello' }));
    expect(sent.text()).toBe('POST hello');
    expect(seen).toEqual(['2.0 /page', '2.0 /page']);
    await allClosed();
  });

  it('checks and pins the address again on a redirect', async () => {
    const opts = options();
    const { url } = await guardedFetch(`${base}/redirect`, opts);
    expect(url).toBe(`${base}/page`);
    expect(seen).toEqual(['2.0 /redirect', '2.0 /page']);
    expect(opts.resolve).toHaveBeenCalledTimes(2);
    expect(opts.dispatcherFor.mock.calls).toEqual([['93.184.216.34'], ['93.184.216.34']]);
    await allClosed();
  });

  it('refuses a redirect that lands on a private address, before connecting', async () => {
    const resolve = vi
      .fn()
      .mockResolvedValueOnce({ address: '93.184.216.34' })
      .mockResolvedValueOnce({ address: '10.0.0.4' });
    await expect(guardedFetch(`${base}/redirect`, options({ resolve }))).rejects.toMatchObject({
      refused: true,
    });
    expect(seen).toEqual(['2.0 /redirect']);
    await allClosed();
  });

  it.each([
    ['says it is too large', '/declared', 'BODY_TOO_LARGE', {}],
    ['is too large', '/large', 'BODY_TOO_LARGE', {}],
    ['stalls', '/stall', 'FETCH_TIMEOUT', { timeoutMs: 1000 }],
  ])('ends the read and closes the connection when a page %s', async (_what, path, code, extra) => {
    await expect(guardedFetch(`${base}${path}`, options(extra))).rejects.toMatchObject({ code });
    await allClosed();
    const streamed = async () => {
      const { stream } = await guardedFetchStream(`${base}${path}`, options(extra));
      for await (const chunk of stream) expect(chunk.length).toBeGreaterThan(0);
    };
    await expect(streamed()).rejects.toMatchObject({ code });
    await allClosed();
    expect(seen).toEqual([`2.0 ${path}`, `2.0 ${path}`]);
  });
});
