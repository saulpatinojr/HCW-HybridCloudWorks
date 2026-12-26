/**
 * The generation pipeline and its persistence.
 *
 * Two behaviours carry most of the weight here:
 *
 *   1. **Partial runs are the normal outcome.** A quota that runs out on area
 *      three must leave areas one and two saved. Every assertion about failure
 *      is really an assertion that the run continued.
 *   2. **A missing speech key degrades; a broken one fails.** This is the one
 *      deliberate divergence from Site-Main, and it is what lets the feature
 *      ship before the key does — so it is pinned from both sides.
 */
import { describe, it, expect, vi } from 'vitest';
import { generateEpisodes, isSupportedPlatform, SUPPORTED_PLATFORMS } from './generate.js';
import {
  SpeechNotConfiguredError,
  SpeechError,
  speechNotConfiguredMessage,
} from './speech/index.js';
import { generateEpisodeScript } from './script.js';
import {
  AUDIO_CONTAINER,
  EPISODE_CONTAINER,
  SET_CONTAINER,
  STATUS,
  audioPath,
  saveEpisode,
  saveEpisodeFailure,
  saveSet,
  setEpisodeStatus,
  setId,
  toEpisodeDoc,
  uploadEpisodeAudio,
} from './publish.js';
import { guardedWrites } from './guarded-store.test-helper.js';

const NOW = '2026-08-24T12:00:00.000Z';

const area = (n, over = {}) => ({
  name: `Area ${n}`,
  slug: `area-${n}`,
  weightLow: 20,
  weightHigh: 25,
  weightLabel: '20–25%',
  subheadings: [`Sub ${n}`],
  objectives: [`Do ${n}`],
  sections: [{ title: `Sub ${n}`, objectives: [`Do ${n}`] }],
  ...over,
});

const guide = (areas) => ({
  examCode: 'AZ-104',
  title: 'Study guide for AZ-104',
  sourceUrl: 'https://learn.microsoft.com/az-104',
  areas,
});

const script = (over = {}) => ({
  title: 'Episode title',
  summary: 'One sentence.',
  keyTakeaways: ['a', 'b'],
  speakers: { a: 'Maya', b: 'Elena' },
  dialogue: [{ speaker: 'Maya', text: 'Hello' }],
  byteLength: 5,
  trimmedTurns: 0,
  ...over,
});

/** In-memory Cosmos: two containers keyed by partition then id. */
function makeStore() {
  const docs = { [SET_CONTAINER]: {}, [EPISODE_CONTAINER]: {} };
  return {
    docs,
    readDoc: vi.fn(async (container, id) => docs[container]?.[id] ?? null),
    ...guardedWrites(docs),
    upsertDoc: vi.fn(async (container, doc) => {
      docs[container][doc.id] = doc;
      return doc;
    }),
    patchDoc: vi.fn(async (container, id, updates) => {
      docs[container][id] = { ...(docs[container][id] || { id }), ...updates };
      return docs[container][id];
    }),
    queryDocs: vi.fn(async () => []),
  };
}

const makeStorage = () => ({ uploadBlob: vi.fn(async () => 'https://ignored') });

const baseRun = (over = {}) => ({
  platform: 'azure',
  examCode: 'AZ-104',
  studyGuideUrl: 'https://learn.microsoft.com/az-104',
  cert: { title: 'Azure Administrator', slug: 'az-104' },
  ai: {
    generateJsonResponse: vi.fn(),
    getActiveAiProvider: vi.fn(() => 'anthropic'),
    getCostEstimate: vi.fn(() => 0.01),
  },
  env: {},
  now: NOW,
  ...over,
});

/** Deps that all succeed, so a test only has to override what it is about. */
const happyDeps = (over = {}) => ({
  fetchGuide: vi.fn(async () => guide([area(1), area(2)])),
  findVideos: vi.fn(async (areas) =>
    areas.map((a) => ({ areaSlug: a.slug, videos: [{ videoId: `v-${a.slug}` }], error: null }))
  ),
  writeScript: vi.fn(async () => script()),
  synthesize: vi.fn(async () => ({
    audio: Buffer.from([1, 2, 3]),
    contentType: 'audio/mpeg',
    bytes: 3,
    requests: 1,
    provider: 'gemini',
    model: 'gemini-2.5-flash-preview-tts',
    estimatedSeconds: 42,
  })),
  ...over,
});

