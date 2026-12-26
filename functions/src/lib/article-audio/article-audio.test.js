import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cacheControlFor } from '../public-media.js';
import { deleteArticleAudio, withArticleAudioCleanup } from './cleanup.js';
import { createArticleAudioHandlers } from './handlers.js';
import { parseArticleAudioPayload, runArticleAudioJob } from './job.js';
import { ARTICLE_AUDIO_PREFIX, audioFile, audioFolder, listenUrl } from './model.js';
import { createPublicArticleAudio } from './public.js';
import { normalizeArticleVoice, readArticleVoice } from './settings.js';
import { spokenText } from './spoken-text.js';

const NOW = new Date('2026-12-26T09:30:00Z');
const VOICE = 'OwnVoice000000000001';
const BODY = `${'This is a sentence about widgets. '.repeat(20)}`;
const TAKE_ID = '20261226080000aabbcc';
const OLD_ID = '20261201080000ddeeff';

let docs;
let files;
let usage;
let etag;
const lost = () => Object.assign(new Error('changed'), { code: 412 });
const store = {
  readDoc: vi.fn(async (_container, id) => (docs[id] ? structuredClone(docs[id]) : null)),
  patchDoc: vi.fn(async (_container, id, updates, { ifMatch } = {}) => {
    if (ifMatch && ifMatch !== docs[id]._etag) throw lost();
    for (const [key, value] of Object.entries(updates)) {
      if (value === undefined) delete docs[id][key];
      else docs[id][key] = structuredClone(value);
    }
    etag += 1;
    docs[id]._etag = `e${etag}`;
    return docs[id];
  }),
  createDoc: vi.fn(async (_container, doc) => {
    if (docs[doc.id]) throw Object.assign(new Error('exists'), { code: 409 });
    docs[doc.id] = { ...structuredClone(doc), _etag: 'e0' };
  }),
  replaceDocIfMatch: vi.fn(async (_container, doc) => {
    if (doc._etag !== docs[doc.id]._etag) throw lost();
    etag += 1;
    docs[doc.id] = { ...structuredClone(doc), _etag: `e${etag}` };
  }),
  queryDocs: vi.fn(async () => usage),
  upsertDoc: vi.fn(async (container, row) => {
    if (container === 'ai_usage') usage.push(row);
  }),
};
const storage = {
  uploadBlob: vi.fn(async (_container, path, body) => files.set(path, body)),
  deleteBlob: vi.fn(async (_container, path) => files.delete(path)),
  readBlobForDelivery: vi.fn(async (_container, path) =>
    files.has(path) ? { body: files.get(path), contentType: 'audio/mpeg', etag: '"x"', contentLength: 3 } : null
  ),
};
const ai = { modelForTask: vi.fn(async () => ({ model: 'eleven_v4' })), getCostEstimate: () => 0.05, isPriced: () => true };
const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn(), invocationId: 'i' };

const reading = (over = {}) =>
  vi.fn(async ({ onBilled }) => {
    await onBilled({ billedCharacters: 700, billedEstimated: false });
    return {
      audio: Buffer.from('mp3'),
      contentType: 'audio/mpeg',
      bytes: 3,
      model: 'eleven_v4',
      estimatedSeconds: 42,
      characters: 700,
      billedCharacters: 700,
      billedEstimated: false,
      subscription: { tier: 'creator', freePlan: false },
      ...over,
    };
  });
const run = (options = {}) =>
  runArticleAudioJob({ contentId: 'a1' }, { store, storage, ai, job: { id: 'j1' }, now: () => NOW, read: reading(), pause: async () => {}, ...options });

const take = (id, over = {}) => ({
  id,
  textHash: spokenText(docs.a1).textHash,
  durationSeconds: 40,
  bytes: 3,
  credits: 700,
  speechTier: 'creator',
  speechFreePlan: false,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  etag = 1;
  usage = [];
  files = new Map();
  docs = {
    a1: { id: 'a1', _etag: 'e1', type: 'blog', Title: 'Widgets', content: BODY, Live: true },
    article_voice: { voiceId: VOICE, monthlyCredits: 5000 },
  };
});

