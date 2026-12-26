import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addIntroMusic } from './add-intro.js';
import { composeIntro, musicRefusal } from './compose.js';
import { COPYRIGHT_FOUND, describeMusic, descriptionFrom, uploadRefusal } from './describe.js';
import { createIntroMusicHandlers } from './handlers.js';
import { runDescribeMusicJob, runIntroMusicJob } from './job.js';
import { creditsFor, parseIntroPayload, trackFile } from './model.js';
import { channelsOf, introFromPcm, resample } from './sound.js';

const NOW = new Date('2026-12-26T10:00:00Z');
const PROMPT = 'Warm piano with a soft beat';
const A = '20261226090000aaaaaa';
const B = '20261226091500bbbbbb';

/** A steady tone as raw samples. */
function tone({ sampleRate = 48_000, seconds = 3, channels = 1, hertz = 440, height = 8000 } = {}) {
  const frames = sampleRate * seconds;
  const pcm = Buffer.alloc(frames * channels * 2);
  for (let i = 0; i < frames; i += 1) {
    const value = Math.round(height * Math.sin((2 * Math.PI * hertz * i) / sampleRate));
    for (let c = 0; c < channels; c += 1) pcm.writeInt16LE(value, (i * channels + c) * 2);
  }
  return pcm;
}

describe('sound', () => {
  it('works out one channel or two from the length, and refuses anything else', () => {
    expect(channelsOf(tone().length, 48_000, 3)).toBe(1);
    expect(channelsOf(tone({ channels: 2 }).length, 48_000, 3)).toBe(2);
    expect(channelsOf(10, 48_000, 3)).toBeNull();
    expect(channelsOf(tone({ channels: 4 }).length, 48_000, 3)).toBeNull();
  });

  it('keeps the pitch and the height when the rate changes', () => {
    const samples = Float32Array.from({ length: 4800 }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / 48_000));
    const out = resample(samples, 48_000, 44_100);
    expect(out).toHaveLength(4410);
    for (let i = 100; i < 4300; i += 37) expect(out[i]).toBeCloseTo(Math.sin((2 * Math.PI * 1000 * i) / 44_100), 1);
  });

  it.each([1, 2])('makes an MP3 of the music and a short silence, from %i channel(s)', (channels) => {
    const intro = introFromPcm(tone({ channels }), { sampleRate: 48_000, seconds: 3 });
    // MPEG-1 layer III, 64 kbps, 44.1 kHz, one channel: what every episode is.
    expect(intro.audio[0]).toBe(0xff);
    expect(intro.audio[1] & 0xfe).toBe(0xfa);
    expect(intro.audio[2] & 0xfc).toBe(0x50);
    expect(intro.audio[3] & 0xc0).toBe(0xc0);
    expect((intro.audio.length * 8) / 64_000).toBeCloseTo(3.4, 0);
    expect(intro.durationSeconds).toBe(3);
  });

  it('refuses silence and bytes that are not the sound asked for', () => {
    expect(introFromPcm(Buffer.alloc(48_000 * 2 * 3), { sampleRate: 48_000, seconds: 3 })).toBeNull();
    expect(introFromPcm(Buffer.from('ID3 not samples'), { sampleRate: 48_000, seconds: 3 })).toBeNull();
  });
});

