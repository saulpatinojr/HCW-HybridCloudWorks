/**
 * The transcription job with Plaud (ADR 0055): the recording is sent once
 * and a run that finds Plaud's id only asks about it; the link id is on the
 * interview before Plaud hears of it and gone when the job ends; the month's
 * minutes and the two size limits refuse before anything is sent; every
 * failure is a sentence of ours; edits made meanwhile survive; and no log
 * line or stored error carries a word, a name, a link or an id of Plaud's.
 */
import { describe, it, expect, vi } from 'vitest';
import { AiFeatureDisabledError, AiNotConfiguredError } from '../ai/router-base.js';
import { PlaudEmbeddedError } from '../podcast/plaud-embedded.js';
import { MINUTES_DEFAULT, monthTranscriptionMinutes, monthlyCeilingUsd, monthlyMinutesLimit, monthInterviewSpend } from './budget.js';
import { MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS } from './storage.js';
import { WAIT_BUDGET_MS, audioSeconds, parseTranscribePayload, transcribeInterview } from './transcribe.js';

const GUEST = 'Alex Example';
const audioPath = 'audio/int-1/upload-1.mp3';
const audio = { container: 'interviews-audio', path: audioPath, bytes: 8000 * 3600, contentType: 'audio/mpeg', durationSec: 3600, sourceUrl: 'https://secret.example/guest-voice.mp3' };
const baseDoc = (over = {}) => ({
  id: 'int-1',
  _etag: 'v0',
  type: 'interview',
  guest: { name: GUEST },
  provenance: { source: 'url', audio },
  interview: { stage: 'fetched', note: 'kept' },
  ...over,
});
const env = {
  PLAUD_EMBEDDED_CLIENT_ID: 'client',
  PLAUD_EMBEDDED_API_KEY: 'key',
  PREVIEW_SIGNING_SECRET: 'signing-secret',
  PUBLIC_API_ORIGIN: 'https://api.example.test',
};
const result = {
  duration: 3590,
  results: [
    { start: 0, end: 4.5, text: 'Welcome.', speaker_id: 'spk_b' },
    { start: 4.5, end: 9, text: `${GUEST} here.`, speaker_id: 'spk_a' },
    { start: 9, end: 12, text: 'Good to have you.', speaker_id: 'spk_b' },
    { start: 12, end: 13, text: 'Yes.' },
  ],
};
const START = Date.parse('2026-12-26T10:00:00Z');

/** One interview in memory, written the way Cosmos does: top-level fields replaced, the version checked. */
function makeWorld({ doc = baseDoc(), jobs = {}, monthRows = [] } = {}) {
  const state = { doc, version: 0 };
  const usage = [];
  const blobs = {};
  let clock = START;
  const store = {
    readDoc: vi.fn(async (container, id) => (container === 'content' ? structuredClone(state.doc) : (jobs[id] ?? null))),
    patchDoc: vi.fn(async (container, id, changes, { ifMatch } = {}) => {
      if (ifMatch !== state.doc._etag) throw Object.assign(new Error('changed'), { code: 412 });
      state.version += 1;
      state.doc = { ...state.doc, ...structuredClone(changes), _etag: `v${state.version}` };
      return state.doc;
    }),
    queryDocs: vi.fn(async () => [...monthRows, ...usage]),
    upsertDoc: vi.fn(async (container, row) => {
      usage.push(row);
      return row;
    }),
  };
  const storage = { uploadBlob: vi.fn(async (container, path, body) => void (blobs[path] = JSON.parse(body))) };
  const plaud = {
    create: vi.fn(async () => ({ transcriptionId: 'plaud-task-1', status: 'PENDING' })),
    wait: vi.fn(async () => ({ transcriptionId: 'plaud-task-1', status: 'SUCCESS', data: result })),
  };
  const ai = { modelForTask: vi.fn(async () => Promise.reject(new AiNotConfiguredError('no model'))), getCostEstimate: () => 0 };
  const log = { log: vi.fn(), warn: vi.fn() };
  let ids = 0;
  const run = (over = {}) =>
    transcribeInterview({
      interviewId: 'int-1',
      transcriptVersion: 1,
      store,
      storage,
      ai,
      plaud,
      env,
      log,
      jobId: 'job-1',
      fetch: vi.fn(),
      sleep: async (ms) => void (clock += ms),
      now: () => new Date(clock),
      uuid: () => `00000000-0000-0000-0000-${String((ids += 1)).padStart(12, '0')}`,
      ...over,
    });
  return { state, store, storage, plaud, ai, log, usage, blobs, run, passTime: (ms) => (clock += ms) };
}
const failed = async (promise) => {
  const error = await promise.then(() => null, (e) => e);
  expect(error, 'the job should have failed').not.toBeNull();
  return error;
};
/** Everything that was logged or stored as an error, to search for what must not be there. */
const spoken = (world) => JSON.stringify([world.log.log.mock.calls, world.log.warn.mock.calls, world.state.doc.interview.error ?? '']);

