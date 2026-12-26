/**
 * takes.js — a chapter's audio versions (ADR 0033 §4): which take plays,
 * what a regeneration does to the earlier ones, and that a take made on the
 * ElevenLabs free plan never becomes the one on the site (ADR 0055).
 * publish.js, whose header explains versions, passes these on.
 */
import { learningFreePlanRefusal, renderedOnFreePlan } from '../podcast/speech-licence.js';
import { STATUS } from './episode-status.js';

/** A stamped path, or null: `azure/az-104/area-1-20261003140509.mp3`. */
export const STAMPED_PATH_PATTERN = /-(\d{14})\.mp3$/;

/**
 * The ElevenLabs plan a take was made on, as stored: `speechTier` and
 * `speechFreePlan`, null for a take with no plan (Gemini's, or an older one).
 * speech-licence.js reads the two.
 */
export function speechPlanOf(audio) {
  return {
    speechTier: typeof audio?.speechTier === 'string' ? audio.speechTier : null,
    speechFreePlan: typeof audio?.speechFreePlan === 'boolean' ? audio.speechFreePlan : null,
  };
}

/**
 * One audio version from what `renderAudio` returned. `id` is the stamp
 * when the path carries one — stable, sortable, and unique within a chapter
 * — and `legacy` for the implicit version a pre-ADR-0033 document is read
 * as.
 */
export function toVersion(audio, { now, actorId = null, costUsd = null } = {}) {
  if (!audio?.url) return null;
  const stamp = STAMPED_PATH_PATTERN.exec(String(audio.path || ''))?.[1];
  return {
    id: stamp || 'legacy',
    audioUrl: audio.url,
    audioPath: audio.path || null,
    audioBytes: audio.bytes || null,
    durationSeconds: audio.durationSeconds ?? null,
    speechProvider: audio.speechProvider || null,
    speechModel: audio.speechModel || null,
    ...speechPlanOf(audio),
    voice: audio.voice || null,
    // 'added' or 'failed' when the intro music was switched on.
    ...(audio.introMusic ? { introMusic: audio.introMusic } : {}),
    generatedAt: now || null,
    generatedBy: actorId,
    costUsd: typeof costUsd === 'number' ? costUsd : null,
    active: true,
  };
}

/**
 * A chapter's versions, oldest first. A document with none but with audio
 * is one implicit, active version built from its top-level fields; one with
 * neither has no versions.
 */
export function versionsOf(doc) {
  if (Array.isArray(doc?.versions) && doc.versions.length > 0) return doc.versions;
  if (!doc?.audioUrl) return [];
  return [
    {
      id: 'legacy',
      audioUrl: doc.audioUrl,
      audioPath: doc.audioPath || null,
      audioBytes: doc.audioBytes || null,
      durationSeconds: doc.durationSeconds ?? null,
      speechProvider: doc.speechProvider || null,
      speechModel: doc.speechModel || null,
      ...speechPlanOf(doc),
      voice: null,
      generatedAt: doc.generatedAt || null,
      generatedBy: null,
      costUsd: null,
      active: true,
    },
  ];
}

/** Whether a chapter is on the site, or would be again when it is restored. */
const goesLive = (doc) =>
  doc?.status === STATUS.published ||
  (doc?.status === STATUS.archived && doc.statusBeforeArchive === STATUS.published);

/**
 * The take the players use: the one marked active, else the newest one that
 * may be published, else, on a draft, the newest. A chapter on the site never
 * falls back to a take that may not be published: it has no audio instead.
 */
export function activeVersionOf(doc) {
  const versions = versionsOf(doc);
  const fallback = goesLive(doc) ? null : versions[versions.length - 1];
  return (
    versions.find((v) => v.active) ||
    versions.findLast((v) => !renderedOnFreePlan(v)) ||
    fallback ||
    null
  );
}

/** The top-level fields that mirror the active version, from that version. */
export function mirrorActiveVersion(doc) {
  const active = activeVersionOf(doc);
  return {
    ...doc,
    audioUrl: active?.audioUrl || null,
    audioPath: active?.audioPath || null,
    audioBytes: active?.audioBytes || null,
    durationSeconds: active?.durationSeconds ?? null,
    speechProvider: active?.speechProvider || null,
    speechModel: active?.speechModel || null,
    introMusic: active?.introMusic ?? null,
    ...speechPlanOf(active),
  };
}

