/**
 * The route Plaud downloads a recording from: bytes for the link the running
 * transcription is using, and the same 404 for everything else, with nothing
 * read before the signature is checked and nothing about the request logged.
 */
import { describe, it, expect, vi } from 'vitest';
import { HELD_BYTES_PER_SECOND, READ_TIMEOUT_MS, createInterviewAudioHandlers, createMemoryBudget } from './audio-delivery.js';
import { AUDIO_LINK_TTL_MS, signAudioToken } from './audio-link.js';
import { MAX_AUDIO_BYTES } from './storage.js';

const secret = 'signing-secret';
const now = Date.parse('2026-12-26T10:00:00Z');
const linkId = '00000000-0000-0000-0000-000000000001';
const blobPath = 'audio/int-1/upload-1.mp3';
const bytes = Buffer.from('0123456789');
const goodToken = signAudioToken(secret, { interviewId: 'int-1', blobPath, linkId, expMs: now + 60_000 });
const working = () => ({
  id: 'int-1',
  type: 'interview',
  provenance: { audio: { path: blobPath } },
  transcription: { status: 'running', plaud: { linkId, audioPath: blobPath } },
});

function makeWorld({ doc = working(), length = bytes.length, env = { PREVIEW_SIGNING_SECRET: secret }, budget = createMemoryBudget() } = {}) {
  const store = { readDoc: vi.fn(async () => doc) };
  const storage = {
    headBlobForDelivery: vi.fn(async () => (length === null ? null : { contentType: 'audio/mpeg', etag: '"1"', contentLength: length })),
    readBlobRangeForDelivery: vi.fn(async (container, path, { start, end }) => {
      const body = bytes.subarray(start, (end ?? bytes.length - 1) + 1);
      return { body, start, end: start + body.length - 1, totalLength: bytes.length };
    }),
  };
  const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const handlers = createInterviewAudioHandlers({ store, storage, env, now: () => now, budget });
  const get = ({ token = goodToken, method = 'GET', range = null, params = { interviewId: 'int-1', file: 'upload-1.mp3' } } = {}) =>
    handlers.getInterviewAudio(
      { method, params, query: new URLSearchParams(token === null ? {} : { t: token }), headers: { get: (name) => (name === 'range' ? range : null) } },
      context
    );
  return { store, storage, context, get };
}

