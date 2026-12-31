/** The reader of a saved link's page (#2476), with no network. Made-up pages only. */
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { guardedFetchStream } from '../http/guarded-fetch.js';
import { PAGE_READ_BYTES, PAGE_TIMEOUT_MS, createPageReader } from './page-words.js';

const URL_READ = 'https://news.example/post/42';
const answer = (html) => ({ stream: Readable.from([Buffer.from(html)]) });
/** The real guard over a made-up site, whose name resolves to a public address. */
const site = (response) => (url, options) =>
  guardedFetchStream(url, { ...options, fetch: async () => response, resolve: async () => ({ address: '93.184.216.34' }), dispatcherFor: () => null });
const page = (body, { status = 200, type = 'text/html; charset=utf-8', ...headers } = {}) =>
  new Response(body, { status, headers: { 'content-type': type, ...headers } });
const HTML =
  '<html><head><title>Example title</title><meta name="description" content="Example description."></head><body>Body words.</body></html>';

describe('createPageReader', () => {
  it('answers the title and the description, and not the body, over a guarded https request', async () => {
    const fetchPage = vi.fn(async () => answer(HTML));
    expect(await createPageReader({ fetchPage })(URL_READ)).toBe('Example title\nExample description.');
    expect(fetchPage).toHaveBeenCalledWith(
      URL_READ,
      expect.objectContaining({ httpsOnly: true, timeoutMs: PAGE_TIMEOUT_MS }),
    );
  });

  it.each([
    ['an error page', 'FETCH_STATUS', page(HTML, { status: 404 })],
    ['a file that is not a page', 'UNSUPPORTED_TYPE', page('%PDF', { type: 'application/pdf' })],
    ['a page that says nothing', null, page('<html></html>')],
  ])('answers nothing for %s', async (_what, code, given) => {
    const log = { warn: vi.fn() };
    expect(await createPageReader({ fetchPage: site(given), log })(URL_READ)).toBe('');
    expect(log.warn.mock.calls.join()).toContain(code ?? '');
    expect(log.warn).toHaveBeenCalledTimes(code ? 1 : 0);
  });

  it('answers nothing when the request fails, and logs neither the address nor the error text', async () => {
    const log = { warn: vi.fn() };
    const fetchPage = async () => {
      throw Object.assign(new Error(`timed out reading ${URL_READ}`), { code: 'FETCH_TIMEOUT' });
    };
    expect(await createPageReader({ fetchPage, log })(URL_READ)).toBe('');
    expect(log.warn.mock.calls).toHaveLength(1);
    expect(log.warn.mock.calls[0][0]).toContain('FETCH_TIMEOUT');
    expect(log.warn.mock.calls[0][0]).not.toContain('news.example');
  });

  it('reads only the start of a long page, then hangs up', async () => {
    const cancel = vi.fn();
    let sent = 0;
    const endless = new ReadableStream({
      pull(controller) {
        controller.enqueue(Buffer.from(sent ? '<div>'.repeat(20_000) : '<title>Example title</title>'));
        sent += 1;
      },
      cancel,
    });
    const long = page(endless, { 'content-length': String(50 * 1024 * 1024) });
    const start = Date.now();
    expect(await createPageReader({ fetchPage: site(long) })(URL_READ)).toBe('Example title');
    expect(Date.now() - start).toBeLessThan(5_000);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(sent * 100_000).toBeLessThan(PAGE_READ_BYTES * 2);
  });

  it('finds a title below a long style block, up to the part it reads', async () => {
    const after = (bytes) => page(`<style>${'a'.repeat(bytes)}</style><title>Late title</title>`);
    expect(await createPageReader({ fetchPage: site(after(300_000)) })(URL_READ)).toBe('Late title');
    expect(await createPageReader({ fetchPage: site(after(PAGE_READ_BYTES)) })(URL_READ)).toBe('');
  });

  it('does not follow a public page that sends it on to a private address', async () => {
    const log = { warn: vi.fn() };
    const fetch = vi.fn(async () => page('', { status: 302, location: 'https://inside.example/' }));
    const resolve = async (host) => ({ address: host === 'inside.example' ? '10.0.0.5' : '93.184.216.34' });
    const fetchPage = (url, options) => guardedFetchStream(url, { ...options, fetch, resolve, dispatcherFor: () => null });
    expect(await createPageReader({ fetchPage, log })(URL_READ)).toBe('');
    // The public page was asked; the private address never was.
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([URL_READ]);
    expect(log.warn).toHaveBeenCalledTimes(1);
  });

  it('never asks a private address, through the real guard', async () => {
    const log = { warn: vi.fn() };
    const read = createPageReader({ log });
    for (const url of ['https://127.0.0.1/', 'https://169.254.169.254/latest', 'http://news.example/', 'https://localhost/'])
      expect(await read(url)).toBe('');
    expect(log.warn).toHaveBeenCalledTimes(4);
  });
});