describe('composeIntro', () => {
  const account = (over = {}) => ({ character_count: 0, character_limit: 1000, tier: 'creator', status: 'active', ...over });
  const answers = ({ subscription = account(), music }) =>
    vi.fn(async (url, init) => {
      if (String(url).includes('/subscription')) return new Response(JSON.stringify(subscription));
      return music(String(url), JSON.parse(init.body));
    });
  let n = 0;
  const compose = (fetchImpl, over = {}) => {
    n += 1;
    return composeIntro({ prompt: PROMPT, seconds: 3, env: { ELEVENLABS_API_KEY: `key-${n}` }, fetchImpl, sleep: async () => {}, ...over });
  };
  const musicCalls = (fetchImpl) => fetchImpl.mock.calls.filter(([url]) => String(url).includes('/v1/music'));

  it('asks for an instrumental of the length wanted and reports what was billed', async () => {
    const fetchImpl = answers({ music: () => new Response(tone(), { headers: { 'character-cost': '44' } }) });
    const onSpent = vi.fn(async () => {});
    const made = await compose(fetchImpl, { onSpent });
    expect(made).toMatchObject({ credits: 44, creditsEstimated: false, durationSeconds: 3 });
    expect(onSpent.mock.calls).toEqual([[{ credits: 44, creditsEstimated: false }]]);
    const [[url, init]] = musicCalls(fetchImpl);
    expect(url).toContain('output_format=pcm_48000');
    expect(JSON.parse(init.body)).toEqual({ prompt: PROMPT, music_length_ms: 3000, force_instrumental: true, model_id: 'music_v2_5' });
  });

  it('tries the lower rate when the plan does not offer the first', async () => {
    const fetchImpl = answers({
      music: (url) =>
        url.includes('48000')
          ? new Response(JSON.stringify({ detail: { message: 'output_format pcm_48000 needs a higher plan' } }), { status: 403 })
          : new Response(tone({ sampleRate: 24_000 })),
    });
    expect(await compose(fetchImpl)).toMatchObject({ credits: creditsFor(3), creditsEstimated: true });
    expect(musicCalls(fetchImpl)).toHaveLength(2);
  });

  it('sends nothing on the free plan, without the credits, or without a key', async () => {
    const music = () => new Response(tone());
    for (const [subscription, sentence] of [
      [account({ tier: 'free' }), /paid ElevenLabs plan/],
      [account({ character_count: 990 }), /this music needs 45/],
    ]) {
      const fetchImpl = answers({ subscription, music });
      await expect(compose(fetchImpl)).rejects.toThrow(sentence);
      expect(musicCalls(fetchImpl)).toHaveLength(0);
    }
    await expect(compose(answers({ music }), { env: {} })).rejects.toThrow(/not configured/);
  });

  it('records the charge even when the answer is not usable music', async () => {
    const onSpent = vi.fn(async () => {});
    await expect(compose(answers({ music: () => new Response('nope') }), { onSpent })).rejects.toThrow(/not with music/);
    expect(onSpent).toHaveBeenCalledTimes(1);
  });

  it('records the charge when the download breaks', async () => {
    const onSpent = vi.fn(async () => {});
    const broken = () => {
      const response = new Response(null, { headers: { 'character-cost': '51' } });
      response.arrayBuffer = async () => { throw new Error('cut off'); };
      return response;
    };
    await expect(compose(answers({ music: broken }), { onSpent })).rejects.toThrow();
    expect(onSpent.mock.calls).toEqual([[{ credits: 51, creditsEstimated: false }]]);
  });

  it('says what to do about each refusal, never in ElevenLabs’ words', () => {
    const body = (detail) => JSON.stringify({ detail });
    const said = (status, detail) => musicRefusal(status, body(detail)).error.message;
    expect(said(401, { status: 'missing_permissions', message: 'missing music_generation' })).toMatch(/Turn it on for this key/);
    expect(said(400, { status: 'bad_prompt', message: 'SECRET' })).toMatch(/without naming an artist/);
    expect(said(422, { message: 'SECRET' })).not.toContain('SECRET');
    expect(said(401, { status: 'quota_exceeded' })).toMatch(/out of credit/);
    expect(musicRefusal(503, '').retryable).toBe(true);
  });
});

