/**
 * interviews/plaud-transcription.js — one interview recording through Plaud
 * (ADR 0055): what must be set up first, sending it once, waiting for the
 * answer, and what to say when it does not come.
 *
 * SENT ONCE. Plaud answers a submission with an id, and the id is written on
 * the interview (`transcription.plaud`) before the waiting starts:
 *
 *   { linkId, audioPath, taskId, submittedAt }
 *
 * A run that finds an id for the same recording only asks about it. That
 * covers a job the queue runs twice, a worker that died, and the owner
 * pressing Transcribe again after a long recording ran out of time. Plaud
 * keeps a result for seven days, so an older id is not used. One gap is left
 * open: a worker that dies between Plaud's answer and that write sends the
 * recording a second time.
 *
 * Plaud's own messages can quote the file or its id, so none of them is
 * stored or shown. Each outcome has a sentence written here.
 */
import { readKey } from '../ai/router.js';
import { JobFailedError } from '../jobs.js';
import {
  createTranscription,
  isPlaudEmbeddedConfigured,
  normalizeEmbeddedResult,
  waitForTranscription,
} from '../podcast/plaud-embedded.js';
import { CLOCK_DIFFERENCE_MS, audioLinkFor, publicApiOrigin } from './audio-link.js';

/** How often the job asks Plaud. Its limit is 60 questions a minute. */
export const POLL_INTERVAL_MS = 15_000;
/** Plaud keeps results for 7 days; an id is trusted for one day less. */
export const RESULT_KEPT_MS = 6 * 24 * 60 * 60 * 1000;
/** How many failed questions in a row are put down to a bad connection. */
const MAX_POLL_FAILURES = 5;

const USE_ANOTHER =
  'You can still pick a stored recording that already has a transcript, or paste the transcript.';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** What is missing before a recording can be sent, as `{ error, code, status }`, or null when nothing is. */
export function plaudNotReady(env = process.env) {
  if (!isPlaudEmbeddedConfigured(env)) {
    return {
      error: `Plaud is not set up to transcribe files yet: its client id and API key (PLAUD-EMBEDDED-CLIENT-ID and PLAUD-EMBEDDED-API-KEY on Integrations, Keys) are missing. ${USE_ANOTHER}`,
      code: 'PLAUD_NOT_CONFIGURED',
      status: 409,
    };
  }
  if (!readKey(env, 'PREVIEW_SIGNING_SECRET') || !publicApiOrigin(env)) {
    return {
      error: `Plaud needs a private link to fetch the recording, and this site cannot make one: PREVIEW_SIGNING_SECRET or PUBLIC_API_ORIGIN is not set. ${USE_ANOTHER}`,
      code: 'AUDIO_LINK_NOT_CONFIGURED',
      status: 409,
    };
  }
  return null;
}

/**
 * The stored Plaud task a new run can go on waiting for, or null: it must
 * have an id, be for the recording the interview has now, and be recent
 * enough for Plaud to still hold the result. The machine that wrote the time
 * may be a little ahead of this one.
 */
export function resumablePlaud(transcription, audioPath, nowMs) {
  const plaud = isObject(transcription?.plaud) ? transcription.plaud : null;
  if (!plaud?.taskId || plaud.audioPath !== audioPath) return null;
  const age = nowMs - Date.parse(plaud.submittedAt);
  return age >= -CLOCK_DIFFERENCE_MS && age < RESULT_KEPT_MS ? plaud : null;
}

/** Sentences by Plaud error code; `keep` says the task may still finish, so its id stays on the interview. */
const OUTCOMES = Object.freeze({
  PLAUD_EMBEDDED_NOT_CONFIGURED: { sentence: `Plaud is not set up to transcribe files yet. ${USE_ANOTHER}`, code: 'PLAUD_NOT_CONFIGURED', keep: true },
  PLAUD_EMBEDDED_UNAUTHENTICATED: {
    sentence: `Plaud refused this site's client id or API key. Check both on Integrations, Keys. ${USE_ANOTHER}`,
    code: 'PLAUD_UNAUTHENTICATED',
    keep: true,
  },
  PLAUD_EMBEDDED_RATE_LIMITED: { sentence: 'Plaud is taking no more requests just now. Press Transcribe again in a few minutes.', code: 'PLAUD_RATE_LIMITED', keep: true },
  PLAUD_EMBEDDED_TIMEOUT: {
    sentence: 'Plaud is still working on this recording. Press Transcribe again in a while: it goes on from where it is and does not send the recording a second time.',
    code: 'PLAUD_STILL_WORKING',
    keep: true,
  },
  PLAUD_EMBEDDED_FAILURE: { sentence: `Plaud could not transcribe this recording. ${USE_ANOTHER}`, code: 'PLAUD_FAILED', keep: false },
  PLAUD_EMBEDDED_NO_DATA: { sentence: `Plaud finished but sent back no transcript. Press Transcribe again to send the recording once more. ${USE_ANOTHER}`, code: 'PLAUD_FAILED', keep: false },
  PLAUD_EMBEDDED_REVOKED: { sentence: `Plaud cancelled this transcription. Press Transcribe again. ${USE_ANOTHER}`, code: 'PLAUD_FAILED', keep: false },
});

