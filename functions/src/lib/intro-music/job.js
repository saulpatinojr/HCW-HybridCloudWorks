/**
 * job.js — the two paid jobs. `make-intro-music` makes one intro from the
 * owner's description and keeps it as the draft to listen to; the saved one is
 * not touched. `describe-intro-music` describes a file the owner uploaded. One
 * of either at a time, claimed on the record, so a second press cannot pay
 * twice.
 */
import { storedFailure } from '../http/error-response.js';
import { JobFailedError } from '../job-model.js';
import { USAGE_SOURCES, recordAiUsage } from '../ai/usage.js';
import { MUSIC_MODEL, composeIntro } from './compose.js';
import { describeMusic } from './describe.js';
import { INTRO_MUSIC_CONTAINER, introRecord, isMaking, isTrackId, isUpload, parseIntroPayload, readIntroDoc, trackFile } from './model.js';
import { changeIntro, newTrackId, removeUnusedTracks } from './record.js';

/** A minute short of the job's own limit: after that no write is let through, so a charge could not be recorded. */
const WORKING_LIMIT_MS = 4 * 60 * 1000;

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

/** Remove music that was stored but is not on the record: nothing would ever name it. */
async function discardUnkept({ store, storage }, { id }) {
  const { draft, saved } = introRecord(await readIntroDoc(store).catch(() => ({ draft: { id } })));
  if (draft?.id === id || saved?.id === id) return;
  await storage.deleteBlob(INTRO_MUSIC_CONTAINER, trackFile(id)).catch(() => {});
}

async function makeTrack(deps, { prompt, seconds, signal }) {
  const onSpent = (spent) => recordSpend(deps, spent);
  const made = await deps.compose({ prompt, seconds, signal, onSpent });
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

const isTaken = (record, { jobId, now }) => isMaking(record.run, now().getTime()) && record.run.jobId !== jobId;

/**
 * Do one paid piece of work under a claim on the record. `work` answers
 * `{ change, result }`: the change that puts what it made on the record.
 * When it fails, the record keeps the sentence and the job fails with it.
 */
async function underClaim({ store, storage, now, log, jobId }, { kind, sentence: fallback }, work) {
  const run = { kind, jobId, startedAt: now().toISOString() };
  await changeIntro(store, (record) => {
    if (isTaken(record, { jobId, now })) {
      throw new JobFailedError('Music is already being made or described. Wait for it to finish.');
    }
    return { ...record, run: { ...run, status: 'making' } };
  });
  try {
    const { change, result } = await work();
    const { before, after } = await changeIntro(store, (record) => ({ ...change(record), run: null }));
    await removeUnusedTracks({ storage, log }, before, after);
    return result;
  } catch (error) {
    const sentence = storedFailure(error, fallback);
    await changeIntro(store, (record) => ({ ...record, run: { ...run, status: 'failed', error: sentence } })).catch(() => {
      // Refused once the job's time is up; model.js reads the run as failed after 10 minutes.
    });
    throw error;
  }
}

const limited = (signal) => AbortSignal.any([signal, AbortSignal.timeout(WORKING_LIMIT_MS)].filter(Boolean));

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
  const deps = { store, storage, ai, now, compose, log, jobId: job?.id || null };
  let track = null;
  try {
    return await underClaim(deps, { kind: 'make', sentence: 'The music could not be made.' }, async () => {
      track = await makeTrack(deps, { ...parsed.value, signal: limited(signal) });
      return {
        change: (record) => ({ ...record, draft: track }),
        result: { trackId: track.id, durationSeconds: track.durationSeconds, credits: track.credits },
      };
    });
  } catch (error) {
    if (track) await discardUnkept(deps, track);
    throw error;
  }
}

const withDescription = (track, id, description) => (track?.id === id ? { ...track, description } : track);

/**
 * The `describe-intro-music` job: have the owner's own file described, so the
 * description can be edited and new music made from it. The file stays as it is.
 *
 * @param {object} payload `{ trackId }`
 * @param {object} deps store, storage (readBlobForDelivery, deleteBlob), ai (getCostEstimate)
 */
export async function runDescribeMusicJob(
  payload,
  { store, storage, ai, job = {}, now = () => new Date(), describe = describeMusic, signal = null, log = null }
) {
  const trackId = payload?.trackId;
  if (!isTrackId(trackId)) throw new JobFailedError('Choose the music to describe.');
  const deps = { store, storage, now, log, jobId: job?.id || null };
  return underClaim(deps, { kind: 'describe', sentence: 'The music could not be described.' }, async () => {
    const { draft, saved } = introRecord(await readIntroDoc(store));
    const track = [draft, saved].find((kept) => kept?.id === trackId && isUpload(kept));
    const file = track ? await storage.readBlobForDelivery(INTRO_MUSIC_CONTAINER, trackFile(trackId)) : null;
    if (!file) throw new JobFailedError('That music is not here any more. Upload it again.');
    const { description, credits } = await describe({
      audio: file.body,
      durationSeconds: track.durationSeconds,
      signal: limited(signal),
      onSpent: (spent) => recordSpend({ store, ai }, spent),
    });
    return {
      change: (record) => ({
        ...record,
        draft: withDescription(record.draft, trackId, description),
        saved: withDescription(record.saved, trackId, description),
      }),
      result: { trackId, credits },
    };
  });
}