describe('the settings and the arithmetic', () => {
  it('parses the payload', () => {
    expect(parseTranscribePayload({ interviewId: 'int-1', transcriptVersion: '3' })).toEqual({ value: { interviewId: 'int-1', transcriptVersion: 3 } });
    expect(parseTranscribePayload({ interviewId: 'int-1', transcriptVersion: 1000 })).toEqual({ error: expect.stringMatching(/transcriptVersion/) });
    expect(parseTranscribePayload({})).toEqual({ error: 'interviewId is required.' });
  });

  it('uses the length the headers gave, else one worked out from the size at a low bitrate, never over the limit', () => {
    expect(audioSeconds({ durationSec: 61.5, bytes: 1, contentType: 'audio/mpeg' })).toBe(61.5);
    expect(audioSeconds({ bytes: 8000 * 60, contentType: 'audio/mpeg' })).toBe(60);
    expect(audioSeconds({ bytes: 176_400 * 60, contentType: 'audio/wav' })).toBe(60);
    expect(audioSeconds({ bytes: 0, contentType: 'audio/ogg' })).toBe(1);
    expect(audioSeconds({ bytes: MAX_AUDIO_BYTES * 2, contentType: 'audio/mp4' })).toBe(MAX_AUDIO_SECONDS);
  });

  it('reads the two monthly limits, and the month’s minutes and dollars, from the ledger', async () => {
    expect(monthlyMinutesLimit({})).toBe(MINUTES_DEFAULT);
    expect(monthlyMinutesLimit({ INTERVIEW_TRANSCRIPTION_MONTHLY_MINUTES: '90' })).toBe(90);
    expect(monthlyMinutesLimit({ INTERVIEW_TRANSCRIPTION_MONTHLY_MINUTES: '-1' })).toBe(MINUTES_DEFAULT);
    expect(monthlyCeilingUsd({})).toBe(10);
    expect(monthlyCeilingUsd({ INTERVIEW_TRANSCRIPTION_MONTHLY_USD: '25' })).toBe(25);
    const store = { queryDocs: vi.fn(async () => [{ audioSeconds: 90, estimatedCostUsd: 0.5 }, { audioSeconds: 45 }, {}]) };
    const now = () => new Date('2026-12-26T10:00:00Z');
    expect(await monthTranscriptionMinutes({ store, now })).toEqual({ since: '2026-12-01T00:00:00.000Z', minutes: 3 });
    expect(await monthInterviewSpend({ store, now })).toEqual({ since: '2026-12-01T00:00:00.000Z', costUsd: 0.5 });
    expect((await monthInterviewSpend({ store })).since).toMatch(/-01T00:00:00\.000Z$/);
  });
});