describe('describeMusic', () => {
  const PLAN = { chunks: [{ positive_styles: ['warm piano', ' slow\n tempo ', 7] }, { positive_styles: ['Warm Piano', 'soft beat'] }] };
  const describeWith = (upload, over = {}) => {
    const fetchImpl = vi.fn(async (url, init) =>
      String(url).includes('/subscription')
        ? new Response(JSON.stringify({ character_count: 0, character_limit: 1000, tier: 'creator', status: 'active' }))
        : upload(url, init)
    );
    const env = { ELEVENLABS_API_KEY: `describe-${Math.random()}` };
    return { fetchImpl, made: describeMusic({ audio: Buffer.from('mp3'), durationSeconds: 5, env, fetchImpl, sleep: async () => {}, ...over }) };
  };

  it('sends the file as a form and answers with its styles, once each', async () => {
    const onSpent = vi.fn(async () => {});
    const { fetchImpl, made } = describeWith(() => Response.json({ song_id: 's', composition_plan: PLAN }), { onSpent });
    expect(await made).toEqual({ description: 'warm piano, slow tempo, soft beat', credits: 75, creditsEstimated: true });
    expect(onSpent).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls.at(-1);
    expect(url).toBe('https://api.elevenlabs.io/v1/music/upload');
    // The boundary is fetch's to write, so no content type is set here.
    expect(init.headers['Content-Type']).toBeUndefined();
    expect(init.body.get('extract_composition_plan')).toBe('music_v2_5');
    expect(await init.body.get('file').text()).toBe('mp3');
  });

  it('counts half the credits when copyrighted music is found, and says so', async () => {
    const onSpent = vi.fn(async () => {});
    const { made } = describeWith(() => Response.json({ detail: { message: 'Copyright SECRET' } }, { status: 400 }), { onSpent });
    await expect(made).rejects.toThrow(/copyrighted music/);
    expect(onSpent.mock.calls).toEqual([[{ credits: 38, creditsEstimated: true }]]);
  });

  it('counts the charge when the answer says too little', async () => {
    for (const answer of [{}, { composition_plan: { chunks: [] } }, { composition_plan: { chunks: [{ positive_styles: ['jazz'] }] } }]) {
      const onSpent = vi.fn(async () => {});
      await expect(describeWith(() => Response.json(answer), { onSpent }).made).rejects.toThrow(/could not describe/);
      expect(onSpent).toHaveBeenCalledTimes(1);
    }
    await expect(describeWith(() => new Response('not json')).made).rejects.toThrow(/could not describe/);
  });

  it('keeps the description inside the box', () => {
    const many = Array.from({ length: 50 }, (_, i) => `a rather long style number ${i}`);
    const text = descriptionFrom({ chunks: [{ positive_styles: many }] });
    expect(text.length).toBeLessThanOrEqual(500);
    expect(text).toMatch(/style number \d+$/);
    expect(descriptionFrom({ chunks: 'no' })).toBeNull();
  });

  it('tells the refusals apart, never in ElevenLabs’ words', () => {
    const read = (status, detail) => uploadRefusal(status, JSON.stringify({ detail })).error;
    expect(read(422, { message: 'copyrighted' }).code).toBe(COPYRIGHT_FOUND);
    expect(read(422, { message: 'SECRET' }).message).toMatch(/did not accept this file/);
    for (const [status, detail] of [[401, { status: 'missing_permissions' }], [403, { message: 'SECRET' }]]) {
      expect(read(status, detail).message).toMatch(/only on its larger plans/);
    }
    expect(read(401, { status: 'quota_exceeded' }).message).toMatch(/out of credit/);
    expect(uploadRefusal(503, '').retryable).toBe(true);
  });
});

