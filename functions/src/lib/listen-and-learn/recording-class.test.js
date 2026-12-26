/**
 * An audio class made from a recording: a draft like any other episode, with
 * nothing in it that leads back to the recording, made once however often it
 * is asked for, and never put on the site by the run.
 */
import { describe, it, expect, vi } from 'vitest';
import { PUBLIC_LISTEN_AND_LEARN_EPISODE_FIELDS } from '../public-read-rules.js';
import { regenerationPlan } from './chapter-plans.js';
import { createListenAndLearnHandlers } from './handlers.js';
import { EPISODE_CONTAINER, SET_CONTAINER, episodeKindOf } from './publish.js';
import {
  RECORDING_CLASS_JOB_TYPE,
  classJobPayload,
  existingClass,
  generateRecordingClass,
  parseRecordingClassPayload,
  recordingClassId,
} from './recording-class.js';
import { guardedWrites } from './guarded-store.test-helper.js';

const SECRET_TITLE = 'Private meeting title';
const SECRET_WORDS = 'the private words that were said in the room';
const stored = {
  id: 'rec-private-1',
  title: SECRET_TITLE,
  summary: 'A private summary.',
  segments: [
    { start: 0, end: 5, speaker: 'Alex Example', text: `${SECRET_WORDS} `.repeat(12) },
    { start: 5, end: 9, speaker: 'Sam Sample', text: 'A second person answers.' },
  ],
};
const base = { platform: 'azure', examCode: 'AZ-104' };
const payload = { ...base, storedRecordingId: stored.id };
const id = recordingClassId({ storedRecordingId: stored.id });
const reply = { title: 'Zero trust in practice', summary: 'S', keyTakeaways: ['one'], dialogue: [{ speaker: 'Maya', text: 'Hello.' }, { speaker: 'Elena', text: 'Alex Example said so.' }] };

function world({ recordings = { [stored.id]: stored }, episode = null, server = null, jobs = [] } = {}) {
  const docs = {
    recordings,
    mcp_servers: server ? { plaud: server } : {},
    [EPISODE_CONTAINER]: episode ? { [id]: episode } : {},
    [SET_CONTAINER]: {},
    jobs: {},
  };
  const store = {
    docs,
    readDoc: vi.fn(async (container, key) => docs[container]?.[key] ?? null),
    ...guardedWrites(docs),
    upsertDoc: vi.fn(async (container, doc) => {
      (docs[container] ||= {})[doc.id] = doc;
      return doc;
    }),
    patchDoc: vi.fn(),
    queryDocs: vi.fn(async () => jobs),
  };
  const ai = { generateJsonResponse: vi.fn(async () => reply), getCostEstimate: () => 0 };
  const deps = {
    synthesize: vi.fn(async () => ({ audio: Buffer.from('x'), contentType: 'audio/mpeg', bytes: 1, provider: 'elevenlabs', model: 'eleven_v3' })),
    recordUsage: vi.fn(async (rows) => rows.map((row) => ({ ...row, estimatedCostUsd: 0.01 }))),
    callTool: vi.fn(),
  };
  const run = (over = {}) =>
    generateRecordingClass({ payload, store, storage: { uploadBlob: vi.fn() }, ai, env: {}, actorId: 'oid', now: '2026-12-26T10:00:00.000Z', deps, ...over });
  return { store, docs, ai, deps, run };
}

describe('parseRecordingClassPayload', () => {
  it('needs a supported platform, a code, one recording, and a short title', () => {
    for (const [body, words] of [
      [{ ...payload, platform: 'nowhere' }, /not available for/],
      [{ ...payload, examCode: ' ' }, /examCode is required/],
      [base, /recordingId or storedRecordingId is required/],
      [{ ...payload, recordingId: 'p1' }, /not both/],
      [{ ...payload, title: 'x'.repeat(121) }, /at most 120/],
      [null, /not available/],
    ]) {
      expect(parseRecordingClassPayload(body).error).toMatch(words);
    }
  });

  it('gives a job payload that reads back the same', () => {
    const { value } = parseRecordingClassPayload({ platform: ' AZURE ', examCode: ' AZ-104 ', recordingId: 'p1', title: ' A  title ', certTitle: 'Admin', certSlug: 'az-104', again: true });
    expect(value).toMatchObject({ platform: 'azure', examCode: 'AZ-104', title: 'A title', recording: { recordingId: 'p1' }, again: true });
    expect(parseRecordingClassPayload(classJobPayload(value)).value).toEqual(value);
    const plain = parseRecordingClassPayload(payload).value;
    expect(classJobPayload(plain)).toEqual(payload);
  });

  it('names one class for one recording, and the name does not hold its id', () => {
    expect(id).toMatch(/^class_[0-9a-f]{24}$/);
    expect(recordingClassId({ storedRecordingId: stored.id })).toBe(id);
    expect(recordingClassId({ recordingId: stored.id })).not.toBe(id);
  });
});

