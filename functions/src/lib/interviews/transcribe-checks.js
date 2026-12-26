/**
 * interviews/transcribe-checks.js — what is checked before a recording is
 * sent anywhere: the interview has one, it is inside Plaud's limits, no
 * other transcription of it is still running, and the task is switched on.
 * Each refusal is a sentence written here. The transcribe route
 * (job-routes.js) asks the same questions before it queues the job.
 */
import { JOBS_CONTAINER, JobFailedError, TERMINAL_JOB_STATUSES } from '../jobs.js';
import { tooLong } from './duration.js';
import { MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS } from './storage.js';
import { isTombstoned } from './upload-checks.js';

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Why Plaud cannot take a recording of this length or size, as `{ error, code }`, or null. */
export function limitRefusal({ durationSec, bytes }) {
  if (tooLong(durationSec)) {
    return {
      error: `The recording is ${Math.round(durationSec / 60)} minutes long; the most one transcription can take is ${MAX_AUDIO_SECONDS / 3600} hours. Split it and upload the parts as separate interviews.`,
      code: 'TOO_LONG',
    };
  }
  if (Number(bytes) > MAX_AUDIO_BYTES) {
    return {
      error: `The recording file is ${Math.ceil(bytes / 1024 / 1024)} MB; the most that can be sent for transcription is ${MAX_AUDIO_BYTES / 1024 / 1024} MB. Export it as M4A or MP3 at a lower quality, or split it, and upload it again.`,
      code: 'TOO_LARGE',
    };
  }
  return null;
}

/** The interview, still there and not being deleted; throws otherwise. */
export function liveInterview(doc) {
  if (!doc || doc.type !== 'interview') {
    throw new JobFailedError('No interview with that id.', { code: 'INTERVIEW_NOT_FOUND', status: 404 });
  }
  if (isTombstoned(doc)) {
    throw new JobFailedError('This interview is being deleted; nothing was transcribed.', { code: 'INTERVIEW_DELETED', status: 409 });
  }
  return doc;
}

/** The interview's recording (`provenance.audio`); throws when there is no interview, no recording, or one over a limit. */
export function recordingOf(doc) {
  liveInterview(doc);
  const audio = isObject(doc.provenance) && isObject(doc.provenance.audio) ? doc.provenance.audio : null;
  if (!audio?.path || !audio.contentType) {
    throw new JobFailedError('This interview has no recording to transcribe; upload one or fetch it from a URL first.', {
      code: 'AUDIO_MISSING',
      status: 422,
    });
  }
  const refusal = limitRefusal(audio);
  if (refusal) throw new JobFailedError(refusal.error, { code: refusal.code, status: 422 });
  return audio;
}

/**
 * One job per transcript at a time, whichever door queued it: the routes
 * answer 409, and the generic enqueueJob route does not, so the worker
 * checks too. The job the document names is this one (a re-run after the
 * sweeper re-queued it) or a finished one; another still queued or
 * running means this run must not write over its work.
 */
export async function assertNoOtherRun(store, doc, jobId) {
  const named = isObject(doc.transcription) ? doc.transcription.jobId : null;
  if (typeof named !== 'string' || !named || named === jobId) return;
  const other = await store.readDoc(JOBS_CONTAINER, named, named);
  if (other && !TERMINAL_JOB_STATUSES.includes(other.status)) {
    throw new JobFailedError('Another transcription of this interview is still running; wait for it to finish.', {
      code: 'TRANSCRIPTION_IN_FLIGHT',
      status: 409,
    });
  }
}

/**
 * The task's on/off switch (AI Engine, Tasks). Plaud is not one of the
 * router's providers, so a task that is on has no model to resolve to and
 * the router answers AI_NOT_CONFIGURED: that answer means "on". Off, and
 * anything else that went wrong, is thrown.
 */
export async function assertTaskOn(ai) {
  try {
    await ai.modelForTask({ task: 'recordingTranscript' });
  } catch (error) {
    if (error?.code !== 'AI_NOT_CONFIGURED') throw error;
  }
}