describe('platform support', () => {
  it('accepts the platforms with a working study-guide adapter', () => {
    expect(isSupportedPlatform('azure')).toBe(true);
    expect(isSupportedPlatform('AWS')).toBe(true);
    // GitHub exams live on Microsoft Learn and parse with the same adapter.
    expect(SUPPORTED_PLATFORMS.github).toBe('microsoft');
    expect(isSupportedPlatform('vmware')).toBe(false);
    expect(isSupportedPlatform('')).toBe(false);
  });

  it('names the supported platforms when refusing one', async () => {
    await expect(
      generateEpisodes({ ...baseRun({ platform: 'vmware' }), store: makeStore() })
    ).rejects.toThrow(/not available for "vmware".*azure, github, aws/s);
  });
});

describe('a full run', () => {
  it('saves the set, then one draft episode per area, in study-guide order', async () => {
    const store = makeStore();
    const storage = makeStorage();

    const report = await generateEpisodes({
      ...baseRun(),
      store,
      storage,
      deps: happyDeps(),
    });

    expect(report).toMatchObject({
      examCode: 'AZ-104',
      platform: 'azure',
      provider: 'microsoft',
      areaCount: 2,
      generated: 2,
      failed: 0,
      withoutAudio: 0,
    });

    const set = store.docs[SET_CONTAINER][setId('azure', 'AZ-104')];
    expect(set).toMatchObject({ certTitle: 'Azure Administrator', areaCount: 2 });

    const episodes = Object.values(store.docs[EPISODE_CONTAINER]);
    expect(episodes.map((e) => e.id)).toEqual(['area-1', 'area-2']);
    expect(episodes.map((e) => e.order)).toEqual([0, 1]);
    // Every episode is a draft. Nothing this run does can publish one.
    expect(episodes.every((e) => e.status === STATUS.draft)).toBe(true);
    expect(episodes.every((e) => e.approvedAt === null && e.approvedBy === null)).toBe(true);
  });

  it('hands the script writer a generate bound to the listenAndLearn toggle', async () => {
    // The portal switch is real only if the router sees the feature name on
    // the call. It is bound here, at the product, so the source scan in
    // ai-call-sites.test.js can see it; script.js itself declares nothing.
    const run = baseRun();
    const deps = happyDeps();
    await generateEpisodes({ ...run, store: makeStore(), storage: makeStorage(), deps });

    const { generate } = deps.writeScript.mock.calls[0][0];
    await generate({ prompt: 'p', purpose: 'analysis' });
    expect(run.ai.generateJsonResponse).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: 'p', purpose: 'analysis', feature: 'listenAndLearn' })
    );
  });

  it('a router with no generateJsonResponse fails the area with the script writer’s own guard', async () => {
    // The wrapper is built only around a real function. Otherwise the script
    // writer receives undefined and says "generate is required" — the error
    // that names the problem — instead of a TypeError from inside the wrapper
    // on the first call. The real script writer, so the guard is the real one.
    const store = makeStore();
    const run = baseRun({ ai: { getActiveAiProvider: vi.fn(() => 'anthropic') } });
    const deps = happyDeps({ writeScript: generateEpisodeScript });

    const report = await generateEpisodes({ ...run, store, storage: makeStorage(), deps });

    expect(report.failed).toBe(2);
    expect(store.docs[EPISODE_CONTAINER]['area-1']).toMatchObject({
      status: STATUS.failed,
      error: expect.stringContaining('generate is required'),
    });
  });

  it('records which voice read the episode', async () => {
    // Provenance, for the same reason the approver is recorded. It is also
    // what answers "why does this one sound different" after a model change.
    const store = makeStore();
    await generateEpisodes({ ...baseRun(), store, storage: makeStorage(), deps: happyDeps() });

    expect(store.docs[EPISODE_CONTAINER]['area-1']).toMatchObject({
      speechProvider: 'gemini',
      speechModel: 'gemini-2.5-flash-preview-tts',
      durationSeconds: 42,
    });
  });

  it('asks for the Listen & Learn product with the run’s model, never the podcast’s voice', async () => {
    // The product name is what keeps ElevenLabs out of study episodes
    // (speech/index.js); the model is the owner's Best/Economy choice as the
    // job resolved it, or null for the setting and module default.
    const deps = happyDeps();
    await generateEpisodes({
      ...baseRun(),
      store: makeStore(),
      storage: makeStorage(),
      deps,
      ttsModel: 'gemini-2.5-flash-preview-tts',
    });
    expect(deps.synthesize).toHaveBeenCalledTimes(2);
    for (const [call] of deps.synthesize.mock.calls) {
      expect(call).toMatchObject({
        product: 'listenAndLearn',
        model: 'gemini-2.5-flash-preview-tts',
        dialogue: [{ speaker: 'Maya', text: 'Hello' }],
      });
    }

    const bare = happyDeps();
    await generateEpisodes({
      ...baseRun(),
      store: makeStore(),
      storage: makeStorage(),
      deps: bare,
    });
    expect(bare.synthesize.mock.calls[0][0]).toMatchObject({
      product: 'listenAndLearn',
      model: null,
    });
  });

  it('leaves the provenance null when there was no audio', async () => {
    const store = makeStore();
    const deps = happyDeps({
      synthesize: vi.fn(async () => {
        throw new SpeechNotConfiguredError();
      }),
    });
    await generateEpisodes({ ...baseRun(), store, storage: makeStorage(), deps });

    expect(store.docs[EPISODE_CONTAINER]['area-1']).toMatchObject({
      speechProvider: null,
      speechModel: null,
      durationSeconds: null,
    });
  });

  it('partitions every episode under its set, not its own id', async () => {
    // listen_and_learn_episodes is partitioned on /setId because an area slug
    // is unique only within a set — AZ-104 and AZ-305 both have governance
    // areas, and flattening them would overwrite one with the other.
    const store = makeStore();
    await generateEpisodes({ ...baseRun(), store, storage: makeStorage(), deps: happyDeps() });

    for (const doc of Object.values(store.docs[EPISODE_CONTAINER])) {
      expect(doc.setId).toBe('azure_az-104');
    }
  });

  it('regenerating one area is scoped and still checked against the current guide', async () => {
    const store = makeStore();
    const deps = happyDeps();
    const report = await generateEpisodes({
      ...baseRun(),
      store,
      storage: makeStorage(),
      onlyAreas: ['area-2'],
      deps,
    });

    expect(report.areaCount).toBe(1);
    expect(Object.keys(store.docs[EPISODE_CONTAINER])).toEqual(['area-2']);
  });

  it('refuses an area that no longer exists in the guide', async () => {
    // Silently regenerating nothing would look like success on a re-scoped exam.
    await expect(
      generateEpisodes({
        ...baseRun(),
        store: makeStore(),
        storage: makeStorage(),
        onlyAreas: ['area-retired'],
        deps: happyDeps(),
      })
    ).rejects.toThrow(/None of the requested areas \(area-retired\) exist/);
  });
});