describe('GET public/interview-audio/{interviewId}/{file}', () => {
  it('sends the whole file, never cached', async () => {
    const { get, storage } = makeWorld();
    const res = await get();
    expect(res).toMatchObject({ status: 200, headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': '10', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store' } });
    expect(res.body.toString()).toBe('0123456789');
    expect(storage.readBlobRangeForDelivery).toHaveBeenCalledWith('interviews-audio', blobPath, { start: 0, end: null }, { signal: expect.any(AbortSignal) });
  });

  it('answers HEAD with the size and no bytes, a range with 206, and a range outside the file with 416', async () => {
    const { get, storage } = makeWorld();
    const head = await get({ method: 'HEAD' });
    expect(head).toMatchObject({ status: 200, headers: { 'Content-Length': '10', 'Cache-Control': 'private, no-store' } });
    expect(head.body).toBeUndefined();
    expect(storage.readBlobRangeForDelivery).not.toHaveBeenCalled();
    const part = await get({ range: 'bytes=2-4' });
    expect(part).toMatchObject({ status: 206, headers: { 'Content-Range': 'bytes 2-4/10', 'Content-Length': '3' } });
    expect(part.body.toString()).toBe('234');
    expect((await get({ range: 'bytes=-3' })).body.toString()).toBe('789');
    expect(await get({ range: 'bytes=10-' })).toMatchObject({ status: 416, headers: { 'Content-Range': 'bytes */10' } });
  });

  it('answers one identical 404 to every bad token, before the interview is read', async () => {
    const { get, store, storage, context } = makeWorld();
    const sign = (over) => signAudioToken(secret, { interviewId: 'int-1', blobPath, linkId, expMs: now + 60_000, ...over });
    const answers = [];
    for (const token of [null, 'nonsense', `${goodToken}0`, sign({ expMs: now - 1 }), sign({ expMs: now + AUDIO_LINK_TTL_MS * 2 }), sign({ blobPath: 'audio/int-1/upload-2.mp3' })]) {
      answers.push(await get({ token }));
    }
    answers.push(await get({ params: { interviewId: 'int-2', file: 'upload-1.mp3' } }));
    answers.push(await get({ params: { interviewId: 'int-1', file: 'v1.json' } }));
    answers.push(await get({ params: {} }));
    for (const answer of answers) expect(answer).toEqual({ status: 404, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' }, body: '{"error":"Not found"}' });
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(storage.headBlobForDelivery).not.toHaveBeenCalled();
    for (const level of ['log', 'warn', 'error']) expect(context[level]).not.toHaveBeenCalled();
  });

  it('stops working once the job has ended, another link is in use, the recording changed, or the interview is being deleted', async () => {
    const ended = { ...working(), transcription: { status: 'done' } };
    const other = { ...working(), transcription: { plaud: { linkId: '00000000-0000-0000-0000-000000000002' } } };
    const replaced = { ...working(), provenance: { audio: { path: 'audio/int-1/upload-2.mp3' } } };
    const deleting = { ...working(), provenance: { audio: { path: blobPath, deletedAt: '2026-12-26T09:00:00Z' } } };
    for (const doc of [ended, other, replaced, deleting, { ...working(), type: 'blog' }, { ...working(), provenance: undefined }, null]) {
      const { get, storage } = makeWorld({ doc });
      expect((await get()).status).toBe(404);
      expect(storage.headBlobForDelivery).not.toHaveBeenCalled();
    }
  });

  it('answers 404 with no secret, a missing file, or a file too large to pass through memory', async () => {
    expect((await makeWorld({ env: {} }).get()).status).toBe(404);
    expect((await makeWorld({ length: null }).get()).status).toBe(404);
    const large = makeWorld({ length: MAX_AUDIO_BYTES + 1 });
    expect((await large.get()).status).toBe(404);
    expect(large.storage.readBlobRangeForDelivery).not.toHaveBeenCalled();
  });

  it('answers 404 when the store fails, and logs the kind of failure without its words', async () => {
    const { get, store, context } = makeWorld();
    store.readDoc.mockRejectedValue(Object.assign(new Error(`could not read int-1 with ${goodToken}`), { code: 503 }));
    expect((await get()).status).toBe(404);
    expect(context.error).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(context.error.mock.calls);
    expect(logged).not.toContain('int-1');
    expect(logged).not.toContain(linkId);
  });

  describe('how much one instance holds in memory', () => {
    const slow = (storage) => {
      const waiting = [];
      storage.readBlobRangeForDelivery.mockImplementation((_c, _p, { start, end }) => new Promise((done) => waiting.push(() => done({ body: bytes.subarray(start, (end ?? 9) + 1), start, end: end ?? 9, totalLength: 10 }))));
      return waiting;
    };

    it('is one recording: a second one gets 503 and when to come back, until the first has gone out', async () => {
      const later = vi.fn();
      const { get, storage } = makeWorld({ budget: createMemoryBudget({ limit: 10, later }) });
      const waiting = slow(storage);
      const first = get();
      await vi.waitFor(() => expect(waiting).toHaveLength(1));
      const refused = await get();
      expect(refused).toMatchObject({ status: 503, headers: { 'Retry-After': '20', 'Cache-Control': 'private, no-store' } });
      expect(storage.readBlobRangeForDelivery).toHaveBeenCalledTimes(1);
      expect((await get({ method: 'HEAD' })).status).toBe(200);
      waiting[0]();
      expect((await first).status).toBe(200);
      // The host still has the bytes, so the place is given back a little later.
      expect((await get()).status).toBe(503);
      const [giveBack, ms] = later.mock.calls[0];
      expect(ms).toBe(Math.ceil((10 / HELD_BYTES_PER_SECOND) * 1000));
      giveBack();
      const next = get();
      await vi.waitFor(() => expect(waiting).toHaveLength(2));
      waiting[1]();
      expect((await next).status).toBe(200);
    });

    it('counts a range as the bytes it is, so parts of one file can be fetched side by side', async () => {
      const { get } = makeWorld({ budget: createMemoryBudget({ limit: 10, later: vi.fn() }) });
      expect((await Promise.all([get({ range: 'bytes=0-4' }), get({ range: 'bytes=5-' })])).map((r) => r.status)).toEqual([206, 206]);
      expect((await get({ range: 'bytes=0-0' })).status).toBe(503);
    });

    it('gives the place back at once when nothing was read, and tells a caller with a bad link nothing', async () => {
      const { get, storage } = makeWorld({ budget: createMemoryBudget({ limit: 10, later: vi.fn() }) });
      storage.readBlobRangeForDelivery.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(null);
      expect((await get()).status).toBe(404);
      expect((await get()).status).toBe(404);
      expect((await get()).status).toBe(200);
      expect((await get({ token: 'nonsense' })).status).toBe(404);
    });
  });

  it('refuses to be made without a budget, because one made per request limits nothing', () => {
    expect(() => createInterviewAudioHandlers({ store: {}, storage: {} })).toThrow(/budget is required/);
  });

  it('stops a read storage never finishes, answers 503, and gives its place back', async () => {
    vi.useFakeTimers();
    try {
      const { get, storage } = makeWorld({ budget: createMemoryBudget({ limit: 10 }) });
      storage.readBlobRangeForDelivery.mockImplementationOnce(() => new Promise(() => {}));
      const stuck = get();
      await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS - 1);
      expect(storage.readBlobRangeForDelivery.mock.calls[0][3].signal.aborted).toBe(false);
      expect((await get()).status).toBe(503);
      await vi.advanceTimersByTimeAsync(1);
      expect(await stuck).toMatchObject({ status: 503, headers: { 'Retry-After': '20' } });
      expect(storage.readBlobRangeForDelivery.mock.calls[0][3].signal.aborted).toBe(true);
      expect((await get()).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it('answers 404 when the file vanishes between the two reads', async () => {
    const { get, storage } = makeWorld();
    storage.readBlobRangeForDelivery.mockResolvedValue(null);
    expect((await get()).status).toBe(404);
  });
});