describe('one recording through Plaud', () => {
  it('sends a link once, stores Plaud’s id, writes the transcript with speakers, counts the minutes, and closes the link', async () => {
    const world = makeWorld();
    const seen = [];
    world.plaud.create.mockImplementation(async ({ fileUrl }) => {
      // The link must already work when Plaud is told about it.
      seen.push({ fileUrl, plaud: world.state.doc.transcription.plaud, stage: world.state.doc.interview.stage });
      return { transcriptionId: 'plaud-task-1' };
    });
    world.plaud.wait.mockImplementation(async ({ transcriptionId }) => {
      seen.push({ transcriptionId, plaud: world.state.doc.transcription.plaud });
      return { data: result };
    });
    const report = await world.run();

    expect(report).toEqual({ interviewId: 'int-1', transcriptVersion: 1, segments: 4, minutes: 60, provider: 'plaud', model: 'plaud-embedded', resumed: false });
    const link = { linkId: '00000000-0000-0000-0000-000000000001', audioPath };
    expect(seen[0]).toMatchObject({ plaud: link, stage: 'transcribing' });
    expect(seen[0].fileUrl).toMatch(/^https:\/\/api\.example\.test\/api\/public\/interview-audio\/int-1\/upload-1\.mp3\?t=\d{13}\.00000000-0000-0000-0000-000000000001\.[0-9a-f]{64}$/);
    expect(seen[1]).toEqual({ transcriptionId: 'plaud-task-1', plaud: { ...link, taskId: 'plaud-task-1', submittedAt: '2026-12-26T10:00:00.000Z' } });

    expect(world.blobs).toEqual({
      'transcripts/int-1/v1.json': {
        version: 1,
        source: 'plaud',
        provider: 'plaud',
        model: 'plaud-embedded',
        windows: 1,
        segments: [
          { start: 0, end: 4.5, speaker: 'Speaker 1', text: 'Welcome.' },
          { start: 4.5, end: 9, speaker: 'Speaker 2', text: `${GUEST} here.` },
          { start: 9, end: 12, speaker: 'Speaker 1', text: 'Good to have you.' },
          { start: 12, end: 13, speaker: 'Speaker 3', text: 'Yes.' },
        ],
        text: `Speaker 1: Welcome.\nSpeaker 2: ${GUEST} here.\nSpeaker 1: Good to have you.\nSpeaker 3: Yes.`,
      },
    });
    const record = { version: 1, provider: 'plaud', model: 'plaud-embedded', transcribedAt: '2026-12-26T10:00:00.000Z', windows: 1 };
    expect(world.state.doc.transcription).toEqual({ ...record, jobId: 'job-1', status: 'done' });
    expect(world.state.doc.provenance).toEqual({ source: 'url', audio, transcription: record });
    expect(world.state.doc.interview).toEqual({ stage: 'transcribed', error: null, window: 1, note: 'kept' });
    expect(world.usage).toEqual([
      expect.objectContaining({ provider: 'plaud', model: 'plaud-embedded', source: 'ai:recordingTranscript', audioSeconds: 3600, estimatedCostUsd: 0, unpriced: true, totalTokens: 0 }),
    ]);
    for (const secret of [GUEST, 'plaud-task-1', 'interview-audio', 'secret.example', 'int-1', 'Welcome']) expect(spoken(world)).not.toContain(secret);
  });

  it('a retried job, or a new one for the same recording, only asks about the work already sent', async () => {
    const plaud = { linkId: 'link', audioPath, taskId: 'plaud-task-0', submittedAt: '2026-12-26T09:00:00Z' };
    for (const jobId of ['job-1', 'job-2']) {
      const world = makeWorld({ doc: baseDoc({ transcription: { version: 1, jobId: 'job-1', status: 'running', plaud } }), jobs: { 'job-1': { status: jobId === 'job-1' ? 'running' : 'failed' } } });
      const report = await world.run({ jobId });
      expect(report).toMatchObject({ resumed: true, segments: 4 });
      expect(world.plaud.create).not.toHaveBeenCalled();
      expect(world.plaud.wait.mock.calls[0][0]).toMatchObject({ transcriptionId: 'plaud-task-0' });
      expect(world.usage).toEqual([]);
      expect(world.state.doc.transcription.plaud).toBeUndefined();
    }
  });

  it('sends again when the stored work is for another recording or too old for Plaud to still have', async () => {
    const plaud = { linkId: 'link', audioPath, taskId: 'plaud-task-0', submittedAt: '2026-12-26T09:00:00Z' };
    for (const stale of [{ ...plaud, audioPath: 'audio/int-1/before.mp3' }, { ...plaud, submittedAt: '2026-12-19T09:00:00Z' }, { ...plaud, submittedAt: undefined }]) {
      const world = makeWorld({ doc: baseDoc({ transcription: { version: 1, status: 'failed', plaud: stale } }) });
      await world.run();
      expect(world.plaud.create).toHaveBeenCalledTimes(1);
    }
  });

  it('does nothing when the queue delivers a finished job’s message again', async () => {
    const world = makeWorld({ doc: baseDoc({ transcription: { version: 1, jobId: 'job-1', status: 'done' } }) });
    expect(await world.run()).toMatchObject({ alreadyDone: true });
    expect(world.plaud.create).not.toHaveBeenCalled();
    expect(world.store.patchDoc).not.toHaveBeenCalled();
  });

  it('goes on with work whose time is a little ahead of this machine’s clock', async () => {
    const ahead = (minutes) => ({ linkId: 'link', audioPath, taskId: 'plaud-task-0', submittedAt: new Date(START + minutes * 60_000).toISOString() });
    const near = makeWorld({ doc: baseDoc({ transcription: { version: 1, plaud: ahead(4) } }) });
    expect((await near.run()).resumed).toBe(true);
    const far = makeWorld({ doc: baseDoc({ transcription: { version: 1, plaud: ahead(6) } }) });
    expect((await far.run()).resumed).toBe(false);
  });

  it('counts the minutes as soon as Plaud has the recording, even when the interview is gone by then', async () => {
    const world = makeWorld();
    world.plaud.create.mockImplementation(async () => {
      world.state.doc = null;
      return { transcriptionId: 'plaud-task-1' };
    });
    expect(await failed(world.run())).toMatchObject({ code: 'INTERVIEW_NOT_FOUND' });
    expect(world.usage).toEqual([expect.objectContaining({ audioSeconds: 3600, unpriced: true })]);
  });

  it('keeps what the owner saved while Plaud was working, and tries a write again when the interview changed under it', async () => {
    const world = makeWorld();
    world.plaud.wait.mockImplementation(async () => {
      world.state.doc = { ...world.state.doc, _etag: 'edited', interview: { ...world.state.doc.interview, note: 'edited' }, provenance: { ...world.state.doc.provenance, extra: 1 } };
      return { data: result };
    });
    const patch = world.store.patchDoc.getMockImplementation();
    let raced = false;
    world.store.patchDoc.mockImplementation(async (container, id, changes, options) => {
      if (changes.provenance && !raced) {
        raced = true;
        throw Object.assign(new Error('changed'), { code: 412 });
      }
      return patch(container, id, changes, options);
    });
    await world.run();
    expect(raced).toBe(true);
    expect(world.state.doc.interview).toMatchObject({ stage: 'transcribed', note: 'edited' });
    expect(world.state.doc.provenance.extra).toBe(1);
  });

  it('stores no transcript for an interview deleted while Plaud was working', async () => {
    const world = makeWorld();
    world.plaud.wait.mockImplementation(async () => {
      world.state.doc = { ...world.state.doc, provenance: { audio: { ...audio, deletedAt: '2026-12-26T10:01:00Z' } } };
      return { data: result };
    });
    expect(await failed(world.run())).toMatchObject({ code: 'INTERVIEW_DELETED' });
    expect(world.blobs).toEqual({});
    expect(world.log.warn.mock.calls.flat().join(' ')).toMatch(/failure not recorded \(INTERVIEW_DELETED\)/);
  });
});