describe('a missing speech key degrades, a broken one fails', () => {
  it('still saves the transcript when no key is configured, and says why', async () => {
    const store = makeStore();
    const storage = makeStorage();
    // The sentence the real switch degrades with for this product (speech/index.js).
    const deps = happyDeps({
      synthesize: vi.fn(async () => {
        throw new SpeechNotConfiguredError(speechNotConfiguredMessage('listenAndLearn'));
      }),
    });

    const report = await generateEpisodes({ ...baseRun(), store, storage, deps });

    expect(report.generated).toBe(2);
    expect(report.failed).toBe(0);
    expect(report.withoutAudio).toBe(2);

    const episode = store.docs[EPISODE_CONTAINER]['area-1'];
    expect(episode.status).toBe(STATUS.draft);
    expect(episode.transcript).toEqual([{ speaker: 'Maya', text: 'Hello' }]);
    expect(episode.audioUrl).toBeNull();
    expect(episode.audioError).toMatch(/ELEVENLABS_API_KEY/);
    // Nothing was uploaded, so no empty blob is left behind.
    expect(storage.uploadBlob).not.toHaveBeenCalled();
  });

  it('fails the area on a rejected key rather than shipping a silent gap', async () => {
    // A 401 is a fault to fix. Degrading here would publish transcript-only
    // episodes forever while the key sat there broken.
    const store = makeStore();
    const deps = happyDeps({
      synthesize: vi.fn(async () => {
        throw new SpeechError('Azure Speech HTTP 401: denied', { status: 401 });
      }),
    });

    const report = await generateEpisodes({
      ...baseRun(),
      store,
      storage: makeStorage(),
      deps,
    });

    expect(report.generated).toBe(0);
    expect(report.failed).toBe(2);
    expect(store.docs[EPISODE_CONTAINER]['area-1']).toMatchObject({
      status: STATUS.failed,
      error: expect.stringContaining('401'),
    });
  });
});

