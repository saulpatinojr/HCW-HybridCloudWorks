/**
 * public-body.js — the body of a route anyone can call is read under a limit.
 */
import { describe, it, expect, vi } from 'vitest';
import { readTextWithin, withoutBom } from './bounded-body.js';
import { BODY_TOO_LARGE_MESSAGE, bodyTooLargeResponse, readJsonUnder, readPublicJson } from './public-body.js';
import { jsonOfBytes, streamedBody } from './streamed-body.test-helper.js';

const LIMIT = 4 * 1024;
const context = () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn(), invocationId: 'inv-1' });
const headers = (values = {}) => ({ get: (name) => values[String(name).toLowerCase()] ?? null });
const logged = (ctx) => [ctx.log, ctx.warn, ctx.error].flatMap((fn) => fn.mock.calls.flat()).join('\n');

describe('readPublicJson', () => {
  it('parses a body under the limit, whatever its JSON type', async () => {
    const small = streamedBody(JSON.stringify({ email: 'reader@example.com' }));
    expect(await readPublicJson({ headers: headers(), body: small.body }, context(), LIMIT)).toEqual({
      body: { email: 'reader@example.com' },
    });
    const list = streamedBody('[1,2]');
    expect(await readPublicJson({ headers: headers(), body: list.body }, context(), LIMIT)).toEqual({ body: [1, 2] });
  });

  it('stops reading at the limit and answers 413 before any of the body is parsed', async () => {
    const big = streamedBody(jsonOfBytes(64 * 1024, { secretWord: 'do-not-log-me' }));
    const ctx = context();
    const read = await readPublicJson({ headers: headers(), body: big.body }, ctx, LIMIT);

    expect(read.tooLarge).toBe(true);
    expect(read.response.status).toBe(413);
    expect(JSON.parse(read.response.body)).toEqual({ ok: false, error: BODY_TOO_LARGE_MESSAGE, correlationId: 'inv-1' });
    // One piece past the limit at most, then the read is given up.
    expect(big.taken()).toBeLessThanOrEqual(LIMIT + 1024);
    expect(big.cancelled()).toBe(true);
  });

  it('refuses a body that arrives as one piece larger than the limit', async () => {
    // The shape the host most likely delivers: the whole request, already loaded.
    const whole = streamedBody(jsonOfBytes(64 * 1024, { email: 'reader@example.com' }), { chunkBytes: Infinity });
    const read = await readPublicJson({ headers: headers(), body: whole.body }, context(), LIMIT);
    expect(read.tooLarge).toBe(true);
    expect(read.response.status).toBe(413);
    expect(read.body).toBeUndefined();
  });

  it('decodes a character whose bytes are split across two pieces', async () => {
    // "é" is two bytes and "€" is three; one byte at a time splits both.
    const text = JSON.stringify({ name: 'Zoé', price: '5 €' });
    const split = streamedBody(text, { chunkBytes: 1 });
    expect(await readPublicJson({ headers: headers(), body: split.body }, context(), LIMIT)).toEqual({
      body: { name: 'Zoé', price: '5 €' },
    });
  });

  it('reads JSON that starts with a byte-order mark, as request.json() did', async () => {
    const withMark = streamedBody(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('{"email":"reader@example.com"}')]));
    expect(await readPublicJson({ headers: headers(), body: withMark.body }, context(), LIMIT)).toEqual({
      body: { email: 'reader@example.com' },
    });
    // One mark only: a second one is part of the text, and that is not JSON.
    const twoMarks = streamedBody('\uFEFF\uFEFF{"a":1}');
    expect((await readPublicJson({ headers: headers(), body: twoMarks.body }, context(), LIMIT)).malformed).toBe(true);
  });

  it('refuses a declared length over the limit before reading a byte', async () => {
    const big = streamedBody(jsonOfBytes(64 * 1024));
    const request = { headers: headers({ 'content-length': String(LIMIT + 1) }), body: big.body };
    expect((await readPublicJson(request, context(), LIMIT)).tooLarge).toBe(true);
    expect(big.taken()).toBe(0);
  });

  it('logs the refusal as a warning with a code, and nothing of the body', async () => {
    const big = streamedBody(jsonOfBytes(64 * 1024, { secretWord: 'do-not-log-me' }));
    const ctx = context();
    await readPublicJson({ headers: headers(), body: big.body }, ctx, LIMIT);
    expect(ctx.error).not.toHaveBeenCalled();
    expect(ctx.warn).toHaveBeenCalledTimes(1);
    expect(logged(ctx)).toContain('code=BODY_TOO_LARGE');
    expect(logged(ctx)).not.toMatch(/do-not-log-me|padding|xxxx/);
  });

  it('says malformed for a body that is not JSON, or is empty', async () => {
    const bad = streamedBody('{not json');
    expect(await readPublicJson({ headers: headers(), body: bad.body }, context(), LIMIT)).toEqual({
      body: null,
      malformed: true,
    });
    expect(await readPublicJson({ headers: headers(), text: async () => '' }, context(), LIMIT)).toEqual({
      body: null,
      malformed: true,
    });
  });

  it('measures a body that has text() and no stream after reading it', async () => {
    const request = { headers: headers(), text: async () => jsonOfBytes(LIMIT) };
    expect((await readPublicJson(request, context(), LIMIT)).tooLarge).toBe(true);
  });

  it('reads a request that has only json(), and still holds its declared length to the limit', async () => {
    const jsonOnly = (declared) => ({
      headers: headers(declared ? { 'content-length': declared } : {}),
      json: async () => ({ token: 't' }),
    });
    expect(await readPublicJson(jsonOnly(), context(), LIMIT)).toEqual({ body: { token: 't' } });
    expect((await readPublicJson(jsonOnly(String(LIMIT + 1)), context(), LIMIT)).tooLarge).toBe(true);
    const throws = { headers: headers(), json: async () => { throw new SyntaxError('Unexpected token'); } };
    expect(await readPublicJson(throws, context(), LIMIT)).toEqual({ body: null, malformed: true });
  });

  it('treats a stream that fails part-way as no body, not as a thrown error', async () => {
    const failing = { getReader: () => ({ read: async () => { throw new Error('socket closed'); }, cancel: async () => {} }) };
    expect(await readPublicJson({ headers: headers(), body: failing }, context(), LIMIT)).toEqual({
      body: null,
      malformed: true,
    });
  });
});

