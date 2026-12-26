/**
 * job.js — the `make-intro-music` job: make one intro from the owner's
 * description and keep it as the draft to listen to. The saved one is not
 * touched. One attempt at a time, claimed on the record, so a second press
 * cannot pay twice.
 */
import { storedFailure } from '../http/error-response.js';
import { JobFailedError } from '../job-model.js';
import { USAGE_SOURCES, recordAiUsage } from '../ai/usage.js';
import { MUSIC_MODEL, composeIntro } from './compose.js';
import { INTRO_MUSIC_CONTAINER, isMaking, parseIntroPayload, trackFile } from './model.js';
import { changeIntro, newTrackId, removeUnusedTracks } from './record.js';

/** A minute short of the job's own limit: after that no write is let through, so a charge could not be recorded. */
const COMPOSING_LIMIT_MS = 4 * 60 * 1000;

const recordSpend = ({ store, ai }, { credits, creditsEstimated }) =>
  recordAiUsage(
    { store, ai },
    {
      provider: 'elevenlabs',
      model: MUSIC_MODEL,
      completionTokens: credits,
      estimatedTokens: creditsEstimated,
      source: USAGE_SOURCES.introMusic,
    }
  );

/** Remove music that was stored but could not be put on the record: nothing would ever name it. */
const discard = async ({ storage }, track) => {
  if (track) await storage.deleteBlob(INTRO_MUSIC_CONTAINER, trackFile(track.id)).catch(() => {});
};

async function makeTrack(deps, { prompt, seconds, signal }) {
  const made = await deps.compose({ prompt, seconds, signal: AbortSignal.any([signal, AbortSignal.timeout(COMPOSING_LIMIT_MS)].filter(Boolean)), onSpent: (spent) => recordSpend(deps, spent) });
  const at = deps.now();
  const track = {
    id: newTrackId(at),
    prompt,
    durationSeconds: made.durationSeconds,
    credits: made.credits,
    creditsEstimated: made.creditsEstimated,
    madeAt: at.toISOString(),
  };
  await deps.storage.uploadBlob(INTRO_MUSIC_CONTAINER, trackFile(track.id), made.audio, 'audio/mpeg');
  return track;
}

/**
 * @param {object} payload `{ prompt, seconds }`
 * @param {object} deps store, storage (uploadBlob, deleteBlob), ai (getCostEstimate)
 */
export async function runIntroMusicJob(
  payload,
  { store, storage, ai, job = {}, now = () => new Date(), compose = composeIntro, signal = null, log = null }
) {
  const parsed = parseIntroPayload(payload);
  if (parsed.error) throw new JobFailedError(parsed.error);
  const deps = { store, storage, ai, now, compose, log };
  const jobId = job?.id || null;
  const startedAt = now().toISOString();

  await changeIntro(store, (record) => {
    if (isMaking(record.run, now().getTime()) && record.run.jobId !== jobId) {
      throw new JobFailedError('Music is already being made. Wait for it to finish.');
    }
    return { ...record, run: { status: 'making', jobId, startedAt } };
  });

  let track = null;
  let kept = false;
  try {
    track = await makeTrack(deps, { ...parsed.value, signal });
    const { before, after } = await changeIntro(store, (record) => ({ ...record, run: null, draft: track }));
    kept = true;
    await removeUnusedTracks(deps, before, after);
    return { trackId: track.id, durationSeconds: track.durationSeconds, credits: track.credits };
  } catch (error) {
    if (!kept) await discard(deps, track);
    const sentence = storedFailure(error, 'The music could not be made.');
    await changeIntro(store, (record) => ({
      ...record,
      run: { status: 'failed', jobId, startedAt, error: sentence },
    })).catch(() => {
      // Refused once the job's time is up; model.js reads the run as failed after 10 minutes.
    });
    throw error;
  }
}