describe('partial failure', () => {
  it('records a gap for the failing area and keeps the others', async () => {
    const store = makeStore();
    const deps = happyDeps({
      writeScript: vi.fn(async ({ area: a }) => {
        if (a.slug === 'area-1') throw new Error('model refused');
        return script();
      }),
    });

    const report = await generateEpisodes({
      ...baseRun(),
      store,
      storage: makeStorage(),
      deps,
    });

    expect(report).toMatchObject({ generated: 1, failed: 1 });
    // The episode stores a sentence with the code, not the model's words (#945).
    expect(store.docs[EPISODE_CONTAINER]['area-1']).toMatchObject({
      status: STATUS.failed,
      error: 'The episode could not be generated (Error).',
      areaName: 'Area 1',
    });
    expect(store.docs[EPISODE_CONTAINER]['area-2'].status).toBe(STATUS.draft);
  });

  const paid = (over) => happyDeps({
    writeScript: vi.fn(async ({ usageOut }) => { usageOut.push({ provider: 'anthropic', model: 'm' }); return script(); }),
    recordUsage: vi.fn(async (rows) => rows.map((row) => ({ ...row, estimatedCostUsd: 0.01 }))),
    ...over,
  });

  it('counts an area that was paid for and then could not be saved', async () => {
    const deps = paid({ persistEpisode: vi.fn(async () => { throw new Error('down'); }) });
    const report = await generateEpisodes({ ...baseRun(), store: makeStore(), storage: makeStorage(), deps });
    expect(report).toMatchObject({ generated: 0, failed: 2, costUsd: 0.04 });
  });

  it('an area deleted while it was being made stays deleted, and the others go on', async () => {
    const store = makeStore();
    const row = { id: 'area-1', setId: 'azure_az-104', status: 'draft', softDeletedAt: '2026-08-24T12:01:00.000Z' };
    const deps = paid({ synthesize: vi.fn(async () => { store.docs[EPISODE_CONTAINER]['area-1'] = row; return happyDeps().synthesize(); }) });
    const report = await generateEpisodes({ ...baseRun(), store, storage: makeStorage(), deps });
    expect(report).toMatchObject({ generated: 1, failed: 1, stoppedReason: null });
    expect(report.results[0].error).toBe('The episode was deleted while it was being made, so nothing was saved.');
    expect(store.docs[EPISODE_CONTAINER]['area-1']).toBe(row);
  });

  it.each([['while an area is made', 1], ['between two areas', 0]])('stops when the book is deleted %s, and writes nothing into it', async (_when, during) => {
    const store = makeStore();
    const remove = () => { store.docs[SET_CONTAINER]['azure_az-104'] = { id: 'azure_az-104', softDeletedAt: '2026-08-24T12:01:00.000Z' }; };
    const deps = paid({
      fetchGuide: vi.fn(async () => guide([area(1), area(2), area(3)])),
      synthesize: vi.fn(async () => { if (during) remove(); return happyDeps().synthesize(); }),
      persistEpisode: during ? undefined : vi.fn(async (_store, { area: one }) => { remove(); return { id: one.slug, videos: [] }; }),
    });
    const report = await generateEpisodes({ ...baseRun(), store, storage: makeStorage(), deps });
    expect(deps.writeScript).toHaveBeenCalledTimes(1);
    expect(report.stoppedReason).toBe('The book was deleted while it was being made, so nothing was saved.');
    expect(report.results.at(-1)).toMatchObject({ status: 'skipped', error: 'Not started: the book was deleted.' });
    expect(store.docs[EPISODE_CONTAINER]).toEqual({});
    expect(store.docs[SET_CONTAINER]['azure_az-104'].softDeletedAt).toBeTruthy();
  });

  it('ships episodes without links when video search fails entirely', async () => {
    const store = makeStore();
    const deps = happyDeps({
      findVideos: vi.fn(async () => {
        throw new Error('quota exhausted');
      }),
    });

    const report = await generateEpisodes({ ...baseRun(), store, storage: makeStorage(), deps });

    expect(report.videoError).toBe('The video search failed (Error).');
    expect(report.generated).toBe(2);
    expect(store.docs[EPISODE_CONTAINER]['area-1'].videos).toEqual([]);
  });

  it('truncates a long failure reason rather than storing an essay', async () => {
    const store = makeStore();
    await saveEpisodeFailure(store, {
      provider: 'azure',
      examCode: 'AZ-104',
      area: area(1),
      error: 'x'.repeat(900),
      order: 0,
      now: NOW,
    });
    expect(store.docs[EPISODE_CONTAINER]['area-1'].error).toHaveLength(500);
  });

  it('a failed regeneration does not destroy the episode it replaced', async () => {
    // Cosmos upsert is a whole-document replace, so the failure writer merges.
    // Without that, one bad rerun would delete a working transcript and audio.
    const store = makeStore();
    await saveEpisode(store, {
      provider: 'azure',
      examCode: 'AZ-104',
      area: area(1),
      script: script(),
      audio: { url: '/api/public/media/listenandlearn/a.mp3', path: 'a.mp3', bytes: 10 },
      videos: [],
      order: 0,
      now: NOW,
    });

    await saveEpisodeFailure(store, {
      provider: 'azure',
      examCode: 'AZ-104',
      area: area(1),
      error: 'regeneration failed',
      order: 0,
      now: NOW,
    });

    const doc = store.docs[EPISODE_CONTAINER]['area-1'];
    expect(doc.status).toBe(STATUS.failed);
    expect(doc.error).toBe('regeneration failed');
    expect(doc.transcript).toEqual([{ speaker: 'Maya', text: 'Hello' }]);
    expect(doc.audioUrl).toBe('/api/public/media/listenandlearn/a.mp3');
  });
});