describe('generateRecordingClass', () => {
  it('saves a draft that says nothing about the recording it came from', async () => {
    const { docs, ai, deps, run } = world();
    const report = await run();
    expect(report).toMatchObject({ kind: 'recording', areaSlug: id, status: 'draft', title: 'Zero trust in practice', attributionLeaks: 1, generated: 1, withoutAudio: 0, costUsd: 0.01 });

    const doc = docs[EPISODE_CONTAINER][id];
    expect(doc).toMatchObject({ kind: 'recording', status: 'draft', areaName: 'Zero trust in practice', approvedAt: null, sources: [], sourceText: null, sourceContentId: null, transcript: reply.dialogue, speechProvider: 'elevenlabs' });
    expect(episodeKindOf(doc)).toBe('recording');
    const everything = JSON.stringify([doc, docs[SET_CONTAINER], report]);
    for (const secret of [stored.id, SECRET_TITLE, SECRET_WORDS, 'A private summary']) expect(everything).not.toContain(secret);
    for (const field of Object.keys(doc)) expect(field).not.toMatch(/recording/i);
    expect(PUBLIC_LISTEN_AND_LEARN_EPISODE_FIELDS).toContain('kind');

    const call = ai.generateJsonResponse.mock.calls[0][0];
    expect(call.feature).toBe('listenAndLearn');
    expect(call.prompt).toContain('one short audio class');
    expect(call.prompt).toContain(SECRET_WORDS);
    expect(call.prompt).toContain('A private summary');
    for (const absent of [SECRET_TITLE, 'Alex Example', stored.id]) expect(call.prompt).not.toContain(absent);
    expect(deps.synthesize.mock.calls[0][0]).toMatchObject({ product: 'listenAndLearn' });
  });

  it('uses the editor’s title when there is one', async () => {
    const { docs, run } = world();
    await run({ payload: { ...payload, title: 'My class' } });
    expect(docs[EPISODE_CONTAINER][id]).toMatchObject({ title: 'My class', areaName: 'My class' });
  });

  it('asked again, finds the class and spends nothing; asked for a new version, makes one', async () => {
    const { docs, ai, deps, run } = world();
    await run();
    expect(await run()).toEqual({ kind: 'recording', areaSlug: id, status: 'draft', alreadyMade: true, generated: 0, failed: 0, costUsd: 0 });
    expect(ai.generateJsonResponse).toHaveBeenCalledTimes(1);
    expect(deps.synthesize).toHaveBeenCalledTimes(1);
    await run({ payload: { ...payload, again: true }, now: '2026-12-26T11:00:00.000Z' });
    expect(Object.keys(docs[EPISODE_CONTAINER])).toEqual([id]);
    expect(docs[EPISODE_CONTAINER][id].versions).toHaveLength(2);
  });

  it.each(['softDeletedAt', 'softDeleteExpiresAt'])('published, deleted (%s) and made again, is a new draft nobody approved', async (marker) => {
    const old = { id, setId: 'azure_az-104', kind: 'recording', status: 'published', approvedAt: '2026-12-01T00:00:00Z', approvedBy: 'oid', transcript: [{ speaker: 'Maya', text: 'Old words.' }], audioPath: 'azure/az-104/old-20261201000000.mp3', audioUrl: '/u/old', [marker]: '2026-12-20T00:00:00Z' };
    const made = world({ episode: old });
    expect(await made.run()).toMatchObject({ status: 'draft', generated: 1 });
    const doc = made.docs[EPISODE_CONTAINER][id];
    expect(doc).toMatchObject({ status: 'draft', approvedAt: null, approvedBy: null, transcript: reply.dialogue });
    expect(doc.versions).toHaveLength(1);
    expect(doc).not.toHaveProperty(marker);
    expect(JSON.stringify(doc)).not.toMatch(/Old words|u\/old/);

    // The free plan keeps a live take on the site; a deleted one is not live.
    const free = world({ episode: old });
    free.deps.synthesize.mockResolvedValue({ audio: Buffer.from('x'), contentType: 'audio/mpeg', bytes: 1, provider: 'elevenlabs', subscription: { tier: 'free', freePlan: true } });
    expect(await free.run()).toMatchObject({ status: 'draft' });
    expect(free.docs[EPISODE_CONTAINER][id]).toMatchObject({ status: 'draft', approvedAt: null });
    expect(free.docs[EPISODE_CONTAINER][id].audioUrl).not.toBe('/u/old');
  });

  it('an approval that arrives between the last look and the save is kept, and nothing is written over it', async () => {
    const { docs, store, run } = world();
    await run();
    const replace = store.replaceDocIfMatch.getMockImplementation();
    store.replaceDocIfMatch.mockImplementationOnce(async (...args) => {
      docs[EPISODE_CONTAINER][id] = { ...docs[EPISODE_CONTAINER][id], status: 'published', approvedBy: 'oid', _etag: 'approved' };
      return replace(...args);
    });
    await expect(run({ payload: { ...payload, again: true }, now: '2026-12-26T11:00:00.000Z' })).rejects.toThrow(/on the site or archived/);
    expect(docs[EPISODE_CONTAINER][id]).toMatchObject({ status: 'published', approvedBy: 'oid' });
    expect(docs[EPISODE_CONTAINER][id].versions).toHaveLength(1);
  });

  it('a class deleted while it was being made is not brought back', async () => {
    const { docs, deps, run } = world();
    const row = { id, setId: 'azure_az-104', status: 'draft', softDeletedAt: '2026-12-26T10:02:00.000Z' };
    const synthesize = deps.synthesize.getMockImplementation();
    deps.synthesize.mockImplementation(async (...args) => { docs[EPISODE_CONTAINER][id] = row; return synthesize(...args); });
    await expect(run()).rejects.toThrow('The episode was deleted while it was being made, so nothing was saved.');
    expect(docs[EPISODE_CONTAINER][id]).toBe(row);
    expect(deps.recordUsage).toHaveBeenCalled();
  });

  it('a class whose last run failed does not count as made, even with an older transcript on it', async () => {
    const failed = { id, status: 'failed', transcript: reply.dialogue };
    expect(existingClass(failed, { again: false })).toBeNull();
    const { ai, run } = world({ episode: failed });
    expect(await run()).toMatchObject({ generated: 1 });
    expect(ai.generateJsonResponse).toHaveBeenCalledTimes(1);
  });

  it('never replaces a class that is on the site, even one approved during the run', async () => {
    const live = { id, kind: 'recording', status: 'published', transcript: reply.dialogue };
    const before = world({ episode: live });
    await expect(before.run({ payload: { ...payload, again: true } })).rejects.toThrow(/on the site or archived/);
    expect(before.ai.generateJsonResponse).not.toHaveBeenCalled();

    const during = world({ episode: { ...live, status: 'draft' } });
    during.deps.synthesize.mockImplementation(async () => {
      during.docs[EPISODE_CONTAINER][id] = live;
      return { audio: Buffer.from('x'), contentType: 'audio/mpeg', bytes: 1, provider: 'elevenlabs' };
    });
    await expect(during.run({ payload: { ...payload, again: true } })).rejects.toThrow(/on the site or archived/);
    expect(during.docs[EPISODE_CONTAINER][id]).toMatchObject({ status: 'published', transcript: reply.dialogue });
  });

  it('refuses a recording that is gone, empty or too short, and names none of them on the episode', async () => {
    const gone = world({ recordings: {} });
    await expect(gone.run()).rejects.toThrow(/was not found/);
    expect(gone.store.upsertDoc).not.toHaveBeenCalled();

    const short = world({ recordings: { [stored.id]: { ...stored, segments: [{ text: 'Testing.' }] } } });
    await expect(short.run()).rejects.toThrow(/too short/);
    expect(short.ai.generateJsonResponse).not.toHaveBeenCalled();
    const doc = short.docs[EPISODE_CONTAINER][id];
    expect(doc).toMatchObject({ status: 'failed', kind: 'recording', areaName: 'Untitled audio class' });
    expect(JSON.stringify(doc)).not.toContain(stored.id);
    // A failed try does not count as a class.
    expect(existingClass(doc, { again: false })).toBeNull();
  });

  it('reads a Plaud library recording through the stored connection, summary included', async () => {
    const { deps, ai, run } = world();
    const answers = {
      get_file: JSON.stringify({ id: 'p1', name: SECRET_TITLE }),
      get_transcript: JSON.stringify({ file_id: 'p1', segments: [{ start: 0, end: 9, text: `${SECRET_WORDS} `.repeat(12), speaker: 'Speaker 1' }] }),
      get_note: 'Plaud summary text',
    };
    deps.callTool.mockImplementation(async ({ tool }) => ({ ok: true, result: answers[tool], raw: {} }));
    expect(await run({ payload: { ...base, recordingId: 'p1' } })).toMatchObject({ status: 'draft', areaSlug: recordingClassId({ recordingId: 'p1' }) });
    expect(deps.callTool.mock.calls.map(([call]) => call.tool)).toEqual(['get_file', 'get_transcript', 'get_note']);
    expect(ai.generateJsonResponse.mock.calls[0][0].prompt).toContain('Plaud summary text');
    expect(JSON.stringify(ai.generateJsonResponse.mock.calls)).not.toContain(SECRET_TITLE);
  });

  it('stops at once when the job was stopped, and refuses a bad payload', async () => {
    const { run, store } = world();
    await expect(run({ signal: AbortSignal.abort(new Error('job timed out')) })).rejects.toThrow('job timed out');
    await expect(run({ payload: base })).rejects.toThrow(/is required/);
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });
});

