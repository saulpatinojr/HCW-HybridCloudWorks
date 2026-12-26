/**
 * transcribe.js — the `interview-transcribe` job (ADR 0040 D3, #1565; ADR
 * 0055 gave the work to Plaud).
 *
 *   payload { interviewId, transcriptVersion }
 *     → the document's provenance.audio names the recording
 *     → Plaud is given a signed link to that one file (audio-link.js), and
 *       the id of its work is stored on the interview
 *     → the job asks Plaud until the transcript is ready
 *     → the transcript is written to transcripts/<id>/v<n>.json, and the
 *       link and the id are removed from the interview
 *
 * RESUME (plaud-transcription.js). A run that finds an id for the same
 * recording asks about it and sends nothing. A long recording can take
 * longer than one job may run; the job then stops with a sentence saying so
 * and keeps the id, and the next Transcribe goes on waiting.
 *
 * LIMITS. Six hours and 100 MB a recording (storage.js), and a number of
 * minutes a month (budget.js), checked before the recording is sent. Plaud's
 * price after its free hours is not published, so the usage row records the
 * minutes and is marked unpriced; no dollar figure is made up.
 *
 * WRITES. Waiting takes minutes, and the owner may be editing the interview
 * meanwhile. So every write after the first reads the document again and
 * writes under the version it read (`patchInterview`).
 *
 * WHAT IS LOGGED: the version, minutes, counts and elapsed time. Never a
 * segment, a name, the link, Plaud's id or the file name. What is stored on
 * failure is a sentence written in this repository, never Plaud's words.
 */
import { randomUUID } from 'node:crypto';
import { getCostEstimate as routerCostEstimate, modelForTask as routerModelForTask } from '../ai/router.js';
import { featureSource, recordAiUsage } from '../ai/usage.js';
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { storedFailure } from '../http/error-response.js';
import { JobFailedError } from '../jobs.js';
import { assertMinutesLeft } from './budget.js';
import { plaudNotReady, resumablePlaud, sendToPlaud, waitForPlaud } from './plaud-transcription.js';
import { INTERVIEWS_AUDIO_CONTAINER, MAX_AUDIO_SECONDS, transcriptBlobPath } from './storage.js';
import { transcriptDocument } from './transcript-text.js';
import { assertNoOtherRun, assertTaskOn, liveInterview, recordingOf } from './transcribe-checks.js';

export const TRANSCRIBE_JOB_TYPE = 'interview-transcribe';
export const TRANSCRIBE_TASK = 'recordingTranscript';
export const TRANSCRIBE_JOB_MAX_PAYLOAD_BYTES = 1024;
export const TRANSCRIBE_JOB_TIMEOUT_MS = 25 * 60 * 1000;
export const CONTENT_CONTAINER = 'content';

/** The job stops asking three minutes before its own time is up, so it can still write down where it got to. */
export const WAIT_BUDGET_MS = TRANSCRIBE_JOB_TIMEOUT_MS - 3 * 60 * 1000;

/** Who made the transcript, as the usage row and the transcript name it. */
export const TRANSCRIBER = Object.freeze({ provider: 'plaud', model: 'plaud-embedded' });

const MAX_WRITE_TRIES = 4;

/**
 * Bytes a second at a LOW bitrate for each type, so the length a file's
 * size implies errs long and the month's minutes err high: 64 kbps for the
 * compressed types, 16-bit stereo at 44.1 kHz for wav.
 */
export const BYTES_PER_SECOND = Object.freeze({
  'audio/mpeg': 8000,
  'audio/mp4': 8000,
  'audio/wav': 176_400,
});

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const objectOr = (value) => (isObject(value) ? value : {});

/** `{ interviewId, transcriptVersion }`, or a refusal. Shared with the route that enqueues. */
export function parseTranscribePayload(payload) {
  const interviewId = typeof payload?.interviewId === 'string' ? payload.interviewId.trim() : '';
  if (!ID.test(interviewId)) return { error: 'interviewId is required.' };
  const version = Number(payload?.transcriptVersion);
  if (!Number.isInteger(version) || version < 1 || version > 999) {
    return { error: 'transcriptVersion must be a whole number from 1 to 999.' };
  }
  return { value: { interviewId, transcriptVersion: version } };
}