describe('persistence details', () => {
  it('stores a site-relative media URL, never a storage-account URL', async () => {
    // The account denies anonymous reads, so a direct blob URL is dead on
    // arrival — and an absolute URL breaks on any topology change.
    const storage = makeStorage();
    const uploaded = await uploadEpisodeAudio({
      storage,
      provider: 'Azure',
      examCode: 'AZ-104',
      areaSlug: 'area-1',
      audio: Buffer.from([1, 2]),
      contentType: 'audio/mpeg',
    });

    expect(uploaded.path).toBe('azure/az-104/area-1.mp3');
    expect(uploaded.url).toBe('/api/public/media/listenandlearn/azure/az-104/area-1.mp3');
    expect(uploaded.bytes).toBe(2);
    expect(storage.uploadBlob).toHaveBeenCalledWith(
      AUDIO_CONTAINER,
      'azure/az-104/area-1.mp3',
      expect.any(Buffer),
      'audio/mpeg',
      { metadata: expect.objectContaining({ examCode: 'AZ-104', areaSlug: 'area-1' }) }
    );
  });

  it('lowercases the blob path so a set has one canonical location', () => {
    expect(audioPath('AZURE', 'AZ-104', 'area-1')).toBe('azure/az-104/area-1.mp3');
    expect(setId('AZURE', 'AZ-104')).toBe('azure_az-104');
  });

  it('a regenerated episode keeps its approval and adds a version (ADR 0033 §4)', async () => {
    // Until 2026-10-03 this asserted the opposite — a whole-document replace
    // that sent a published episode back to draft on every re-run, so a
    // re-run of a set took it off the site until each episode was approved
    // again. The new take becomes the active version; the old one is kept.
    const store = makeStore();
    const save = (path) =>
      saveEpisode(store, {
        provider: 'azure',
        examCode: 'AZ-104',
        area: area(1),
        script: script(),
        audio: { url: `/u/${path}`, path, bytes: 1 },
        videos: [],
        order: 0,
        now: NOW,
      });

    await save('azure/az-104/area-1-20260824120000.mp3');
    await setEpisodeStatus(store, {
      provider: 'azure',
      examCode: 'AZ-104',
      areaSlug: 'area-1',
      status: STATUS.published,
      actorId: 'oid-1',
      now: NOW,
    });
    expect(store.docs[EPISODE_CONTAINER]['area-1'].status).toBe(STATUS.published);

    await save('azure/az-104/area-1-20260825120000.mp3');
    const doc = store.docs[EPISODE_CONTAINER]['area-1'];
    expect(doc.status).toBe(STATUS.published);
    expect(doc.approvedBy).toBe('oid-1');
    expect(doc.versions.map((v) => [v.id, v.active])).toEqual([
      ['20260824120000', false],
      ['20260825120000', true],
    ]);
    // The top-level fields mirror the active take, so the players follow.
    expect(doc.audioPath).toBe('azure/az-104/area-1-20260825120000.mp3');
    expect(doc.audioUrl).toBe('/u/azure/az-104/area-1-20260825120000.mp3');
  });

  it('a regeneration with no audio keeps the previous take active and says why (ADR 0033 §4)', async () => {
    const store = makeStore();
    await saveEpisode(store, {
      provider: 'azure',
      examCode: 'AZ-104',
      area: area(1),
      script: script(),
      audio: { url: '/u/a', path: 'azure/az-104/area-1-20260824120000.mp3', bytes: 1 },
      videos: [],
      order: 0,
      now: NOW,
    });
    await saveEpisode(store, {
      provider: 'azure',
      examCode: 'AZ-104',
      area: area(1),
      script: script(),
      audio: { error: 'No Listen & Learn speech provider is configured' },
      videos: [],
      order: 0,
      now: '2026-08-25T12:00:00.000Z',
    });
    const doc = store.docs[EPISODE_CONTAINER]['area-1'];
    expect(doc.versions).toHaveLength(1);
    expect(doc.audioUrl).toBe('/u/a');
    expect(doc.audioError).toMatch(/no listen & learn speech provider/i);
  });

  it('stamps who approved and clears the stamp on unapproval', async () => {
    const store = makeStore();
    store.docs[EPISODE_CONTAINER]['area-1'] = { id: 'area-1', status: STATUS.draft };

    await setEpisodeStatus(store, {
      provider: 'azure',
      examCode: 'AZ-104',
      areaSlug: 'area-1',
      status: STATUS.published,
      actorId: 'oid-9',
      now: NOW,
    });
    expect(store.docs[EPISODE_CONTAINER]['area-1']).toMatchObject({
      status: STATUS.published,
      approvedBy: 'oid-9',
      approvedAt: NOW,
    });

    await setEpisodeStatus(store, {
      provider: 'azure',
      examCode: 'AZ-104',
      areaSlug: 'area-1',
      status: STATUS.draft,
      actorId: 'oid-9',
      now: NOW,
    });
    expect(store.docs[EPISODE_CONTAINER]['area-1']).toMatchObject({
      status: STATUS.draft,
      approvedBy: null,
      approvedAt: null,
    });
  });

  it('passes the set as the explicit partition key on a status change', async () => {
    const store = makeStore();
    store.docs[EPISODE_CONTAINER]['area-1'] = { id: 'area-1' };
    await setEpisodeStatus(store, {
      provider: 'azure',
      examCode: 'AZ-104',
      areaSlug: 'area-1',
      status: STATUS.published,
      now: NOW,
    });

    expect(store.patchDoc).toHaveBeenCalledWith(EPISODE_CONTAINER, 'area-1', expect.anything(), {
      partitionKey: 'azure_az-104',
    });
  });

  it('refuses a status the reviewer must not set', async () => {
    await expect(
      setEpisodeStatus(makeStore(), {
        provider: 'azure',
        examCode: 'AZ-104',
        areaSlug: 'area-1',
        status: 'bogus',
        now: NOW,
      })
    ).rejects.toThrow(/Unknown episode status "bogus"/);
  });

  it('keeps the transcript, which is the accessible equivalent of the audio', () => {
    const doc = toEpisodeDoc({
      area: area(1),
      script: script(),
      audio: { url: '/u', path: 'p', bytes: 4 },
      videos: [],
      examCode: 'AZ-104',
      provider: 'azure',
      order: 3,
      now: NOW,
    });

    expect(doc.transcript).toEqual([{ speaker: 'Maya', text: 'Hello' }]);
    expect(doc.speakers).toEqual({ a: 'Maya', b: 'Elena' });
    expect(doc.weightLabel).toBe('20–25%');
    expect(doc.order).toBe(3);
  });

  it('preserves an earlier generatedBy when the set is re-saved', async () => {
    const store = makeStore();
    await saveSet(store, {
      provider: 'azure',
      examCode: 'AZ-104',
      guide: guide([area(1)]),
      cert: { title: 'T', slug: 's' },
      now: NOW,
      actorId: 'oid-1',
    });
    await saveSet(store, {
      provider: 'azure',
      examCode: 'AZ-104',
      guide: guide([area(1), area(2)]),
      cert: {},
      now: '2026-09-01T00:00:00.000Z',
      actorId: 'oid-2',
    });

    const set = store.docs[SET_CONTAINER]['azure_az-104'];
    expect(set.areaCount).toBe(2);
    expect(set.generatedBy).toBe('oid-2');
    // An earlier certification title survives a re-run that names none
    // (ADR 0033 §4: a re-run must not clear what an operator set); the guide
    // title is the fallback only when there was never one.
    expect(set.certTitle).toBe('T');
    expect(set.kind).toBe('course');
    expect(set.areaSlugs).toEqual(['area-1', 'area-2']);
  });
});