describe('what stops it before anything is sent', () => {
  const nothingSent = (world) => {
    expect(world.plaud.create).not.toHaveBeenCalled();
    expect(world.usage).toEqual([]);
  };

  it('no interview, no recording, one being deleted, one over six hours, and one over 100 MB', async () => {
    const withAudio = (over) => baseDoc({ provenance: { audio: { ...audio, ...over } } });
    for (const [doc, code] of [
      [null, 'INTERVIEW_NOT_FOUND'],
      [{ ...baseDoc(), type: 'blog' }, 'INTERVIEW_NOT_FOUND'],
      [baseDoc({ provenance: {} }), 'AUDIO_MISSING'],
      [withAudio({ deletedAt: '2026-12-26T09:00:00Z' }), 'INTERVIEW_DELETED'],
      [withAudio({ durationSec: MAX_AUDIO_SECONDS + 1 }), 'TOO_LONG'],
      [withAudio({ bytes: MAX_AUDIO_BYTES + 1 }), 'TOO_LARGE'],
    ]) {
      const world = makeWorld({ doc });
      expect(await failed(world.run())).toMatchObject({ code });
      nothingSent(world);
    }
    expect((await makeWorld({ doc: withAudio({ durationSec: MAX_AUDIO_SECONDS, bytes: MAX_AUDIO_BYTES }) }).run()).minutes).toBe(60);
  });

  it('another transcription of the same interview still queued or running', async () => {
    const world = makeWorld({ doc: baseDoc({ transcription: { version: 1, jobId: 'job-0' } }), jobs: { 'job-0': { status: 'running' } } });
    expect(await failed(world.run())).toMatchObject({ code: 'TRANSCRIPTION_IN_FLIGHT', status: 409 });
    nothingSent(world);
    expect(world.store.patchDoc).not.toHaveBeenCalled();
  });

  it('the task switched off; and a router that answers with a model, or cannot, means on', async () => {
    const off = makeWorld();
    off.ai.modelForTask.mockRejectedValue(new AiFeatureDisabledError('recordingTranscript'));
    expect(await failed(off.run())).toMatchObject({ code: 'AI_FEATURE_DISABLED' });
    expect(off.state.doc.interview).toMatchObject({ stage: 'failed', error: expect.stringMatching(/turned off/) });
    nothingSent(off);
    const on = makeWorld();
    on.ai.modelForTask.mockResolvedValue({ provider: 'plaud' });
    expect((await on.run()).segments).toBe(4);
  });

  it('missing keys or link settings, with a sentence that names another way', async () => {
    for (const [name, code] of [['PLAUD_EMBEDDED_CLIENT_ID', 'PLAUD_NOT_CONFIGURED'], ['PREVIEW_SIGNING_SECRET', 'AUDIO_LINK_NOT_CONFIGURED'], ['PUBLIC_API_ORIGIN', 'AUDIO_LINK_NOT_CONFIGURED']]) {
      const world = makeWorld();
      expect(await failed(world.run({ env: { ...env, [name]: '' } }))).toMatchObject({ code });
      expect(world.state.doc.interview.error).toMatch(/pick a stored recording that already has a transcript/);
      nothingSent(world);
    }
  });

  it('the month’s minutes: refused when this recording would pass them, taken when it exactly fills them', async () => {
    const limit = { ...env, INTERVIEW_TRANSCRIPTION_MONTHLY_MINUTES: '100' };
    const over = makeWorld({ monthRows: [{ audioSeconds: 41 * 60 }] });
    const error = await failed(over.run({ env: limit }));
    expect(error).toMatchObject({ code: 'BUDGET_EXCEEDED', status: 429, message: expect.stringMatching(/41 of the 100 minutes.*needs about 60/) });
    nothingSent(over);
    const exact = makeWorld({ monthRows: [{ audioSeconds: 40 * 60 }] });
    expect((await exact.run({ env: limit })).segments).toBe(4);
    // Going on with work already sent uses no new minutes, so the limit does not stop it.
    const plaud = { linkId: 'link', audioPath, taskId: 't', submittedAt: '2026-12-26T09:00:00Z' };
    const going = makeWorld({ monthRows: [{ audioSeconds: 100 * 60 }], doc: baseDoc({ transcription: { status: 'failed', plaud } }) });
    expect((await going.run({ env: limit })).resumed).toBe(true);
  });

  it('a recording whose path no link can name', async () => {
    const world = makeWorld({ doc: baseDoc({ provenance: { audio: { ...audio, path: 'audio/int-1.mp3' } } }) });
    expect(await failed(world.run())).toMatchObject({ code: 'AUDIO_LINK_NOT_CONFIGURED' });
    nothingSent(world);
    expect(world.state.doc.transcription.plaud).toBeUndefined();
  });
});