/** The recording's length: the one its headers gave, else the length its size implies at a low bitrate. */
export function audioSeconds({ durationSec, bytes, contentType }) {
  const known = Number.isFinite(durationSec) && durationSec > 0;
  const rate = BYTES_PER_SECOND[contentType] || BYTES_PER_SECOND['audio/mpeg'];
  const seconds = known ? durationSec : Math.ceil((Number(bytes) || 0) / rate);
  return Math.min(Math.max(seconds, 1), MAX_AUDIO_SECONDS);
}

/**
 * Change the interview as it stands now: read it, work out the change, write
 * it only if nobody wrote in between, and try again when somebody did.
 *
 * @param {object} run
 * @param {(doc: object) => object} changeOf - the fields to write, from the document just read
 */
async function patchInterview(run, changeOf) {
  const { store, container, interviewId } = run;
  for (let attempt = 1; ; attempt += 1) {
    const doc = liveInterview(await store.readDoc(container, interviewId, interviewId));
    try {
      return await store.patchDoc(container, interviewId, changeOf(doc), { ifMatch: doc._etag });
    } catch (error) {
      if (!isPreconditionFailed(error) || attempt >= MAX_WRITE_TRIES) throw error;
    }
  }
}

/** The transcription block while the job is at work: who, which version, and Plaud's side of it. */
const working = (run, plaud) => ({
  version: run.transcriptVersion,
  jobId: run.jobId,
  status: 'running',
  ...TRANSCRIBER,
  plaud,
});

const stageOf = (doc, stage, extra = {}) => ({ ...objectOr(doc.interview), stage, error: null, ...extra });

/**
 * Transcribe one interview's recording into one transcript version.
 *
 * @param {object} args
 * @param {string} args.interviewId
 * @param {number} args.transcriptVersion
 * @param {{ readDoc: Function, patchDoc: Function, queryDocs: Function, upsertDoc: Function }} args.store
 * @param {{ uploadBlob: Function }} args.storage
 * @param {{ modelForTask: Function, getCostEstimate: Function }} [args.ai] - the router by default
 * @param {{ create?: Function, wait?: Function }} [args.plaud] - plaud-embedded.js by default
 * @param {object} [args.env]
 * @param {typeof fetch} [args.fetch]
 * @param {(ms: number) => Promise<void>} [args.sleep]
 * @param {() => Date} [args.now]
 * @param {() => string} [args.uuid]
 * @param {{ log?: Function, warn?: Function }} [args.log]
 * @param {AbortSignal} [args.signal]
 * @param {string} [args.jobId]
 * @returns {Promise<{ interviewId: string, transcriptVersion: number, segments: number, minutes: number, provider: string, model: string, resumed: boolean }>}
 */
export async function transcribeInterview({
  interviewId,
  transcriptVersion,
  store,
  storage,
  ai = { modelForTask: routerModelForTask, getCostEstimate: routerCostEstimate },
  plaud = {},
  env = process.env,
  fetch: fetchImpl = globalThis.fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  now = () => new Date(),
  uuid = randomUUID,
  log = null,
  signal = null,
  jobId = null,
  container = CONTENT_CONTAINER,
}) {
  const startedAt = now().getTime();
  const doc = await store.readDoc(container, interviewId, interviewId);
  const audio = recordingOf(doc);
  await assertNoOtherRun(store, doc, jobId);
  if (alreadyDone(doc, { jobId, transcriptVersion })) return doneReport({ interviewId, transcriptVersion });
  const run = {
    interviewId,
    transcriptVersion,
    store,
    storage,
    ai,
    plaud,
    env,
    fetch: fetchImpl,
    sleep,
    now,
    uuid,
    log,
    signal,
    jobId,
    container,
    audio,
    deadline: startedAt + WAIT_BUDGET_MS,
  };

  try {
    await assertTaskOn(ai);
    const refusal = plaudNotReady(env);
    if (refusal) throw new JobFailedError(refusal.error, { code: refusal.code, status: refusal.status });
    const earlier = resumablePlaud(doc.transcription, audio.path, startedAt);
    const taskId = earlier ? await goOnWaiting(run, earlier) : await send(run);
    const transcript = await waitForPlaud({ taskId, ...run, clock: () => now().getTime(), wait: plaud.wait });
    return await finish(run, transcript, { resumed: Boolean(earlier), startedAt });
  } catch (error) {
    await recordFailure(run, error);
    throw error;
  }
}

/** True when this same job already finished: the queue can deliver one message twice. */
const alreadyDone = ({ transcription }, { jobId, transcriptVersion }) =>
  Boolean(jobId) && transcription?.jobId === jobId && transcription.status === 'done' && transcription.version === transcriptVersion;