describe('the record', () => {
  let doc;
  let files;
  let usage;
  let version;
  const store = {
    readDoc: vi.fn(async () => (doc ? structuredClone(doc) : null)),
    createDoc: vi.fn(async (_container, next) => {
      if (doc) throw Object.assign(new Error('exists'), { code: 409 });
      version += 1;
      doc = { ...structuredClone(next), _etag: `v${version}` };
    }),
    replaceDocIfMatch: vi.fn(async (_container, next) => {
      if (next._etag !== doc._etag) throw Object.assign(new Error('changed'), { code: 412 });
      version += 1;
      doc = { ...structuredClone(next), _etag: `v${version}` };
    }),
    upsertDoc: vi.fn(async (container, row) => container === 'ai_usage' && usage.push(row)),
  };
  const storage = {
    uploadBlob: vi.fn(async (_c, path, body) => files.set(path, body)),
    deleteBlob: vi.fn(async (_c, path) => files.delete(path)),
    readBlobForDelivery: vi.fn(async (_c, path) => (files.has(path) ? { body: files.get(path) } : null)),
  };
  const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), invocationId: 'i' };
  const track = (id) => ({ id, prompt: PROMPT, durationSeconds: 5, credits: 75, madeAt: 'x' });

  beforeEach(() => {
    vi.clearAllMocks();
    doc = null;
    files = new Map();
    usage = [];
    version = 0;
  });

  describe('the make-intro-music job', () => {
    const compose = () =>
      vi.fn(async ({ onSpent }) => {
        await onSpent({ credits: 75, creditsEstimated: true });
        return { audio: Buffer.from('music'), durationSeconds: 5, credits: 75, creditsEstimated: true };
      });
    const run = (options = {}) =>
      runIntroMusicJob(
        { prompt: PROMPT, seconds: 5 },
        { store, storage, ai: { getCostEstimate: () => 0.01, isPriced: () => true }, job: { id: 'j' }, now: () => NOW, compose: compose(), ...options }
      );

    it('keeps the music as a draft, and never touches the saved one or the switches', async () => {
      doc = { id: 'intro_music', _etag: 'v0', draft: track(B), saved: track(A), useFor: { podcast: true } };
      files.set(trackFile(A), 'a').set(trackFile(B), 'b');
      const { trackId } = await run();
      expect(doc).toMatchObject({ run: null, draft: { id: trackId }, saved: { id: A }, useFor: { podcast: true, learning: false } });
      expect([...files.keys()].sort()).toEqual([trackFile(A), trackFile(trackId)].sort());
      expect(usage).toMatchObject([{ source: 'intro-music', completionTokens: 75, provider: 'elevenlabs' }]);
    });

    it('pays once when two presses arrive together', async () => {
      const made = compose();
      const results = await Promise.allSettled([run({ compose: made }), run({ compose: made, job: { id: 'other' } })]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(made).toHaveBeenCalledTimes(1);
    });

    it('stores a sentence when it fails', async () => {
      await expect(run({ compose: async () => { throw new Error('raw words'); } })).rejects.toThrow();
      expect(doc.run.status).toBe('failed');
      expect(doc.run.error).not.toContain('raw words');
    });

    it('checks the description and the length', () => {
      expect(parseIntroPayload({ prompt: `  ${PROMPT}\n`, seconds: 3 })).toEqual({ value: { prompt: PROMPT, seconds: 3 } });
      for (const bad of [null, { prompt: 'short', seconds: 5 }, { prompt: 'x'.repeat(501), seconds: 5 }, { prompt: PROMPT, seconds: 11 }, { prompt: PROMPT, seconds: 2 }, { prompt: PROMPT, seconds: '5' }]) {
        expect(parseIntroPayload(bad).error).toBeTruthy();
      }
    });
  });

  describe('the describe-intro-music job', () => {
    const own = (id) => ({ id, source: 'upload', durationSeconds: 5, madeAt: 'x' });
    const run = (trackId, options = {}) =>
      runDescribeMusicJob(
        { trackId },
        {
          store,
          storage,
          ai: { getCostEstimate: () => 0.01, isPriced: () => true },
          job: { id: 'j' },
          now: () => NOW,
          describe: vi.fn(async ({ onSpent }) => {
            await onSpent({ credits: 75, creditsEstimated: true });
            return { description: 'warm piano, slow tempo', credits: 75 };
          }),
          ...options,
        }
      );

    it('puts the description on the file it was asked about, and leaves the file', async () => {
      doc = { id: 'intro_music', _etag: 'v0', draft: own(B), saved: track(A), useFor: { podcast: true } };
      files.set(trackFile(A), 'a').set(trackFile(B), 'b');
      await run(B);
      expect(doc).toMatchObject({ run: null, draft: { id: B, description: 'warm piano, slow tempo' }, saved: { id: A }, useFor: { podcast: true } });
      expect(files.size).toBe(2);
      expect(usage).toMatchObject([{ source: 'intro-music', completionTokens: 75 }]);
    });

    it('says so when the music was replaced while it was being described', async () => {
      doc = { id: 'intro_music', _etag: 'v0', draft: track(A), saved: own(B) };
      files.set(trackFile(A), 'a').set(trackFile(B), 'b');
      const describe = async () => {
        doc = { ...doc, draft: null, saved: track(A) };
        return { description: 'warm piano, slow tempo', credits: 75 };
      };
      await expect(run(B, { describe })).rejects.toThrow(/removed or replaced/);
      expect(doc.run).toMatchObject({ status: 'failed', kind: 'describe', trackId: B });
    });

    it('sends nothing for music that is gone, was made here, or while other work runs', async () => {
      const describe = vi.fn();
      doc = { id: 'intro_music', _etag: 'v0', draft: track(B) };
      files.set(trackFile(B), 'b');
      for (const id of [A, B, 'x']) await expect(run(id, { describe })).rejects.toThrow();
      doc = { ...doc, draft: own(B), run: { status: 'making', jobId: 'other', startedAt: NOW.toISOString() } };
      await expect(run(B, { describe })).rejects.toThrow(/already being made/);
      expect(describe).not.toHaveBeenCalled();
    });
  });

  describe('the routes', () => {
    const guard = { requireRole: vi.fn(async () => ({ user: { oid: 'o' } })) };
    const call = async (name, { body, params = {} } = {}) => {
      const request = new Request('https://example.com/api/cms/intro-music', body === undefined ? {} : { method: 'PUT', body: JSON.stringify(body) });
      Object.defineProperty(request, 'params', { value: params });
      const response = await createIntroMusicHandlers({ guard, store, storage, now: () => NOW })[name](request, context);
      return { status: response.status, body: typeof response.body === 'string' ? JSON.parse(response.body) : response.body };
    };

    it('asks for the editor role on every one', async () => {
      guard.requireRole.mockResolvedValue({ error: { status: 403 } });
      for (const name of ['read', 'save', 'upload', 'remove', 'listen']) expect((await call(name)).status).toBe(403);
      expect(guard.requireRole.mock.calls.every(([, role]) => role === 'editor')).toBe(true);
      guard.requireRole.mockResolvedValue({ user: { oid: 'o' } });
    });

    it('starts empty with both switches off, and will not turn one on without music', async () => {
      expect((await call('read')).body.intro).toMatchObject({ draft: null, saved: null, useFor: { podcast: false, learning: false } });
      expect((await call('save', { body: { useFor: { podcast: true } } })).body.error).toMatch(/Save some music first/);
      expect(doc).toBeNull();
    });

    it('saves the newest draft and deletes the music it replaced', async () => {
      doc = { id: 'intro_music', _etag: 'v0', draft: track(B), saved: track(A) };
      files.set(trackFile(A), 'a').set(trackFile(B), 'b');
      expect((await call('save', { body: { saveDraft: A } })).status).toBe(400);
      const { body } = await call('save', { body: { saveDraft: B, useFor: { learning: true } } });
      expect(body.intro).toMatchObject({ draft: null, saved: { id: B }, useFor: { podcast: false, learning: true } });
      expect([...files.keys()]).toEqual([trackFile(B)]);
    });

    const send = async (bytes) => {
      const request = new Request('https://example.com/api/cms/intro-music/upload', { method: 'PUT', body: bytes });
      const response = await createIntroMusicHandlers({ guard, store, storage, now: () => NOW }).upload(request, context);
      return { status: response.status, body: JSON.parse(response.body) };
    };
    const part = (seconds) => tone({ sampleRate: 44_100, seconds });

    it('keeps an uploaded part as the draft, for nothing, and leaves the saved music', async () => {
      doc = { id: 'intro_music', _etag: 'v0', draft: track(B), saved: track(A), run: { status: 'failed', error: 'old' } };
      files.set(trackFile(A), 'a').set(trackFile(B), 'b');
      const { status, body } = await send(part(4));
      expect(status).toBe(200);
      expect(body.intro).toMatchObject({ run: null, canUpload: true, draft: { source: 'upload', durationSeconds: 4, credits: null }, saved: { id: A, source: 'made' } });
      expect([...files.keys()].sort()).toEqual([trackFile(A), trackFile(body.intro.draft.id)].sort());
      expect(files.get(trackFile(body.intro.draft.id))[0]).toBe(0xff);
      expect(usage).toEqual([]);
    });

    it('keeps the file when the record was written but the answer was lost', async () => {
      store.createDoc.mockImplementationOnce(async (_container, next) => {
        doc = { ...structuredClone(next), _etag: 'v1' };
        throw new Error('cut off');
      });
      expect((await send(part(3))).status).toBe(500);
      expect([...files.keys()]).toEqual([trackFile(doc.draft.id)]);
    });

    it('refuses another length, silence, and an upload while music is being made, and keeps no file', async () => {
      for (const bytes of [part(2), part(11), part(3).subarray(2), Buffer.alloc(0), Buffer.alloc(part(3).length)]) {
        expect((await send(bytes)).status).toBe(400);
      }
      doc = { id: 'intro_music', _etag: 'v0', run: { status: 'making', jobId: 'j', startedAt: NOW.toISOString() } };
      expect((await send(part(3))).body.error).toMatch(/Wait for it to finish/);
      expect(files.size).toBe(0);
    });

    it('refuses a body it does not know', async () => {
      doc = { id: 'intro_music', _etag: 'v0', saved: track(A) };
      for (const body of [{ other: 1 }, { useFor: { podcast: 'yes' } }, { useFor: { radio: true } }, { useFor: null }]) {
        expect((await call('save', { body })).status).toBe(400);
      }
    });

    it('removes everything and turns the switches off', async () => {
      doc = { id: 'intro_music', _etag: 'v0', draft: track(B), saved: track(A), useFor: { podcast: true, learning: true } };
      files.set(trackFile(A), 'a').set(trackFile(B), 'b');
      expect((await call('remove')).body.intro).toMatchObject({ draft: null, saved: null, useFor: { podcast: false, learning: false } });
      expect(files.size).toBe(0);
    });

    it('plays only the draft or the saved music', async () => {
      doc = { id: 'intro_music', _etag: 'v0', saved: track(A) };
      files.set(trackFile(A), Buffer.from('a')).set(trackFile(B), Buffer.from('b'));
      expect((await call('listen', { params: { trackId: A } })).status).toBe(200);
      expect((await call('listen', { params: { trackId: B } })).status).toBe(404);
    });
  });

  describe('addIntroMusic', () => {
    const rendered = { audio: Buffer.from('voice'), provider: 'elevenlabs', estimatedSeconds: 60 };
    const add = (product, value = rendered) => addIntroMusic(product, value, { store, storage, log: context });

    it('puts the music in front for the switched-on kind only, and counts its seconds', async () => {
      doc = { saved: track(A), useFor: { podcast: true, learning: false } };
      files.set(trackFile(A), Buffer.from('music-'));
      const podcast = await add('podcast');
      expect(podcast.audio.toString()).toBe('music-voice');
      expect(podcast).toMatchObject({ estimatedSeconds: 65, introMusic: 'added' });
      expect(await add('listenAndLearn')).toBe(rendered);
      doc.useFor.learning = true;
      expect((await add('listenAndLearn')).introMusic).toBe('added');
    });

    it('gives the episode as it was when there is no music or another voice made it', async () => {
      expect(await add('podcast')).toBe(rendered);
      doc = { saved: track(A), useFor: { podcast: true } };
      const other = { ...rendered, provider: 'gemini' };
      expect(await add('podcast', other)).toBe(other);
    });

    it('never loses an episode: a missing file or a failed read is only noted', async () => {
      doc = { saved: track(A), useFor: { podcast: true } };
      expect(await add('podcast')).toEqual({ ...rendered, introMusic: 'failed' });
      store.readDoc.mockRejectedValueOnce(new Error('down'));
      expect(await add('podcast')).toEqual({ ...rendered, introMusic: 'failed' });
    });
  });
});
