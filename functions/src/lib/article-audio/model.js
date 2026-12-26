/**
 * model.js — what "Listen to this article" keeps on a content document, and
 * the rules about it (ADR 0056).
 *
 * TWO FIELDS. `articleAudio` is the admin's: the run in progress or how the
 * last one failed, the newest take, and the take readers hear (`live`).
 * `listenAudio` is the reader's: an address and a length, nothing else. It is
 * the only one a public read returns. Both are protected fields
 * (cms/content-update-validation.js): the job and the routes here write them,
 * and no save from a page or an agent key can.
 *
 * THE FILE STAYS PRIVATE. It sits in the private `content` container under
 * `article-audio/`, a reserved folder (blob-paths.js), and one public route
 * (public.js) hands it out after reading the article: live, and this take the
 * live one. So an article taken down has no reachable audio from that moment,
 * with nothing to clean up first, and a take not yet put live has no public
 * address at all. The folder is a hash of the article's id, so its files can
 * be found again when only the id is left (cleanup.js).
 */
import { createHash } from 'node:crypto';
import { isPublicDocument } from '../public-reads.js';
import { renderedOnFreePlan } from '../public-read-speech-plan.js';
import { FREE_PLAN_LICENCE_URL } from '../podcast/speech-licence.js';
import { isReadableKind, spokenText } from './spoken-text.js';

export const ARTICLE_AUDIO_JOB_TYPE = 'make-article-audio';
export const ARTICLE_VOICE_TASK = 'articleVoice';
export const ARTICLE_AUDIO_CONTAINER = 'content';
export const ARTICLE_AUDIO_PREFIX = 'article-audio/';

/** Too little to be worth a player, and too much for one job (about 45 minutes of speech). */
export const MIN_CHARACTERS = 200;
export const MAX_ARTICLE_CHARACTERS = 45_000;

/** The job's own limit is 15 minutes; one still "making" after 20 has died. */
const STALE_MS = 20 * 60 * 1000;

export const audioFolder = (contentId) =>
  `${ARTICLE_AUDIO_PREFIX}${createHash('sha256').update(String(contentId)).digest('hex').slice(0, 32)}/`;

const TAKE_ID = /^\d{14}[0-9a-f]{6}$/;
export const isTakeId = (value) => typeof value === 'string' && TAKE_ID.test(value);
export const audioFile = (contentId, takeId) => `${audioFolder(contentId)}${takeId}.mp3`;

/** The reader's address of one take. Site-relative, like every stored media address. */
export const listenUrl = (contentId, takeId) =>
  `/api/public/article-audio/${encodeURIComponent(contentId)}/${takeId}`;

const isTake = (take) => isTakeId(take?.id);
/** The stored record, with anything that is not one read as empty. */
export function audioRecord(doc) {
  const stored = doc?.articleAudio;
  const record = stored && typeof stored === 'object' ? stored : {};
  return {
    run: record.run && typeof record.run === 'object' ? record.run : null,
    take: isTake(record.take) ? record.take : null,
    live: isTake(record.live) ? record.live : null,
  };
}

/** True while a run may still be going. */
export function isMaking(run, nowMs) {
  const started = Date.parse(run?.startedAt || '');
  return run?.status === 'making' && Number.isFinite(started) && Math.abs(nowMs - started) <= STALE_MS;
}

/** The run as the page shows it: one that died without saying so reads as failed. */
export function presentRun(run, nowMs) {
  if (!run) return null;
  const making = isMaking(run, nowMs);
  return {
    status: making ? 'making' : 'failed',
    startedAt: run.startedAt ?? null,
    error: making ? null : run.error || 'The last run stopped before it finished. Make the audio again.',
  };
}

/** Why this article gets no audio whatever its credits, or null. */
export function articleRefusal(doc) {
  if (!doc) return 'That article was not found.';
  if (!isReadableKind(doc)) return 'Interviews and architecture pages are not read aloud.';
  if (!isPublicDocument(doc)) return 'Only an article that is live can have audio. Publish it first.';
  return null;
}

/** Why this text cannot be read, or null. */
export function textRefusal({ characters }) {
  if (characters < MIN_CHARACTERS) return 'This article has too little text to read aloud.';
  if (characters > MAX_ARTICLE_CHARACTERS) {
    return `This article is too long to read aloud: ${characters} characters, and the most is ${MAX_ARTICLE_CHARACTERS}.`;
  }
  return null;
}

/** Why a month's allowance does not cover this reading, or null. */
export function allowanceRefusal({ used, needed, monthlyCredits }) {
  if (used + needed <= monthlyCredits) return null;
  return (
    `This article needs ${needed} credits and articles have ${Math.max(0, monthlyCredits - used)} left of the ` +
    `${monthlyCredits} you allow them this month. Raise the monthly limit in Platform Settings, Audio, or wait for next month.`
  );
}

/** Why a take may not go live, or null: ElevenLabs' free plan gives no commercial licence. */
export function licenceRefusal(take) {
  if (!renderedOnFreePlan({ ...take, audioPath: take.id, speechProvider: 'elevenlabs' })) return null;
  return (
    'This audio was not made on a paid ElevenLabs plan, so it has no commercial licence ' +
    `(${FREE_PLAN_LICENCE_URL}) and cannot go on the public site. Make it again on a paid plan.`
  );
}

/** What readers get for a live take. */
export const publicAudio = (contentId, take) => ({
  url: listenUrl(contentId, take.id),
  durationSeconds: take.durationSeconds,
});

/** A take as the page shows it: no file path. */
export function presentTake(take, currentHash) {
  if (!take) return null;
  return {
    id: take.id,
    madeAt: take.madeAt ?? null,
    durationSeconds: take.durationSeconds ?? null,
    bytes: take.bytes ?? null,
    credits: take.credits ?? null,
    voiceId: take.voiceId ?? null,
    model: take.model ?? null,
    outOfDate: take.textHash !== currentHash,
    licenceProblem: licenceRefusal(take),
  };
}

export { spokenText };