describe('the make-article-audio job', () => {
  it('keeps the audio privately, records the credits, and leaves what readers hear alone', async () => {
    const read = reading();
    const result = await run({ read });
    expect(result).toMatchObject({ contentId: 'a1', durationSeconds: 42, credits: 700 });
    expect(read.mock.calls[0][0]).toMatchObject({ voiceId: VOICE, model: 'eleven_v4', text: spokenText(docs.a1).text });
    expect(docs.a1.articleAudio).toMatchObject({ run: null, live: null, take: { id: result.takeId, speechFreePlan: false } });
    expect(docs.a1).not.toHaveProperty('listenAudio');
    expect([...files.keys()]).toEqual([audioFile('a1', result.takeId)]);
    expect(audioFile('a1', result.takeId)).not.toContain('a1/');
    expect(usage).toMatchObject([{ source: 'ai:articleVoice', product: 'article:audio', completionTokens: 700 }]);
  });

  it.each([
    ['a missing article', () => delete docs.a1, /not found/],
    ['one that is not live', () => (docs.a1.Live = false), /Publish it first/],
    ['a deleted one', () => (docs.a1.softDeletedAt = 'x'), /Publish it first/],
    ['an interview', () => (docs.a1.type = 'interview'), /not read aloud/],
    ['too little text', () => (docs.a1.content = 'Short.'), /too little text/],
    ['too much text', () => (docs.a1.content = 'word '.repeat(20_000)), /too long/],
    ['no voice', () => delete docs.article_voice, /Choose the voice for articles/],
    ['a spent allowance', () => usage.push({ completionTokens: 4900 }), /left of the 5000 you allow/],
    ['a run already going', () => (docs.a1.articleAudio = { run: { status: 'making', jobId: 'other', startedAt: NOW.toISOString() } }), /already being made/],
  ])('refuses %s before anything is spent', async (_name, change, sentence) => {
    change();
    const read = reading();
    await expect(run({ read })).rejects.toThrow(sentence);
    expect(read).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it('takes over a run that died', async () => {
    docs.a1.articleAudio = { run: { status: 'making', jobId: 'other', startedAt: '2026-12-26T08:00:00Z' } };
    await expect(run()).resolves.toMatchObject({ contentId: 'a1' });
  });

  it('pays once when two presses arrive together', async () => {
    const read = reading();
    const results = await Promise.allSettled([run({ read }), run({ read, job: { id: 'j2' } })]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('on a failure part-way records what was billed, keeps the earlier audio and stores a sentence', async () => {
    docs.a1.articleAudio = { take: take(TAKE_ID), live: take(OLD_ID) };
    const read = vi.fn(async ({ onBilled }) => {
      await onBilled({ billedCharacters: 300, billedEstimated: true });
      throw new Error('raw provider words');
    });
    await expect(run({ read })).rejects.toThrow();
    expect(usage).toMatchObject([{ completionTokens: 300, estimatedTokens: true }]);
    expect(docs.a1.articleAudio).toMatchObject({ take: { id: TAKE_ID }, live: { id: OLD_ID }, run: { status: 'failed' } });
    expect(docs.a1.articleAudio.run.error).not.toContain('raw provider words');
  });

  it('keeps a change the owner made while it ran, and removes only a take nobody hears', async () => {
    docs.a1.articleAudio = { take: take(TAKE_ID), live: null };
    files.set(audioFile('a1', TAKE_ID), Buffer.from('old'));
    const inner = reading();
    const read = vi.fn(async (args) => {
      const now = docs.a1.articleAudio;
      await store.patchDoc('content', 'a1', { articleAudio: { ...now, live: now.take } });
      return inner(args);
    });
    await run({ read });
    expect(docs.a1.articleAudio.live.id).toBe(TAKE_ID);
    expect(files.has(audioFile('a1', TAKE_ID))).toBe(true);
    await run();
    expect(files.size).toBe(2);
  });

  it('reads one article at a time, so two cannot share what is left of the month', async () => {
    docs.a2 = { ...docs.a1, id: 'a2' };
    docs.article_voice.monthlyCredits = 900;
    const read = reading();
    const both = await Promise.allSettled([
      run({ read }),
      runArticleAudioJob({ contentId: 'a2' }, { store, storage, ai, job: { id: 'j2' }, now: () => NOW, read, pause: async () => {} }),
    ]);
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(read).toHaveBeenCalledTimes(1);
    expect(docs.article_audio_lease.run).toBeNull();
  });

  it('gives the turn back after a failure, and takes over one whose job died', async () => {
    await expect(run({ read: vi.fn(async () => { throw new Error('x'); }) })).rejects.toThrow();
    expect(docs.article_audio_lease.run).toBeNull();
    docs.article_audio_lease.run = { status: 'making', token: 't', startedAt: '2026-12-26T09:20:00Z' };
    await expect(run()).rejects.toThrow(/Another article/);
    docs.article_audio_lease.run.startedAt = '2026-12-26T09:00:00Z';
    await expect(run()).resolves.toBeTruthy();
  });

  it('deletes the new file when it cannot be put on the article', async () => {
    const patch = store.patchDoc.getMockImplementation();
    const read = reading();
    store.patchDoc.mockImplementation(async (container, id, updates, options) => {
      if (updates.articleAudio?.take) throw lost();
      return patch(container, id, updates, options);
    });
    await expect(run({ read })).rejects.toThrow();
    store.patchDoc.mockImplementation(patch);
    expect(files.size).toBe(0);
    expect(docs.a1.articleAudio.run.status).toBe('failed');
  });

  it('keeps nothing when the article was deleted meanwhile', async () => {
    const inner = reading();
    const read = vi.fn(async (args) => {
      delete docs.a1;
      return inner(args);
    });
    await expect(run({ read })).rejects.toThrow(/deleted while/);
    expect(files.size).toBe(0);
  });

  it('parses its payload', () => {
    expect(parseArticleAudioPayload({ contentId: ' a1 ' })).toEqual({ value: { contentId: 'a1' } });
    expect(parseArticleAudioPayload({ contentId: 'x'.repeat(201) }).error).toBeTruthy();
    expect(parseArticleAudioPayload(null).error).toBeTruthy();
  });
});

describe('the admin routes', () => {
  const guard = { requireRole: vi.fn(async () => ({ user: { oid: 'o', name: 'n' } })) };
  const handlers = (options = {}) =>
    createArticleAudioHandlers({
      guard,
      store,
      storage,
      env: { ELEVENLABS_API_KEY: 'k' },
      readAccount: async () => ({ creditsLeft: 9000 }),
      now: () => NOW,
      ...options,
    });
  const call = async (name, { body, params = {}, ...options } = {}) => {
    const response = await handlers(options)[name]({ params: { contentId: 'a1', ...params }, json: async () => body }, context);
    return { status: response.status, body: typeof response.body === 'string' ? JSON.parse(response.body) : response.body };
  };

  it('asks for the publisher role on every one', async () => {
    guard.requireRole.mockResolvedValue({ error: { status: 403 } });
    for (const name of ['status', 'putLive', 'remove', 'listen']) expect((await call(name)).status).toBe(403);
    expect(guard.requireRole.mock.calls.map(([, role]) => role)).toEqual(Array(4).fill('publisher'));
    guard.requireRole.mockResolvedValue({ user: { oid: 'o' } });
  });

  it('shows the cost before anything is spent', async () => {
    usage.push({ completionTokens: 1000 });
    const { body } = await call('status');
    expect(body).toMatchObject({
      canMake: true,
      reason: null,
      text: { creditsNeeded: spokenText(docs.a1).characters },
      month: { creditsUsed: 1000, creditsAllowed: 5000 },
      plan: { creditsLeft: 9000, creditsError: null },
      take: null,
      live: null,
    });
  });

  it('still answers when the plan’s credits cannot be read, and says why it cannot make audio', async () => {
    docs.a1.Live = false;
    const { body } = await call('status', { readAccount: async () => { throw new Error('raw'); } });
    expect(body.canMake).toBe(false);
    expect(body.reason).toMatch(/Publish it first/);
    expect(body.plan).toEqual({ creditsLeft: null, creditsError: 'The ElevenLabs credits could not be read.' });
  });

  it('says when the article changed after its audio was made', async () => {
    docs.a1.articleAudio = { take: take(TAKE_ID), live: take(TAKE_ID) };
    expect((await call('status')).body.live.outOfDate).toBe(false);
    docs.a1.content += ' One more.';
    const { body } = await call('status');
    expect(body.live.outOfDate).toBe(true);
    expect(JSON.stringify(body)).not.toContain(ARTICLE_AUDIO_PREFIX);
  });

  it('puts the newest take live, once, and deletes the one it replaced', async () => {
    docs.a1.articleAudio = { take: take(TAKE_ID), live: take(OLD_ID) };
    files.set(audioFile('a1', OLD_ID), Buffer.from('old')).set(audioFile('a1', TAKE_ID), Buffer.from('new'));
    expect((await call('putLive', { body: { takeId: OLD_ID } })).body.code).toBe('NOT_NEWEST');
    expect((await call('putLive', { body: { takeId: TAKE_ID } })).status).toBe(200);
    expect(docs.a1.listenAudio).toEqual({ url: listenUrl('a1', TAKE_ID), durationSeconds: 40 });
    expect([...files.keys()]).toEqual([audioFile('a1', TAKE_ID)]);
    store.patchDoc.mockClear();
    expect((await call('putLive', { body: { takeId: TAKE_ID } })).status).toBe(200);
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(files.size).toBe(1);
  });

  it('refuses to put live audio with no commercial licence, or on an article that is not live', async () => {
    for (const plan of [{ speechFreePlan: true }, { speechTier: null, speechFreePlan: null }]) {
      docs.a1.articleAudio = { take: take(TAKE_ID, plan) };
      expect((await call('putLive', { body: { takeId: TAKE_ID } })).body.error).toMatch(/paid/);
    }
    docs.a1.articleAudio = { take: take(TAKE_ID) };
    docs.a1.Live = false;
    expect((await call('putLive', { body: { takeId: TAKE_ID } })).body.error).toMatch(/Publish it first/);
    expect(docs.a1).not.toHaveProperty('listenAudio');
  });

  it('removes both fields and the files, not while audio is being made, and safely twice', async () => {
    docs.a1.articleAudio = { run: { status: 'making', startedAt: NOW.toISOString() } };
    expect((await call('remove')).body.code).toBe('MAKING');
    docs.a1.articleAudio = { take: take(TAKE_ID), live: take(OLD_ID) };
    docs.a1.listenAudio = { url: 'u' };
    files.set(audioFile('a1', OLD_ID), 1).set(audioFile('a1', TAKE_ID), 1);
    expect((await call('remove')).status).toBe(200);
    expect(docs.a1).not.toHaveProperty('articleAudio');
    expect(docs.a1).not.toHaveProperty('listenAudio');
    expect(files.size).toBe(0);
    expect((await call('remove')).status).toBe(200);
  });

  it('answers a lost write race with a 409', async () => {
    docs.a1.articleAudio = { take: take(TAKE_ID) };
    store.patchDoc.mockRejectedValueOnce(lost());
    expect(await call('putLive', { body: { takeId: TAKE_ID } })).toMatchObject({ status: 409, body: { code: 'CONFLICT' } });
  });

  it('plays only a take the article names', async () => {
    docs.a1.articleAudio = { take: take(TAKE_ID) };
    files.set(audioFile('a1', TAKE_ID), Buffer.from('new')).set(audioFile('a1', OLD_ID), Buffer.from('old'));
    expect((await call('listen', { params: { takeId: TAKE_ID } })).body.toString()).toBe('new');
    expect((await call('listen', { params: { takeId: OLD_ID } })).status).toBe(404);
    expect((await call('listen', { params: { takeId: '../x' } })).status).toBe(404);
  });
});

describe('the reader’s address', () => {
  const get = (contentId, takeId, method = 'GET') =>
    createPublicArticleAudio({ store, storage })({ method, params: { contentId, takeId }, headers: new Headers() }, context);

  it('plays the live take of a live article, and nothing else', async () => {
    docs.a1.articleAudio = { take: take(TAKE_ID), live: take(OLD_ID) };
    files.set(audioFile('a1', TAKE_ID), Buffer.from('new')).set(audioFile('a1', OLD_ID), Buffer.from('old'));
    const live = await get('a1', OLD_ID);
    expect(live.status).toBe(200);
    expect(live.headers['Cache-Control']).toBe('public, max-age=300');
    const refused = [await get('a1', TAKE_ID), await get('nope', OLD_ID), await get('a1', '../../x'), await get('', OLD_ID)];
    docs.a1.Live = false;
    refused.push(await get('a1', OLD_ID));
    for (const answer of refused) expect(answer).toEqual(refused[0]);
    expect(refused[0].status).toBe(404);
    expect(await get('a1', OLD_ID, 'HEAD')).not.toHaveProperty('body');
  });

  it('answers 503, uncached, when the article cannot be read', async () => {
    store.readDoc.mockRejectedValueOnce(new Error('down'));
    expect(await get('a1', OLD_ID)).toMatchObject({ status: 503, headers: { 'Cache-Control': 'no-store' } });
  });

  it('is never cached for a year', () => {
    expect(cacheControlFor('content', audioFile('a1', TAKE_ID))).toBe('public, max-age=300');
  });
});

describe('clean-up when an article is deleted', () => {
  const blobs = (names) => ({
    getContainerClient: () => ({
      listBlobsFlat: async function* list({ prefix }) {
        for (const name of names) if (name.startsWith(prefix)) yield { name };
      },
    }),
    deleteBlob: vi.fn(async () => {}),
  });

  it('deletes that article’s files and no others', async () => {
    const b = blobs([audioFile('a1', TAKE_ID), audioFile('a2', TAKE_ID)]);
    expect(await deleteArticleAudio(b, 'a1')).toBe(1);
    expect(b.deleteBlob.mock.calls).toEqual([['content', audioFile('a1', TAKE_ID)]]);
    expect(audioFolder('a1')).not.toBe(audioFolder('a10'));
  });

  it('does both jobs whichever fails, and reports the failure', async () => {
    const b = blobs([audioFile('a1', TAKE_ID)]);
    const counters = vi.fn(async () => 'moved');
    expect(await withArticleAudioCleanup(b, counters)('a1')).toBe('moved');
    const failing = vi.fn(async () => { throw new Error('counters'); });
    b.deleteBlob.mockClear();
    await expect(withArticleAudioCleanup(b, failing)('a1')).rejects.toThrow('counters');
    expect(b.deleteBlob).toHaveBeenCalledTimes(1);
  });
});

describe('the Article voice setting', () => {
  it('takes a voice id and an allowance, and nothing else', () => {
    expect(normalizeArticleVoice({ voiceId: ` ${VOICE} `, monthlyCredits: 500 })).toEqual({ voiceId: VOICE, monthlyCredits: 500 });
    expect(normalizeArticleVoice({})).toEqual({ voiceId: '', monthlyCredits: 20_000 });
    for (const bad of [null, { voiceId: 'x' }, { monthlyCredits: -1 }, { monthlyCredits: 1.5 }, { monthlyCredits: '5' }, { other: 1 }]) {
      expect(() => normalizeArticleVoice(bad)).toThrow();
    }
  });

  it('reads a damaged document as nothing chosen', async () => {
    docs.article_voice = { voiceId: 'bad', monthlyCredits: 'lots' };
    expect(await readArticleVoice(store)).toEqual({ voiceId: '', monthlyCredits: 20_000 });
  });
});
