/**
 * The registered recording link, asked as the host asks it: one memory limit
 * for the whole instance, not a new one for each request.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

const routes = new Map();
const readBlobRangeForDelivery = vi.fn();
vi.mock('@azure/functions', () => ({ app: { http: (name, options) => routes.set(name, options) } }));
vi.mock('../lib/cosmos-client.js', () => ({ readDoc: vi.fn(async () => interview) }));
vi.mock('../lib/blob-storage.js', () => ({
  headBlobForDelivery: vi.fn(async () => ({ contentType: 'audio/mpeg', etag: '"1"', contentLength: MAX_AUDIO_BYTES })),
  readBlobRangeForDelivery: (...args) => readBlobRangeForDelivery(...args),
}));

const { HELD_BYTES_PER_SECOND } = await import('../lib/interviews/audio-delivery.js');
const { signAudioToken } = await import('../lib/interviews/audio-link.js');
const { MAX_AUDIO_BYTES } = await import('../lib/interviews/storage.js');
await import('./interview-audio.js');

const linkId = '00000000-0000-0000-0000-000000000001';
const blobPath = 'audio/int-1/upload-1.mp3';
const interview = { id: 'int-1', type: 'interview', provenance: { audio: { path: blobPath } }, transcription: { plaud: { linkId } } };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('the registered interview recording route', () => {
  it('sends one whole recording at a time, and the next one once the first has gone out', async () => {
    vi.useFakeTimers();
    vi.stubEnv('PREVIEW_SIGNING_SECRET', 'signing-secret');
    const token = signAudioToken('signing-secret', { interviewId: 'int-1', blobPath, linkId, expMs: Date.now() + 3_600_000 });
    const get = () =>
      routes.get('publicGetInterviewAudio').handler(
        { method: 'GET', url: 'https://example.com/api/public/interview-audio', params: { interviewId: 'int-1', file: 'upload-1.mp3' }, query: new URLSearchParams({ t: token }), headers: new Headers() },
        { log: vi.fn(), warn: vi.fn(), error: vi.fn() }
      );
    const finish = [];
    readBlobRangeForDelivery.mockImplementation(() => new Promise((done) => finish.push(() => done({ body: Buffer.from('x'), start: 0, end: 0, totalLength: 1 }))));

    const both = [get(), get()];
    await vi.advanceTimersByTimeAsync(0);
    expect(finish).toHaveLength(1);
    finish[0]();
    expect((await Promise.all(both)).map((res) => res.status)).toEqual([200, 503]);

    await vi.advanceTimersByTimeAsync((MAX_AUDIO_BYTES / HELD_BYTES_PER_SECOND) * 1000);
    const next = get();
    await vi.advanceTimersByTimeAsync(0);
    finish[1]();
    expect((await next).status).toBe(200);
  });
});