describe('when Plaud does not deliver', () => {
  const upstream = (code, status = 0) => new PlaudEmbeddedError('task plaud-task-1 https://api.example.test/file words', { code, status });

  it('refuses the recording: our sentence is stored, the link is closed, and no minutes are counted', async () => {
    for (const [error, code] of [
      [upstream('PLAUD_EMBEDDED_UNAUTHENTICATED', 401), 'PLAUD_UNAUTHENTICATED'],
      [upstream('PLAUD_EMBEDDED_RATE_LIMITED', 429), 'PLAUD_RATE_LIMITED'],
      [upstream(null, 400), 'PLAUD_UNAVAILABLE'],
      [new TypeError('fetch failed for https://api.example.test/file'), 'PLAUD_UNAVAILABLE'],
    ]) {
      const world = makeWorld();
      world.plaud.create.mockRejectedValue(error);
      expect(await failed(world.run())).toMatchObject({ code });
      expect(world.state.doc.interview.stage).toBe('failed');
      expect(world.state.doc.transcription).toEqual({ version: 1, jobId: 'job-1', status: 'failed', provider: 'plaud', model: 'plaud-embedded' });
      expect(world.usage).toEqual([]);
      for (const secret of ['plaud-task-1', 'example.test', 'words']) expect(spoken(world)).not.toContain(secret);
    }
  });

  it('gives up on the work when Plaud says it failed, was cancelled, is gone, or held no speech', async () => {
    for (const [outcome, code] of [
      [upstream('PLAUD_EMBEDDED_FAILURE'), 'PLAUD_FAILED'],
      [upstream('PLAUD_EMBEDDED_REVOKED'), 'PLAUD_FAILED'],
      [upstream(null, 404), 'PLAUD_RESULT_GONE'],
      [upstream('PLAUD_EMBEDDED_NO_DATA'), 'PLAUD_FAILED'],
      [upstream(null, 400), 'PLAUD_FAILED'],
      [{ data: { results: [] } }, 'TRANSCRIPT_EMPTY'],
    ]) {
      const world = makeWorld();
      world.plaud.wait.mockImplementation(async () => {
        if (outcome instanceof Error) throw outcome;
        return outcome;
      });
      expect(await failed(world.run())).toMatchObject({ code });
      expect(world.state.doc.transcription.plaud).toBeUndefined();
      expect(world.blobs).toEqual({});
      for (const secret of ['plaud-task-1', 'example.test']) expect(spoken(world)).not.toContain(secret);
    }
  });

  it('keeps the work when the time runs out, says to come back, and the next run finishes it without sending again', async () => {
    const world = makeWorld();
    world.plaud.wait.mockRejectedValueOnce(upstream('PLAUD_EMBEDDED_TIMEOUT'));
    expect(await failed(world.run())).toMatchObject({ code: 'PLAUD_STILL_WORKING' });
    expect(world.plaud.wait.mock.calls[0][0].timeoutMs).toBe(WAIT_BUDGET_MS);
    expect(world.state.doc.transcription).toMatchObject({ status: 'failed', plaud: { taskId: 'plaud-task-1' } });
    expect(world.state.doc.interview.error).toMatch(/does not send the recording a second time/);
    expect(await world.run({ jobId: 'job-2', transcriptVersion: 2 })).toMatchObject({ resumed: true, transcriptVersion: 2 });
    expect(world.plaud.create).toHaveBeenCalledTimes(1);
    expect(world.usage).toHaveLength(1);
  });

  it('rides out a few failed questions in a row, and keeps the work when they do not stop', async () => {
    const world = makeWorld();
    world.plaud.wait
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockRejectedValueOnce(upstream(null, 503))
      .mockRejectedValueOnce(upstream('PLAUD_EMBEDDED_RATE_LIMITED', 429));
    expect((await world.run()).segments).toBe(4);
    expect(world.plaud.wait).toHaveBeenCalledTimes(4);

    const down = makeWorld();
    down.plaud.wait.mockRejectedValue(upstream(null, 503));
    expect(await failed(down.run())).toMatchObject({ code: 'PLAUD_UNAVAILABLE' });
    expect(down.plaud.wait).toHaveBeenCalledTimes(6);
    expect(down.state.doc.transcription.plaud.taskId).toBe('plaud-task-1');
  });

  it('stops asking when its own time is nearly up', async () => {
    const world = makeWorld();
    world.plaud.wait.mockImplementation(async () => {
      world.passTime(WAIT_BUDGET_MS);
      throw new TypeError('fetch failed');
    });
    expect(await failed(world.run())).toMatchObject({ code: 'PLAUD_UNAVAILABLE' });
    expect(world.plaud.wait).toHaveBeenCalledTimes(1);
  });

  it('stops at once when the job is stopped, before sending and while sending or waiting', async () => {
    const early = new AbortController();
    early.abort(new Error('job timed out'));
    const before = makeWorld();
    await expect(before.run({ signal: early.signal })).rejects.toThrow('job timed out');
    expect(before.plaud.create).not.toHaveBeenCalled();
    for (const step of ['create', 'wait']) {
      const controller = new AbortController();
      const world = makeWorld();
      world.plaud[step].mockImplementation(async () => {
        controller.abort();
        throw new Error('job timed out');
      });
      await expect(world.run({ signal: controller.signal })).rejects.toThrow('job timed out');
    }
  });

  it('says out loud when the usage row could not be written, since the month’s minutes are read from it', async () => {
    const world = makeWorld();
    world.store.upsertDoc.mockRejectedValue(new Error('down'));
    await world.run();
    expect(world.log.warn).toHaveBeenCalledWith('interview-transcribe: v1 usage row not written');
  });
});
