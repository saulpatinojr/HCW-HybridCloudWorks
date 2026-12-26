/**
 * model.js — the intro music (ADR 0056): one short instrumental the owner
 * describes, listens to and saves, put in front of new podcast episodes,
 * Learning episodes, or both.
 *
 * One record, `admin_config/intro_music`:
 *   run     the attempt in progress, or how the last one failed
 *   draft   the newest attempt or the owner's own file, not used anywhere until it is saved
 *   saved   the one in use
 *   useFor  { podcast, learning }: two switches, both off to begin with
 *
 * The sound sits in the private `content` container under `intro-music/`, a
 * reserved folder (blob-paths.js). Listeners only ever hear it inside an
 * episode, so it has no public address.
 */
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';

export const INTRO_MUSIC_JOB_TYPE = 'make-intro-music';
export const DESCRIBE_MUSIC_JOB_TYPE = 'describe-intro-music';
export const INTRO_MUSIC_CONFIG_ID = 'intro_music';
export const INTRO_MUSIC_CONTAINER = 'content';
export const INTRO_MUSIC_PREFIX = 'intro-music/';

export const MIN_SECONDS = 3;
export const MAX_SECONDS = 10;
export const MIN_PROMPT_CHARACTERS = 10;
export const MAX_PROMPT_CHARACTERS = 500;
/** What ElevenLabs charges a minute of music is about 900 credits, rounded up to 15 a second (read 2026-12-26). */
export const CREDITS_PER_SECOND = 15;
export const creditsFor = (seconds) => Math.ceil(seconds * CREDITS_PER_SECOND);

/** An upload is the chosen part as the browser cut it: one channel of 16-bit samples at this rate. */
export const UPLOAD_SAMPLE_RATE = 44_100;
const uploadBytes = (seconds) => seconds * UPLOAD_SAMPLE_RATE * 2;
export const MAX_UPLOAD_BYTES = uploadBytes(MAX_SECONDS);
/** The whole seconds these bytes hold, or null when they are not such a part. */
export function uploadSeconds(byteLength) {
  const seconds = byteLength / uploadBytes(1);
  return Number.isInteger(seconds) && seconds >= MIN_SECONDS && seconds <= MAX_SECONDS ? seconds : null;
}
export const isUpload = (track) => track?.source === 'upload';

/** Where an intro can go in front: the speech products of listen-and-learn/speech/index.js, by their switch. */
export const INTRO_USES = Object.freeze({ podcast: 'podcast', listenAndLearn: 'learning' });

/** The job's own limit is 5 minutes; one still "making" after 10 has died. */
const STALE_MS = 10 * 60 * 1000;

const TRACK_ID = /^\d{14}[0-9a-f]{6}$/;
export const isTrackId = (value) => typeof value === 'string' && TRACK_ID.test(value);
export const trackFile = (id) => `${INTRO_MUSIC_PREFIX}${id}.mp3`;

const trackOf = (value) => (isTrackId(value?.id) ? value : null);

/** The stored record, with anything that is not one read as empty. */
export function introRecord(doc) {
  return {
    run: doc?.run && typeof doc.run === 'object' ? doc.run : null,
    draft: trackOf(doc?.draft),
    saved: trackOf(doc?.saved),
    useFor: { podcast: doc?.useFor?.podcast === true, learning: doc?.useFor?.learning === true },
  };
}

export const readIntroDoc = (store) => store.readDoc('admin_config', INTRO_MUSIC_CONFIG_ID, ADMIN_CONFIG_PARTITION);

export function isMaking(run, nowMs) {
  const started = Date.parse(run?.startedAt || '');
  return run?.status === 'making' && Number.isFinite(started) && Math.abs(nowMs - started) <= STALE_MS;
}

/** The job's payload rule: `{ prompt, seconds }`. */
export function parseIntroPayload(payload) {
  const prompt = typeof payload?.prompt === 'string' ? payload.prompt.replace(/\s+/g, ' ').trim() : '';
  const seconds = payload?.seconds;
  if (prompt.length < MIN_PROMPT_CHARACTERS || prompt.length > MAX_PROMPT_CHARACTERS) {
    return { error: `Describe the music in ${MIN_PROMPT_CHARACTERS} to ${MAX_PROMPT_CHARACTERS} characters.` };
  }
  if (!Number.isInteger(seconds) || seconds < MIN_SECONDS || seconds > MAX_SECONDS) {
    return { error: `The length must be a whole number from ${MIN_SECONDS} to ${MAX_SECONDS} seconds.` };
  }
  return { value: { prompt, seconds } };
}

const presentTrack = (track) =>
  track && {
    id: track.id,
    prompt: track.prompt ?? '',
    source: isUpload(track) ? 'upload' : 'made',
    description: track.description ?? null,
    durationSeconds: track.durationSeconds ?? null,
    credits: track.credits ?? null,
    creditsEstimated: track.creditsEstimated === true,
    madeAt: track.madeAt ?? null,
  };

/** The record as the page shows it. */
export function presentIntro(doc, nowMs) {
  const { run, draft, saved, useFor } = introRecord(doc);
  const making = isMaking(run, nowMs);
  return {
    run: run && {
      status: making ? 'making' : 'failed',
      kind: run.kind === 'describe' ? 'describe' : 'make',
      trackId: run.trackId ?? null,
      error: making ? null : run.error || 'The last attempt stopped before it finished. Try again.',
    },
    draft: presentTrack(draft),
    saved: presentTrack(saved),
    useFor,
    // Lets the page offer an upload only where the server takes one.
    canUpload: true,
    limits: {
      minSeconds: MIN_SECONDS,
      maxSeconds: MAX_SECONDS,
      minPrompt: MIN_PROMPT_CHARACTERS,
      maxPrompt: MAX_PROMPT_CHARACTERS,
      creditsPerSecond: CREDITS_PER_SECOND,
    },
  };
}