describe('ElevenLabs credits and voices (ADR 0055)', () => {
  const MAYA = 'MayaVoice00000000001';
  const ELENA = 'ElenaVoice0000000002';
  const KEYED = { ELEVENLABS_API_KEY: 'e', LISTEN_AND_LEARN_TTS_PROVIDER: 'gemini' };
  const account = (left, over = {}) => ({
    tier: 'creator',
    freePlan: false,
    creditsUsed: 100_000 - left,
    creditLimit: 100_000,
    creditsLeft: left,
    overageCredits: 0,
    resetAt: '2026-09-01T00:00:00.000Z',
    ...over,
  });
  const rendered = (subscription) => ({
    audio: Buffer.from([1, 2, 3]),
    contentType: 'audio/mpeg',
    bytes: 3,
    provider: 'elevenlabs',
    model: 'eleven_v3',
    estimatedSeconds: 42,
    completionTokens: 5,
    subscription,
  });
  /** A store with the podcast voices chosen and nothing chosen for Learning. */
  const voicedStore = () => {
    const store = makeStore();
    store.docs.admin_config = { podcast_voices: { id: 'podcast_voices', Maya: MAYA, Elena: ELENA } };
    return store;
  };
  const runWith = (store, deps) =>
    generateEpisodes({ ...baseRun({ env: KEYED }), store, storage: makeStorage(), deps: happyDeps(deps) });

  it('reads with the podcast voices when Learning has none, and stores the plan the take was made on', async () => {
    const store = voicedStore();
    const synthesize = vi.fn(async () => rendered(account(90_000)));
    const report = await runWith(store, { synthesize, readAccount: vi.fn(async () => account(90_000)) });

    expect(report).toMatchObject({ generated: 2, failed: 0, skipped: 0, stoppedReason: null });
    expect(synthesize.mock.calls[0][0]).toMatchObject({
      product: 'listenAndLearn',
      voices: { Maya: MAYA, Elena: ELENA },
      provider: null,
    });
    const doc = store.docs[EPISODE_CONTAINER]['area-1'];
    expect(doc).toMatchObject({ speechProvider: 'elevenlabs', speechTier: 'creator', speechFreePlan: false });
    expect(doc.versions[0]).toMatchObject({ speechTier: 'creator', speechFreePlan: false });
  });

  it('refuses before anything is spent when no voice is chosen', async () => {
    const deps = { writeScript: vi.fn(), findVideos: vi.fn(), readAccount: vi.fn() };
    await expect(runWith(makeStore(), deps)).rejects.toMatchObject({ code: 'voices_not_chosen' });
    expect(deps.writeScript).not.toHaveBeenCalled();
    expect(deps.findVideos).not.toHaveBeenCalled();
    expect(deps.readAccount).not.toHaveBeenCalled();
  });

  it('refuses a run the credits do not cover, says what would fit, and writes no script', async () => {
    const deps = { writeScript: vi.fn(), readAccount: vi.fn(async () => account(12_000)) };
    await expect(runWith(voicedStore(), deps)).rejects.toMatchObject({
      code: 'quota_exceeded',
      message: expect.stringMatching(
        /12,000 credits left and these 2 episodes may need 18,000\. The credits cover 1 of them at most, so choose one area/
      ),
    });
    expect(deps.writeScript).not.toHaveBeenCalled();
  });

  it('fails closed when the account cannot be read', async () => {
    const unread = Object.assign(new Error('unread'), { code: 'subscription_unavailable' });
    const deps = { writeScript: vi.fn(), readAccount: vi.fn(async () => Promise.reject(unread)) };
    await expect(runWith(voicedStore(), deps)).rejects.toBe(unread);
    expect(deps.writeScript).not.toHaveBeenCalled();
  });

  it('stops cleanly when the credits run out between episodes: the finished one stays, the rest are skipped', async () => {
    const store = voicedStore();
    const readAccount = vi
      .fn()
      .mockResolvedValueOnce(account(90_000)) // the whole run
      .mockResolvedValue(account(2_000)); // before the second episode
    const deps = {
      fetchGuide: vi.fn(async () => guide([area(1), area(2), area(3)])),
      writeScript: vi.fn(async () => script()),
      synthesize: vi.fn(async () => rendered(account(90_000))),
      readAccount,
    };
    const report = await runWith(store, deps);

    expect(report).toMatchObject({ generated: 1, failed: 0, skipped: 2 });
    expect(report.stoppedReason).toMatch(/2,000 credits left and this episode may need 9,000/);
    expect(report.results.map((e) => e.status)).toEqual(['draft', 'skipped', 'skipped']);
    expect(report.results[2].error).toMatch(/Not started/);
    expect(deps.writeScript).toHaveBeenCalledTimes(1);
    expect(readAccount).toHaveBeenCalledTimes(2);
    expect(store.docs[EPISODE_CONTAINER]['area-1'].audioUrl).toBeTruthy();
    expect(store.docs[EPISODE_CONTAINER]['area-2']).toBeUndefined();
  });

  it('keeps the script when the voice itself says the credits ran out, and stops', async () => {
    const store = voicedStore();
    const ranOut = Object.assign(new SpeechError('ElevenLabs is out of credits.'), { code: 'quota_exceeded' });
    const deps = {
      writeScript: vi.fn(async () => script()),
      synthesize: vi.fn(async () => Promise.reject(ranOut)),
      readAccount: vi.fn(async () => account(90_000)),
    };
    const report = await runWith(store, deps);
    expect(report).toMatchObject({ generated: 1, withoutAudio: 1, skipped: 1, stoppedReason: 'ElevenLabs is out of credits.' });
    expect(store.docs[EPISODE_CONTAINER]['area-1']).toMatchObject({
      status: STATUS.draft,
      audioUrl: null,
      transcript: [{ speaker: 'Maya', text: 'Hello' }],
      audioError: 'ElevenLabs is out of credits.',
    });
  });

  it('leaves a live chapter as it is when the credits run out under its new take', async () => {
    const store = voicedStore();
    const live = {
      id: 'area-1',
      setId: setId('azure', 'AZ-104'),
      status: STATUS.published,
      audioPath: 'azure/az-104/area-1.mp3',
      audioUrl: '/live.mp3',
      transcript: [{ speaker: 'Maya', text: 'The live words' }],
    };
    store.docs[EPISODE_CONTAINER]['area-1'] = live;
    const ranOut = Object.assign(new SpeechError('ElevenLabs is out of credits.'), { code: 'quota_exceeded' });
    const report = await runWith(store, {
      synthesize: vi.fn(async () => Promise.reject(ranOut)),
      readAccount: vi.fn(async () => account(90_000)),
    });
    expect(report).toMatchObject({ failed: 1, skipped: 1, stoppedReason: 'ElevenLabs is out of credits.' });
    expect(store.docs[EPISODE_CONTAINER]['area-1']).toMatchObject({
      status: STATUS.published,
      audioUrl: '/live.mp3',
      transcript: live.transcript,
    });
  });
});