describe('POST cms/listen-and-learn/from-recording', () => {
  const user = { oid: 'oid', role: 'editor' };
  function route(options, body = payload) {
    const w = world(options);
    const guard = { requireRole: vi.fn(async () => ({ user })) };
    const enqueue = vi.fn();
    const context = { log: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const handlers = createListenAndLearnHandlers({ guard, store: w.store, env: {}, now: () => new Date('2026-12-26T10:00:00Z'), uuid: () => 'job-new' });
    const call = async (io = { enqueue }) => {
      const res = await handlers.generateFromRecording({ json: async () => body }, context, io);
      return { status: res.status, ...JSON.parse(res.body) };
    };
    return { ...w, guard, enqueue, context, call };
  }

  it('queues one job for an editor', async () => {
    const { call, guard, enqueue, docs, context } = route({}, { ...payload, certTitle: 'Admin' });
    expect(await call()).toEqual({ status: 'queued', ok: true, jobId: 'job-new', type: RECORDING_CLASS_JOB_TYPE, poll: 'getJob?jobId=job-new', areaSlug: id });
    expect(guard.requireRole).toHaveBeenCalledWith(expect.anything(), 'editor');
    expect(enqueue).toHaveBeenCalledWith({ jobId: 'job-new', type: RECORDING_CLASS_JOB_TYPE });
    expect(docs.jobs['job-new'].payload).toEqual({ ...payload, certTitle: 'Admin' });
    expect(JSON.stringify(context.log.mock.calls)).not.toContain(stored.id);
  });

  it('answers with what is there instead of making it twice', async () => {
    const episode = { id, status: 'draft', transcript: reply.dialogue };
    const made = route({ episode });
    expect(await made.call()).toEqual({ status: 'draft', ok: true, alreadyMade: true, areaSlug: id });
    expect(made.enqueue).not.toHaveBeenCalled();

    const queued = route({ jobs: [{ id: 'job-old' }] });
    expect(await queued.call()).toMatchObject({ jobId: 'job-old', alreadyQueued: true });
    expect(queued.enqueue).not.toHaveBeenCalled();
    expect(queued.store.queryDocs.mock.calls[0][2]).toContainEqual({ name: '@since', value: '2026-12-26T09:00:00.000Z' });

    const again = route({ episode }, { ...payload, again: true });
    expect(await again.call()).toMatchObject({ jobId: 'job-new' });
    const live = route({ episode: { ...episode, status: 'archived' } }, { ...payload, again: true });
    expect(await live.call()).toMatchObject({ code: 'class_is_live' });
    expect(live.enqueue).not.toHaveBeenCalled();
  });

  it('refuses a bad body, a missing recording, Plaud not connected, and no queue', async () => {
    expect(await route({}, base).call()).toMatchObject({ status: 400 });
    expect(await route({ recordings: {} }).call()).toMatchObject({ status: 404 });
    expect(await route({}, { ...base, recordingId: 'p1' }).call()).toMatchObject({ status: 409, error: expect.stringMatching(/Plaud is not connected/) });
    expect(await route({ server: { oauthToken: 't' } }, { ...base, recordingId: 'p1' }).call()).toMatchObject({ jobId: 'job-new' });
    expect(await route({}).call({})).toMatchObject({ status: 500 });
  });
});

describe('making the class again from the Audio Library', () => {
  it('is refused with where to do it, because the chapter does not know its recording', () => {
    const plan = regenerationPlan({ chapter: { kind: 'recording' }, chapterId: id, set: {}, ref: base });
    expect(plan).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/Recording Hub/) });
  });
});
