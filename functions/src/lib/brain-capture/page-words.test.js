/** The reader of a saved link's page (#2476), with no network. Made-up pages only. */
import { describe, expect, it, vi } from 'vitest';
import { PAGE_MAX_BYTES, PAGE_READ_CHARS, PAGE_TIMEOUT_MS, createPageReader } from './page-words.js';

const URL_READ = 'https://news.example/post/42';
const answer = (html, { ok = true, type = 'text/html; charset=utf-8' } = {}) => ({
  response: { ok, headers: { get: (name) => (name === 'content-type' ? type : null) } },
  text: () => html,
});
const HTML =
  '<html><head><title>Example title</title><meta name="description" content="Example description."></head><body>Body words.</body></html>';

describe('createPageReader', () => {
  it('answers the title and the description, and not the body, over a guarded https request', async () => {
    const fetchPage = vi.fn(async () => answer(HTML));
    expect(await createPageReader({ fetchPage })(URL_READ)).toBe('Example title\nExample description.');
    expect(fetchPage).toHaveBeenCalledWith(
      URL_READ,
      expect.objectContaining({ httpsOnly: true, timeoutMs: PAGE_TIMEOUT_MS, maxBytes: PAGE_MAX_BYTES }),
    );
  });

  it.each([
    ['an error page', answer(HTML, { ok: false })],
    ['a file that is not a page', answer('%PDF', { type: 'application/pdf' })],
    ['a page that says nothing', answer('<html></html>')],
  ])('answers nothing for %s', async (_what, given) => {
    expect(await createPageReader({ fetchPage: async () => given })(URL_READ)).toBe('');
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

  it('reads only the start of a page, so one built to be slow stays cheap', async () => {
    const start = Date.now();
    const fetchPage = async () => answer(`<title>Example title</title>${'<div>'.repeat(400_000)}`);
    expect(await createPageReader({ fetchPage })(URL_READ)).toBe('Example title');
    expect(Date.now() - start).toBeLessThan(5_000);
    const late = async () => answer(`${' '.repeat(PAGE_READ_CHARS)}<title>Too late</title>`);
    expect(await createPageReader({ fetchPage: late })(URL_READ)).toBe('');
  });

  it('never asks a private address, through the real guard', async () => {
    const log = { warn: vi.fn() };
    const read = createPageReader({ log });
    for (const url of ['https://127.0.0.1/', 'https://169.254.169.254/latest', 'http://news.example/', 'https://localhost/'])
      expect(await read(url)).toBe('');
    expect(log.warn).toHaveBeenCalledTimes(4);
  });
});