/**
 * The document after a regeneration landed (ADR 0033 §4): the fresh script
 * and metadata, the previous takes kept and deactivated, the new take
 * active, and the APPROVAL KEPT — a published chapter stays published in
 * its new voice, which is what "regenerate" means to a listener. Where the
 * regeneration produced no audio (speech not configured), the previous
 * active take stays active and `audioError` says why there is no new one.
 * A new take made on the ElevenLabs free plan may not go on the site (ADR
 * 0055, speech-licence.js), so on a chapter that is on the site, or goes back
 * to it when restored, it is kept as a version that is not active: the take that was live stays live, and
 * `audioError` says why.
 * Edits an operator made by hand (a renamed title, a changed order) survive
 * because they are marked when written (`titleEditedAt`, `orderEditedAt`).
 *
 * @param {object|null} existing the stored document, or null for a first take
 * @param {object} fresh the document `toEpisodeDoc` built for this run
 * @param {{ now: string, actorId?: string|null, costUsd?: number|null }} meta
 */
export function mergeRegeneration(existing, fresh, { now, actorId = null, costUsd = null } = {}) {
  const stored = versionsOf(existing);
  const incoming = toVersion(
    fresh.audioUrl
      ? {
          url: fresh.audioUrl,
          path: fresh.audioPath,
          bytes: fresh.audioBytes,
          durationSeconds: fresh.durationSeconds,
          speechProvider: fresh.speechProvider,
          speechModel: fresh.speechModel,
          ...speechPlanOf(fresh),
          voice: fresh.voice || null,
          introMusic: fresh.introMusic,
        }
      : null,
    { now, actorId, costUsd }
  );
  const keepStatus = existing?.status === STATUS.published || existing?.status === STATUS.archived;
  const refusal = goesLive(existing) && incoming ? learningFreePlanRefusal(incoming) : null;
  const versions = withNewTake(stored, incoming, { live: !refusal, keep: activeVersionOf(existing)?.id });
  const merged = {
    ...fresh,
    versions,
    status: keepStatus ? existing.status : STATUS.draft,
    approvedAt: keepStatus ? (existing.approvedAt ?? null) : null,
    approvedBy: keepStatus ? (existing.approvedBy ?? null) : null,
    ...(existing?.statusBeforeArchive ? { statusBeforeArchive: existing.statusBeforeArchive } : {}),
    ...(existing?.archivedAt ? { archivedAt: existing.archivedAt } : {}),
    ...(existing?.titleEditedAt
      ? { title: existing.title, titleEditedAt: existing.titleEditedAt }
      : {}),
    ...(existing?.orderEditedAt
      ? { order: existing.order, orderEditedAt: existing.orderEditedAt }
      : {}),
    ...(existing?.sourceContentId ? { sourceContentId: existing.sourceContentId } : {}),
    firstGeneratedAt: existing?.firstGeneratedAt || existing?.generatedAt || now,
    regeneratedAt: existing ? now : null,
    lastError: null,
    updatedAt: now,
    updatedBy: actorId,
  };
  const mirrored = mirrorActiveVersion(merged);
  // An old take kept active because the new run had no audio still carries
  // the run's explanation. One kept because the new take may not be published
  // also keeps the text its audio reads.
  return {
    ...mirrored,
    ...(refusal ? textOf(existing) : {}),
    audioError: refusal || fresh.audioError || null,
  };
}

/**
 * The takes after a run: the new one last and, unless it may not go live,
 * active; with no new take, the stored ones as they are.
 */
function withNewTake(stored, incoming, { live, keep }) {
  if (!incoming) return stored;
  if (!live) return [...stored.map((v) => ({ ...v, active: v.id === keep })), { ...incoming, active: false }];
  return [...stored.map((v) => ({ ...v, active: false })), incoming];
}

/** What a listener reads beside the audio, from the chapter as it was. */
const SPOKEN_TEXT_FIELDS = Object.freeze(['title', 'summary', 'keyTakeaways', 'transcript', 'speakers']);
const textOf = (doc) =>
  Object.fromEntries(SPOKEN_TEXT_FIELDS.filter((f) => doc?.[f] !== undefined).map((f) => [f, doc[f]]));