const GONE = {
  sentence: 'Plaud no longer has this transcription. Press Transcribe again to send the recording once more.',
  code: 'PLAUD_RESULT_GONE',
  keep: false,
};
const REFUSED = {
  sentence: `Plaud refused to give back this transcription. Press Transcribe again to send the recording once more. ${USE_ANOTHER}`,
  code: 'PLAUD_FAILED',
  keep: false,
};
const NO_ANSWER = { sentence: `Plaud did not answer as expected. Press Transcribe again. ${USE_ANOTHER}`, code: 'PLAUD_UNAVAILABLE', keep: true };

/** 408 and 425 ask for another try; every other 4xx will say the same next time. */
const isFinal = (status) => status >= 400 && status < 500 && status !== 408 && status !== 425;

/** What an answer without a code of its own means when Plaud was asked about a task it has. */
function askedOutcome(status) {
  if (status === 404) return GONE;
  return isFinal(status) ? REFUSED : NO_ANSWER;
}

/** A Plaud failure as the job's own; `keepTask` travels with it for the write that records the failure. */
export function plaudFailure(error, { asking = false } = {}) {
  const outcome = OUTCOMES[error?.code] ?? (asking ? askedOutcome(error?.status) : NO_ANSWER);
  const failure = new JobFailedError(outcome.sentence, { code: outcome.code, status: 502 });
  failure.keepTask = outcome.keep;
  return failure;
}

/** Give Plaud the link to one recording; answers its id for the work. */
export async function sendToPlaud({ interviewId, audioPath, linkId, env, now, fetch, signal, create = createTranscription }) {
  const fileUrl = audioLinkFor({
    secret: readKey(env, 'PREVIEW_SIGNING_SECRET'),
    origin: publicApiOrigin(env),
    interviewId,
    blobPath: audioPath,
    linkId,
    nowMs: now().getTime(),
  });
  if (!fileUrl) {
    throw new JobFailedError(`This recording has no address Plaud can be given. Upload it again. ${USE_ANOTHER}`, {
      code: 'AUDIO_LINK_NOT_CONFIGURED',
      status: 422,
    });
  }
  try {
    const { transcriptionId } = await create({ fileUrl, env, fetch, signal });
    return transcriptionId;
  } catch (error) {
    if (signal?.aborted) throw error;
    throw plaudFailure(error);
  }
}

/** A failure of one question that the next one may not have: a dropped connection, a busy or broken server. */
const mayPass = (error) => {
  if (error?.code === 'PLAUD_EMBEDDED_RATE_LIMITED') return true;
  const named = String(error?.code || '').startsWith('PLAUD_EMBEDDED_');
  return !named && !isFinal(error?.status);
};

/**
 * Wait for one Plaud task and answer its transcript as
 * `{ segments, durationSec }`, in the shape every transcript version has.
 */
export async function waitForPlaud({ taskId, env, fetch, sleep, clock, deadline, signal, wait = waitForTranscription }) {
  for (let failures = 0; ; failures += 1) {
    try {
      const timeoutMs = Math.max(deadline - clock(), 1);
      const task = await wait({ transcriptionId: taskId, env, fetch, sleep, intervalMs: POLL_INTERVAL_MS, timeoutMs, now: clock, signal });
      return transcriptOf(task.data);
    } catch (error) {
      if (signal?.aborted || error instanceof JobFailedError) throw error;
      const tryAgain = mayPass(error) && failures < MAX_POLL_FAILURES && clock() + POLL_INTERVAL_MS < deadline;
      if (!tryAgain) throw plaudFailure(error, { asking: true });
      await sleep(POLL_INTERVAL_MS);
    }
  }
}

/** Plaud's result as transcript segments: seconds, and speakers named in the order they are first heard. */
function transcriptOf(data) {
  const { segments, durationMs } = normalizeEmbeddedResult(data);
  if (segments.length === 0) {
    const failure = new JobFailedError(`Plaud found no speech in this recording. ${USE_ANOTHER}`, { code: 'TRANSCRIPT_EMPTY', status: 422 });
    failure.keepTask = false;
    throw failure;
  }
  const names = new Map();
  const nameOf = (speaker) => {
    const key = speaker ?? '';
    if (!names.has(key)) names.set(key, `Speaker ${names.size + 1}`);
    return names.get(key);
  };
  return {
    durationSec: durationMs === null ? null : durationMs / 1000,
    segments: segments.map((s) => ({
      start: (s.startMs ?? 0) / 1000,
      end: (s.endMs ?? s.startMs ?? 0) / 1000,
      speaker: nameOf(s.speaker),
      text: s.text,
    })),
  };
}
