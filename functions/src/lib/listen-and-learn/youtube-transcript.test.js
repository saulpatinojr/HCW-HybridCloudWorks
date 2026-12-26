/**
 * A YouTube video turned into text: which links are taken, what is refused
 * before a second is paid for, what ElevenLabs is asked, what each refusal of
 * its own says, and how the text reaches the script writer.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AiFeatureDisabledError } from '../ai/router-base.js';
import { EPISODE_CONTAINER } from './publish.js';
import { generateSourceEpisode } from './source-episode.js';
import { clearSubscriptionCache } from './speech/elevenlabs-account.js';
import { readVideoLengths } from './videos.js';
import {
  MAX_EPISODE_VIDEO_SECONDS,
  MAX_VIDEO_SECONDS,
  SPEECH_TO_TEXT_URL,
  TRANSCRIBE_TIMEOUT_MS,
  WRITE_AND_READ_MS,
  prepareVideos,
  videoLinkError,
  youtubeVideoId,
} from './youtube-transcript.js';

const A = 'AAAAAAAAAA1';
const B = 'BBBBBBBBB_-';
const link = (id) => `https://www.youtube.com/watch?v=${id}`;
const env = { ELEVENLABS_API_KEY: 'test-key', YOUTUBE_API_KEY: 'yt-key' };
const video = (id) => ({ kind: 'video', url: link(id) });
const answer = (body, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

function world({ lengths = { [A]: 600, [B]: 1200 }, reply = () => answer({ text: 'Hello there.' }), ...over } = {}) {
  const deps = {
    readVideoLengths: vi.fn(async () => new Map(Object.entries(lengths))),
    fetchImpl: vi.fn(async (url, options) => reply(options.body)),
  };
  const ai = { modelForTask: vi.fn(async () => ({ provider: 'anthropic' })) };
  const recordUsage = vi.fn(async (rows) => rows);
  const prepare = (videos) => prepareVideos({ videos, ai, env, deps, ...over });
  return { deps, ai, recordUsage, prepare };
}
const failure = (promise) => promise.then(() => expect.unreachable(), (error) => error);

describe('youtubeVideoId', () => {
  it('reads the id from each kind of YouTube video link', () => {
    for (const url of [link(A), `https://youtube.com/watch?v=${A}&t=10s`, `https://m.youtube.com/watch?list=x&v=${A}`, `https://youtu.be/${A}?si=x`, `https://www.youtube.com/shorts/${A}`, `http://youtu.be/${A}`]) {
      expect(youtubeVideoId(url), url).toBe(A);
    }
  });

  it('refuses everything else', () => {
    for (const url of [
      'https://www.youtube.com/watch?v=short',
      `https://www.youtube.com/watch?v=${A}x`,
      'https://www.youtube.com/playlist?list=PL1',
      `https://www.youtube.com/embed/${A}`,
      `https://youtu.be/${A}/more`,
      `https://youtube.com.example.test/watch?v=${A}`,
      `https://example.test/watch?v=${A}`,
      `https://user:pass@www.youtube.com/watch?v=${A}`,
      `https://www.youtube.com:8443/watch?v=${A}`,
      `ftp://www.youtube.com/watch?v=${A}`,
      `file:///watch?v=${A}`,
      'not a link',
      null,
    ]) {
      expect(youtubeVideoId(url), String(url)).toBeNull();
    }
    expect(videoLinkError([{ kind: 'page', url: 'https://example.test' }, video(A)])).toBeNull();
    expect(videoLinkError([{ kind: 'video', url: 'https://youtu.be/x' }])).toMatch(/not a link to one YouTube video/);
  });
});

describe('what is checked before anything is paid for', () => {
  it('does nothing at all without a video', async () => {
    const { deps, ai, prepare } = world();
    expect(await (await prepare([])).transcribe({})).toEqual([]);
    expect(ai.modelForTask).not.toHaveBeenCalled();
    expect(deps.readVideoLengths).not.toHaveBeenCalled();
  });

  it('refuses when the task is off, a key is missing, or a length is unknown or too long', async () => {
    const off = world();
    off.ai.modelForTask.mockRejectedValue(new AiFeatureDisabledError('sourceGrounding'));
    expect((await failure(off.prepare([video(A)]))).name).toBe('AiFeatureDisabledError');

    for (const [over, videos, code, words] of [
      [{ env: { YOUTUBE_API_KEY: 'x' } }, [A], 'not_configured', /ELEVENLABS_API_KEY is not set/],
      [{ env: { ELEVENLABS_API_KEY: 'x' } }, [A], 'youtube_not_configured', /YOUTUBE_API_KEY is not set/],
      [{ lengths: { [A]: 600 } }, [A, B], 'video_length_unknown', /how long video 2 is/],
      [{ lengths: { [A]: 0 } }, [A], 'video_length_unknown', /live stream/],
      [{ lengths: { [A]: MAX_VIDEO_SECONDS + 1 } }, [A], 'video_too_long', /121 minutes long and the limit is 120/],
      [{ lengths: { [A]: MAX_VIDEO_SECONDS, [B]: MAX_EPISODE_VIDEO_SECONDS - MAX_VIDEO_SECONDS + 1 } }, [A, B], 'videos_too_long', /181 minutes long together/],
    ]) {
      const { deps, prepare } = world(over);
      expect(await failure(prepare(videos.map(video)))).toMatchObject({ code, message: expect.stringMatching(words) });
      expect(deps.fetchImpl).not.toHaveBeenCalled();
    }
    const exact = world({ lengths: { [A]: MAX_VIDEO_SECONDS, [B]: MAX_EPISODE_VIDEO_SECONDS - MAX_VIDEO_SECONDS } });
    await expect(exact.prepare([video(A), video(B)])).resolves.toBeDefined();
  });

  it('reads the lengths from the YouTube Data API', async () => {
    const fetchImpl = vi.fn(async () => answer({ items: [{ id: A, contentDetails: { duration: 'PT1H2M3S' } }, { id: B }] }));
    expect(await readVideoLengths([A, B], { apiKey: 'k', fetchImpl })).toEqual(new Map([[A, 3723], [B, 0]]));
    expect(fetchImpl.mock.calls[0][0]).toContain('part=contentDetails');
    expect(await readVideoLengths([A], { apiKey: 'k', fetchImpl: async () => answer({}) })).toEqual(new Map());
  });
});

describe('transcribe', () => {
  it('asks for words only, from an address built from the id, and writes a priced row for each video', async () => {
    const { deps, recordUsage, prepare } = world({
      reply: (form) => answer({ text: ` About ${form.get('source_url').slice(-1)} `, ...(form.get('source_url').endsWith(A) ? { audio_duration_secs: 1800 } : {}) }),
    });
    const odd = { kind: 'video', url: `http://youtu.be/${A}?si=tracking` };
    const { transcribe } = await prepare([video(A), odd, video(B)]);
    expect(await transcribe({ recordUsage })).toEqual([
      { url: link(A), text: 'About 1' },
      { url: odd.url, text: 'About 1' },
      { url: link(B), text: 'About -' },
    ]);
    expect(deps.fetchImpl).toHaveBeenCalledTimes(2);
    const [url, options] = deps.fetchImpl.mock.calls[0];
    expect(url).toBe(SPEECH_TO_TEXT_URL);
    expect(options).toMatchObject({ method: 'POST', headers: { 'xi-api-key': 'test-key' } });
    expect(Object.fromEntries(options.body)).toEqual({
      model_id: 'scribe_v3',
      source_url: link(A),
      tag_audio_events: 'false',
      diarize: 'false',
      timestamps_granularity: 'none',
    });
    const common = { provider: 'elevenlabs', model: 'scribe_v3', source: 'ai:sourceGrounding', product: 'listen-and-learn:video-transcript' };
    expect(recordUsage.mock.calls.map(([rows]) => rows[0])).toEqual([
      { ...common, audioSeconds: 1800, costUsd: 0.1 },
      { ...common, audioSeconds: 1200, costUsd: expect.closeTo(0.0667, 4) },
    ]);
  });

  it('says what to do about each refusal, without the service’s own words', async () => {
    const detail = (status) => ({ detail: { status, message: 'provider words' } });
    for (const [reply, code, words] of [
      [() => answer(detail('missing_permissions'), 401), 'missing_permissions', /edit the key, set Speech to Text to Access/],
      [() => answer('denied', 403), 'missing_permissions', /not allowed to turn speech into text/],
      [() => answer(detail('quota_exceeded'), 401), 'quota_exceeded', /no credits left to turn video 1 into text/],
      [() => answer(detail('bad'), 422), null, /HTTP 422\)\. The video may be private/],
      [() => answer(detail('bad'), 500), null, /HTTP 500\)\.$/],
      [() => answer({ text: '  ' }), 'transcript_empty', /heard no speech in video 1/],
      [() => answer('not json'), 'transcript_empty', /heard no speech/],
      [() => { throw new TypeError('provider words'); }, null, /could not be reached/],
    ]) {
      const { recordUsage, prepare } = world({ reply });
      const error = await failure((await prepare([video(A)])).transcribe({ recordUsage }));
      expect(error.message).toMatch(words);
      expect(error.message).not.toContain('provider words');
      if (code) expect(error.code).toBe(code);
      expect(recordUsage).not.toHaveBeenCalled();
    }
  });

  it('passes a stopped job on as it is', async () => {
    const controller = new AbortController();
    const { recordUsage, prepare } = world({
      signal: controller.signal,
      reply: () => {
        controller.abort();
        throw new DOMException('stopped', 'AbortError');
      },
    });
    expect((await failure((await prepare([video(A)])).transcribe({ recordUsage }))).name).toBe('AbortError');
  });
});

describe('an episode built from videos', () => {
  const page = { kind: 'page', url: 'https://example.com/entra' };
  const voices = { Maya: 'MayaVoice00000000001', Elena: 'ElenaVoice0000000002' };
  const dialogue = { title: 'T', summary: 'S', keyTakeaways: [], dialogue: [{ speaker: 'Maya', text: 'Hello.' }, { speaker: 'Elena', text: 'Hi.' }] };
  const account = (creditsLeft) => ({ tier: 'creator', creditsUsed: 0, creditLimit: creditsLeft, creditsLeft, resetAt: null, overageCredits: 0 });

  beforeEach(() => clearSubscriptionCache());

  function episode({ sources, reply = () => answer({ text: 'The words of the video.' }), left = [100_000], endsAt }) {
    const saved = {};
    const store = {
      createDoc: vi.fn(async (container, doc) => void ((saved[container] ||= []).push(doc))),
      readDoc: vi.fn(async (container, id) => (id === 'podcast_voices' || id === 'listen_and_learn_voices' ? { id, voices, ...voices } : null)),
      upsertDoc: vi.fn(async (container, doc) => void ((saved[container] ||= []).push(doc))),
    };
    const ai = {
      modelForTask: vi.fn(async () => ({})),
      getCostEstimate: () => 0,
      generateGroundedJsonResponse: vi.fn(async () => dialogue),
    };
    const readAccount = vi.fn(async () => account(left.length > 1 ? left.shift() : left[0]));
    const recordUsage = vi.fn(async (rows) => rows.map((row) => ({ ...row, estimatedCostUsd: row.costUsd ?? 0 })));
    const run = generateSourceEpisode({
      platform: 'azure',
      examCode: 'AZ-104',
      title: 'Entra basics',
      sources,
      store,
      storage: { uploadBlob: vi.fn() },
      ai,
      env,
      now: '2026-12-26T10:00:00.000Z',
      endsAt,
      deps: {
        readVideoLengths: async () => new Map([[A, 1800], [B, 1800]]),
        fetchImpl: async () => reply(),
        synthesize: async () => ({ audio: Buffer.from('x'), contentType: 'audio/mpeg', bytes: 1, provider: 'elevenlabs', model: 'eleven_v3' }),
        recordUsage,
        readAccount,
      },
    });
    return { run, ai, saved, recordUsage, readAccount };
  }

  it('hands the router the sources and the words of each video, under the same address', async () => {
    for (const sources of [[page, video(A)], [video(A)]]) {
      const { run, ai } = episode({ sources });
      const report = await run;
      expect(ai.generateGroundedJsonResponse.mock.calls[0][0]).toMatchObject({
        sources,
        transcripts: [{ url: link(A), text: 'The words of the video.' }],
        feature: 'sourceGrounding',
      });
      expect(report).toMatchObject({ sourceCount: sources.length, costUsd: 0.1 });
    }
  });

  it('a page alone sends no transcript and pays for none', async () => {
    const { run, ai, recordUsage } = episode({ sources: [page] });
    await run;
    expect(ai.generateGroundedJsonResponse.mock.calls[0][0].transcripts).toEqual([]);
    expect(recordUsage).toHaveBeenCalledTimes(1);
  });

  it('writes no script when a video gives no transcript, and says why on the episode', async () => {
    const { run, ai, saved } = episode({ sources: [page, video(A)], reply: () => answer({ text: '' }) });
    expect((await failure(run)).code).toBe('transcript_empty');
    expect(ai.generateGroundedJsonResponse).not.toHaveBeenCalled();
    expect(saved[EPISODE_CONTAINER][0]).toMatchObject({ status: 'failed', error: expect.stringMatching(/heard no speech/) });
  });

  it('reads no video the job has no time to finish, and says so', async () => {
    const late = episode({ sources: [video(A), video(B)], endsAt: Date.now() + TRANSCRIBE_TIMEOUT_MS + WRITE_AND_READ_MS - 1000 });
    expect(await failure(late.run)).toMatchObject({ code: 'not_enough_time', message: expect.stringMatching(/too little time left to turn video 1/) });
    expect(late.recordUsage).not.toHaveBeenCalled();
    expect(late.ai.generateGroundedJsonResponse).not.toHaveBeenCalled();
    const early = episode({ sources: [video(A)], endsAt: Date.now() + 25 * 60 * 1000 });
    expect(await early.run).toMatchObject({ generated: 1 });
  });

  it('stops before the script when reading the video used up the credits the voices need', async () => {
    const { run, ai, readAccount, recordUsage } = episode({ sources: [video(A)], left: [100_000, 10] });
    expect((await failure(run)).code).toBe('quota_exceeded');
    expect(readAccount).toHaveBeenCalledTimes(2);
    expect(ai.generateGroundedJsonResponse).not.toHaveBeenCalled();
    // The half hour that was read is still on the ledger.
    expect(recordUsage).toHaveBeenCalledTimes(1);
  });
});