describe('readJsonUnder', () => {
  it('answers too large with no response attached, for a route that must not answer an error', async () => {
    const big = streamedBody(jsonOfBytes(64 * 1024));
    expect(await readJsonUnder({ headers: headers(), body: big.body }, LIMIT)).toEqual({ tooLarge: true });
  });
});

describe('bodyTooLargeResponse', () => {
  it('is the error door’s shape with a reference number', () => {
    const response = bodyTooLargeResponse(context());
    expect(response.status).toBe(413);
    expect(response.headers).toMatchObject({ 'Content-Type': 'application/json', 'X-Correlation-ID': 'inv-1' });
  });

  it('works without a context', () => {
    expect(bodyTooLargeResponse(undefined).status).toBe(413);
  });
});

describe('the byte-order mark and the bounded text reader', () => {
  it('drops one leading mark and leaves every other text alone', () => {
    expect(withoutBom('\uFEFF{"a":1}')).toBe('{"a":1}');
    expect(withoutBom('{"a":1}')).toBe('{"a":1}');
    expect(withoutBom('')).toBe('');
    expect(withoutBom('a\uFEFFb')).toBe('a\uFEFFb');
  });

  it('gives every caller of readTextWithin text that JSON.parse takes', async () => {
    const withMark = streamedBody('\uFEFF{"jsonrpc":"2.0"}');
    const read = await readTextWithin({ headers: headers(), body: withMark.body }, LIMIT);
    expect(JSON.parse(read.text)).toEqual({ jsonrpc: '2.0' });
  });
});