const doneReport = (ids) => ({ ...ids, ...TRANSCRIBER, resumed: true, alreadyDone: true });

/** An earlier run already sent this recording: say this job is on it, and send nothing. */
async function goOnWaiting(run, earlier) {
  await patchInterview(run, (doc) => ({ transcription: working(run, earlier), interview: stageOf(doc, 'transcribing') }));
  return earlier.taskId;
}

/** Send the recording to Plaud, and at once count its minutes (they are spent even if the interview is gone) and store Plaud's id. */
async function send(run) {
  const { audio, now, store, env } = run;
  const seconds = audioSeconds(audio);
  await assertMinutesLeft({ store, env, now, audioSeconds: seconds });
  if (run.signal?.aborted) throw run.signal.reason || new Error('aborted');

  // The link works only while its id is on the interview, so the id is
  // written before Plaud is told the address.
  const link = { linkId: run.uuid(), audioPath: audio.path };
  await patchInterview(run, (doc) => ({ transcription: working(run, link), interview: stageOf(doc, 'transcribing', { window: 0 }) }));
  const taskId = await sendToPlaud({ ...run, audioPath: audio.path, linkId: link.linkId, create: run.plaud.create });

  const row = await recordAiUsage(
    { store, ai: run.ai, uuid: run.uuid, now },
    { ...TRANSCRIBER, source: featureSource(TRANSCRIBE_TASK), unpriced: true, audioSeconds: seconds }
  );
  // recordAiUsage swallows a failed write by contract; the month's minutes
  // are read from these rows, so a missing one is said out loud.
  if (!row) run.log?.warn?.(`${TRANSCRIBE_JOB_TYPE}: v${run.transcriptVersion} usage row not written`);
  await patchInterview(run, () => ({ transcription: working(run, { ...link, taskId, submittedAt: now().toISOString() }) }));
  return taskId;
}

/** Write the transcript, record it on the interview, and close the link. */
async function finish(run, { segments, durationSec }, { resumed, startedAt }) {
  const { interviewId, transcriptVersion, jobId, now } = run;
  liveInterview(await run.store.readDoc(run.container, interviewId, interviewId));
  const transcript = transcriptDocument({ version: transcriptVersion, source: 'plaud', segments, ...TRANSCRIBER, windows: 1 });
  await run.storage.uploadBlob(
    INTERVIEWS_AUDIO_CONTAINER,
    transcriptBlobPath(interviewId, transcriptVersion),
    JSON.stringify(transcript),
    'application/json'
  );
  const record = { version: transcriptVersion, ...TRANSCRIBER, transcribedAt: now().toISOString(), windows: 1 };
  // No `plaud` block: the link stops working here.
  await patchInterview(run, (doc) => ({
    transcription: { ...record, jobId, status: 'done' },
    provenance: { ...objectOr(doc.provenance), transcription: record },
    interview: stageOf(doc, 'transcribed', { window: 1 }),
  }));
  const minutes = Math.ceil((durationSec ?? audioSeconds(run.audio)) / 60);
  run.log?.log?.(
    `${TRANSCRIBE_JOB_TYPE}: v${transcriptVersion} done: ${minutes} minute(s), ${segments.length} segments, ${now().getTime() - startedAt} ms` +
      (resumed ? ', went on from an earlier run' : '')
  );
  return { interviewId, transcriptVersion, segments: segments.length, minutes, ...TRANSCRIBER, resumed };
}

/**
 * The interview records the failure in a sentence of ours. Plaud's side of
 * it is kept when the work may still finish (its time ran out, a dropped
 * connection), so the next run can go on; otherwise it is removed, which
 * also closes the link. A link nobody was told about is always removed.
 */
async function recordFailure(run, error) {
  const sentence = storedFailure(error, 'Transcription failed.');
  try {
    await patchInterview(run, (doc) => {
      const plaud = objectOr(doc.transcription).plaud;
      const keep = error?.keepTask !== false && isObject(plaud) && Boolean(plaud.taskId);
      return {
        transcription: { version: run.transcriptVersion, jobId: run.jobId, status: 'failed', ...TRANSCRIBER, ...(keep ? { plaud } : {}) },
        interview: { ...objectOr(doc.interview), stage: 'failed', error: sentence },
      };
    });
  } catch (writeError) {
    run.log?.warn?.(`${TRANSCRIBE_JOB_TYPE}: v${run.transcriptVersion} failure not recorded (${writeError?.code ?? 'unknown'})`);
  }
}
