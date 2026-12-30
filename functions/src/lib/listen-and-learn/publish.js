/**
 * Persist generated Listen & Learn episodes.
 *
 * Episodes land as **drafts**. They are AI-written exam guidance published
 * under the owner's name on pages people study from, so nothing reaches the site
 * until it is approved in the admin portal. `status` is the only gate, and the
 * public read filters on it (public-reads.js `getListenAndLearn`).
 *
 * Layout
 *   Cosmos   listen_and_learn/{provider}_{examCode}              — the set (a book or course, ADR 0033 §4)
 *            listen_and_learn_episodes/{areaSlug} @ /setId       — one per area (a chapter)
 *            listen_and_learn_episodes/source_{slug} @ /setId    — one per source episode
 *            listen_and_learn_episodes/manual_{slug} @ /setId    — one per hand-made chapter
 *   Blob     listenandlearn/{provider}/{examCode}/{areaSlug}-{yyyymmddHHMMSS}.mp3
 *
 * AUDIO VERSIONS (ADR 0033 §4). Until 2026-10-03 regenerating an area wrote
 * the new MP3 to the SAME blob path, under a one-year immutable cache
 * header, so a listener who had heard the old take kept hearing it; and the
 * document was replaced wholesale, so a published episode went back to
 * draft, or — when the regeneration failed — off the site. Now every upload
 * carries a version stamp in its path, so regeneration never overwrites, and
 * a chapter carries `versions[]`, one entry per take, exactly one `active`.
 * The top-level `audioUrl` / `audioPath` / `audioBytes` / `durationSeconds` /
 * `speechProvider` / `speechModel` MIRROR the active version, so the public
 * readers and players need no change. A chapter written before versions
 * existed is read as one implicit version (`versionsOf`); its first
 * regeneration writes `versions[]` for real.
 *
 * Two containers rather than an `episodes[]` array on the set: episodes are
 * approved, regenerated and listened to individually, and concurrent array
 * updates on a single document lose writes. `listen_and_learn_episodes` is
 * partitioned on `/setId` precisely because an area slug is unique only within
 * its set — flattening these under `/id` would let AZ-104 and AZ-305 overwrite
 * each other's "manage-governance" episode (see cosmos-client PARTITION_KEY_PATHS).
 *
 * TWO KINDS OF EPISODE (#433). A guide-grounded episode is one scored area of
 * the official study guide; a source-grounded one is built from web pages and
 * YouTube videos the owner chose. Both live in the same container under the
 * same set, because both are Listen & Learn episodes of one certification,
 * and both are reviewed and approved the same way. What tells them apart is
 * `kind`, a STORED field — never inferred from whether `sources` happens to be
 * empty — read through `episodeKindOf`, which is the one place the rule "a
 * document with no `kind` is a guide episode" lives: every episode written
 * before #433 is a guide episode and carries no `kind`. The source list is
 * stored beside the transcript for the same reason the transcript is: a
 * reviewer who cannot see what the model was given is reviewing half of it.
 *
 * Ported from Site-Main `functions/listen-and-learn/publish.js` (088f458).
 * Firestore's `set({merge:true})` has no Cosmos equivalent — an upsert is a
 * whole-document replace — so the two merging writers read first and merge
 * explicitly. That is a round trip, and it is the reason the failure path
 * cannot quietly delete a good episode's transcript.
 */
import { mediaUrlFor } from '../blob-paths.js';
import { AuthoredError } from '../http/error-response.js';
import { learningFreePlanRefusal } from '../podcast/speech-licence.js';
import { STATUS } from './episode-status.js';
import {
  EPISODE_CONTAINER,
  assertNotDeletedSince,
  isSoftDeleted,
  liveDoc,
  writeEpisode,
  writeFromStored,
} from './episode-write.js';
import {
  activeVersionOf,
  mergeRegeneration,
  mirrorActiveVersion,
  speechPlanOf,
  toVersion,
  versionsOf,
} from './takes.js';

/** A title that yields no id; the sentence is written below (authored, #945). */
export class EpisodeIdError extends AuthoredError {}

export { STATUS, activeVersionOf, mergeRegeneration, mirrorActiveVersion, speechPlanOf, toVersion, versionsOf };
export { STAMPED_PATH_PATTERN } from './takes.js';

export const SET_CONTAINER = 'listen_and_learn';
export { EPISODE_CONTAINER };

/** Blob container for episode audio. Declared in infra/main.tf. */
export const AUDIO_CONTAINER = 'listenandlearn';

/** What an episode was grounded on. See the header. */
export const EPISODE_KIND = Object.freeze({
  guide: 'guide',
  source: 'source',
  // A chapter made by hand from pasted text or an existing content item
  // (ADR 0033 §4), spoken by one narrator from `sourceText`.
  manual: 'manual',
  // An audio class made from one private recording (recording-class.js). The
  // document never says which recording: chapters are public once approved.
  recording: 'recording',
});

/**
 * The one rule for reading `kind`: a document with none is a guide episode,
 * because every episode written before #433 was one and none of them carries
 * the field. Anything that is not a known kind is also read as guide rather
 * than passed through — a reader that branches on the value must not meet
 * one it does not know.
 */
export function episodeKindOf(doc) {
  const kind = doc?.kind;
  return Object.values(EPISODE_KIND).includes(kind) ? kind : EPISODE_KIND.guide;
}

/** The document id of a hand-made chapter: `manual_<slug of its title>`. */
export const MANUAL_CHAPTER_ID_PREFIX = 'manual_';

/**
 * The id of a manual chapter, from its title.
 *
 * @param {string} title - the chapter title
 * @returns {string}
 * @throws {EpisodeIdError}
 */
export function manualChapterId(title) {
  const slug = slugifyTitle(title);
  if (!slug) throw new EpisodeIdError('A chapter needs a title with at least one letter or digit');
  return `${MANUAL_CHAPTER_ID_PREFIX}${slug}`;
}

/**
 * `2026-10-03T14:05:09.123Z` → `20261003140509`: the version stamp a blob
 * path carries, UTC, second resolution. Two takes of one chapter within one
 * second would share a path; the job runs for minutes, so they cannot.
 */
export function versionStamp(now) {
  const date = now instanceof Date ? now : new Date(now || Date.now());
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  return safe.toISOString().replace(/[-:T]/g, '').slice(0, 14);
}

/** The spellings the pipeline keeps an article's body under, first match wins. */
const SPEAKABLE_FIELDS = Object.freeze(['postContent', 'blogDraft', 'content', 'Content']);

/**
 * The top-level fields a hand-made chapter's text lives in, from a content
 * item's body: the pipeline keeps the article under several spellings
 * (lib/cms/content-quality.js reads the same four), HTML tags are dropped
 * and whitespace collapsed because the text is spoken, not shown.
 */
export function speakableTextOf(item) {
  const field = SPEAKABLE_FIELDS.find((key) => item?.[key]);
  let text = String(field ? item[field] : '');
  let prev;
  // Innermost tags first, repeated until stable: a single pass over
  // `<scr<script>ipt>` leaves `ipt>` behind, and a tag that survives is read
  // aloud as angle brackets.
  do {
    prev = text;
    text = text.replace(/<[^<>]*>/g, ' ');
  } while (text !== prev);
  // `&amp;` is decoded LAST. Decoding it first turns the literal text
  // `&amp;lt;` into `&lt;`, which the next replace then reads as `<` — the
  // double-unescape CodeQL js/double-escaping names (PR #841).
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/ +([.,;:!?])/g, '$1')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

/**
 * The document id of a source-grounded episode: `source_<slug of its title>`.
 *
 * Within the set's partition, so regenerating the same title replaces the
 * same document — idempotent, like a guide area. The underscore is the point:
 * `studyguide.slugify` maps every non-alphanumeric run to a single hyphen, so
 * no guide area can ever produce an id containing `_`, and a guide area named
 * "Source control" (slug `source-control`) cannot collide with a source
 * episode titled "Control" — which `source-control` would have. The id is
 * also the blob path segment, and `_` is within `blob-paths` PATH_PATTERN.
 */
export const SOURCE_EPISODE_ID_PREFIX = 'source_';

/** `Manage Azure identities` → `manage-azure-identities`; same rule as studyguide.js. */
export function slugifyTitle(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * The id of a source-grounded episode, from its title.
 *
 * @param {string} title - the episode title
 * @returns {string}
 * @throws {EpisodeIdError}
 */
export function sourceEpisodeId(title) {
  const slug = slugifyTitle(title);
  if (!slug)
    throw new EpisodeIdError('A source-grounded episode needs a title with at least one letter or digit');
  return `${SOURCE_EPISODE_ID_PREFIX}${slug}`;
}

/**
 * Where source episodes sort: after every guide area. `order` is study-guide
 * position for guide episodes and the largest real guide has eight areas, so
 * anything past that keeps the guide's order intact and puts the owner's own
 * episodes at the end of the set. Several source episodes tie, and the sort in
 * handlers.js is stable, so they keep query order among themselves.
 */
export const SOURCE_EPISODE_ORDER = 1000;

/** `azure` + `AZ-104` → `azure_az-104`. Stable, readable, collision-free. */
export function setId(provider, examCode) {
  return `${String(provider).toLowerCase()}_${String(examCode).toLowerCase()}`;
}

/**
 * Blob path for one episode's audio. Validated by blob-paths `isValidBlobPath`.
 * With a `stamp` (every new upload, ADR 0033 §4) the path is per version, so
 * regeneration never overwrites; without one it is the pre-2026-10-03 path,
 * which public-media.js serves with a short cache instead of an immutable one.
 */
export function audioPath(provider, examCode, areaSlug, stamp = null) {
  const suffix = stamp ? `-${stamp}` : '';
  return `${String(provider).toLowerCase()}/${String(examCode).toLowerCase()}/${areaSlug}${suffix}.mp3`;
}

/**
 * Upload episode audio and return the URL to persist.
 *
 * The URL is site-relative and points at the media delivery route, not at the
 * storage account. The account denies anonymous reads outright
 * (`allow_nested_items_to_be_public = false` plus a network deny rule), so a
 * direct blob URL would be dead on arrival — and a stored absolute URL breaks
 * on any topology change. Both reasons are set out in public-media.js.
 */
export async function uploadEpisodeAudio({
  storage,
  provider,
  examCode,
  areaSlug,
  audio,
  contentType,
  stamp = null,
}) {
  const path = audioPath(provider, examCode, areaSlug, stamp);

  await storage.uploadBlob(AUDIO_CONTAINER, path, audio, contentType, {
    metadata: {
      provider: String(provider).toLowerCase(),
      examCode: String(examCode).toUpperCase(),
      areaSlug,
    },
  });

  return { path, url: mediaUrlFor(AUDIO_CONTAINER, path), bytes: audio.length };
}

/**
 * The stored episode shape. Everything the admin review and the player read.
 *
 * `kind` is written on every new document, guide episodes included, from
 * #433 on; `sources` is the list `validateGroundingSources` resolved — deduped,
 * classified — and is empty for a guide episode, which is not what makes it
 * one (see the header).
 */
export function toEpisodeDoc({
  area,
  script,
  audio,
  videos,
  examCode,
  provider,
  order,
  now,
  kind = EPISODE_KIND.guide,
  sources = [],
  sourceText = null,
  sourceContentId = null,
}) {
  return {
    id: area.slug,
    setId: setId(provider, examCode),
    provider,
    examCode,
    areaSlug: area.slug,
    areaName: area.name,
    kind: episodeKindOf({ kind }),
    sources: Array.isArray(sources) ? sources : [],
    // What was spoken, kept so a chapter can be regenerated in another voice
    // without the script being written again (ADR 0033 §4). For a dialogue
    // episode the transcript below is that text; `sourceText` is for the
    // hand-made chapter whose text came from an operator or a content item.
    sourceText: typeof sourceText === 'string' && sourceText ? sourceText : null,
    sourceContentId: sourceContentId || null,
    versions: [],
    // Position in the official study guide. Episodes are listened to in the
    // order the exam presents them, which is rarely the order a query returns
    // and never the order exam weighting would give.
    order: Number.isInteger(order) ? order : 0,
    weightLabel: area.weightLabel || '',
    weightLow: area.weightLow ?? null,
    title: script.title,
    summary: script.summary,
    keyTakeaways: script.keyTakeaways,
    // The transcript is kept deliberately: it is the accessible equivalent of
    // the audio, and it is what makes an episode reviewable before approval.
    transcript: script.dialogue,
    speakers: script.speakers,
    audioUrl: audio?.url || null,
    audioPath: audio?.path || null,
    audioBytes: audio?.bytes || null,
    // Provenance for the audio, alongside the approver's for the decision.
    speechProvider: audio?.speechProvider || null,
    speechModel: audio?.speechModel || null,
    ...speechPlanOf(audio),
    ...(audio?.introMusic ? { introMusic: audio.introMusic } : {}),
    durationSeconds: audio?.durationSeconds ?? null,
    // Set when the script generated but synthesis did not — no key yet, or a
    // rejected one. The admin page shows it so "no player" is explained
    // rather than mysterious.
    audioError: audio?.error || null,
    videos: videos || [],
    status: STATUS.draft,
    generatedAt: now,
    approvedAt: null,
    approvedBy: null,
  };
}

/**
 * Write one episode, merging onto any previous generation for the same area
 * (`mergeRegeneration`). Regeneration is idempotent because the document id
 * is the area slug within the set's partition.
 *
 * A merge, not a replace, from ADR 0033 §4 on: a re-run of a whole set must
 * not clear its approvals, and a regenerated chapter keeps its earlier takes
 * as versions. Until then this was a whole-document replace so that a new
 * take could not inherit an approval — which also meant every re-run took a
 * set off the site until each episode was approved again.
 *
 * A chapter marked deleted is not merged onto: a new one in its place is a
 * draft with no approval and no earlier takes (episode-write.js). One deleted
 * since `now`, the moment the run began, or whose book was, is not written:
 * DeletedDuringRunError says so.
 *
 * `mayReplace(stored)` may throw to stop the write. It is asked about the
 * chapter as it is at the moment of writing, so an approval that arrives
 * while the run works is seen.
 *
 * @returns {Promise<object>} the chapter as written; its `status` is the real one
 */
export async function saveEpisode(
  store,
  {
    provider,
    examCode,
    area,
    script,
    audio,
    videos,
    order,
    now,
    kind,
    sources,
    sourceText,
    sourceContentId,
    actorId = null,
    costUsd = null,
    mayReplace = null,
  }
) {
  const fresh = toEpisodeDoc({
    area,
    script,
    audio,
    videos,
    examCode,
    provider,
    order,
    now,
    kind,
    sources,
    sourceText,
    sourceContentId,
  });
  await assertBookNotDeleted(store, { provider, examCode, now });
  return writeEpisode(store, fresh, (stored) => {
    assertNotDeletedSince(stored, now, 'episode');
    const existing = liveDoc(stored);
    mayReplace?.(existing);
    return mergeRegeneration(existing, fresh, { now, actorId, costUsd });
  });
}

const readSet = (store, id) => store.readDoc(SET_CONTAINER, id, id);

/** Stop a run whose book was deleted after it began (`now`). */
export async function assertBookNotDeleted(store, { provider, examCode, now }) {
  assertNotDeletedSince(await readSet(store, setId(provider, examCode)), now, 'book');
}

/**
 * Record that an area failed, so the admin page shows a gap instead of silence.
 *
 * Merges onto whatever is stored. A previous good generation keeps its
 * transcript and audio — and, from ADR 0033 §4 on, its STATUS: a published
 * chapter whose regeneration failed stays published, in its previous take,
 * with `lastError` saying what happened so the card can offer Retry and
 * Keep current. Only a chapter that was never good, or was a draft, is
 * marked failed; replacing a working episode because its *re*generation
 * failed is the bug this used to have.
 *
 * `kind` is written explicitly: a failure marker for a source episode that
 * had never succeeded would otherwise be a document with no `kind`, which
 * `episodeKindOf` reads as guide. The caller's kind wins, then the stored
 * one, then the default.
 *
 * `error` is the sentence to store, never an error's own message: every
 * caller writes it with storedFailure, so the admin page reads the code's
 * words or a fixed sentence with a code and a reference (#945). A caller
 * that passed `err.message` here is itself a site the repository guard
 * (no-raw-error-leaks.test.js) refuses.
 *
 * A chapter marked deleted, or in a book marked deleted, is left alone: a
 * failed run must not bring it back.
 *
 * @param {object} store - `{ readDoc, createDoc, replaceDocIfMatch }`
 * @param {{ provider: string, examCode: string, area: { slug: string, name?: string, weightLabel?: string },
 *   error: string, order?: number, now: string, kind?: string }} failure
 * @returns {Promise<void>}
 */
export async function saveEpisodeFailure(
  store,
  { provider, examCode, area, error: sentence, order, now, kind }
) {
  const key = { id: area.slug, setId: setId(provider, examCode) };
  if (isSoftDeleted(await readSet(store, key.setId))) return;
  const failure = { provider, examCode, area, sentence: String(sentence).slice(0, 500), order, now, kind };
  await writeEpisode(store, key, (stored) =>
    stored && !liveDoc(stored) ? null : failedDoc(stored || {}, key, failure)
  );
}

/** The chapter with the failure on it, from the stored one. */
function failedDoc(existing, { id, setId: bookId }, { provider, examCode, area, sentence, order, now, kind }) {
  const keepLive = existing.status === STATUS.published || existing.status === STATUS.archived;
  return {
    ...existing,
    id,
    setId: bookId,
    provider,
    examCode,
    areaSlug: area.slug,
    areaName: area.name || existing.areaName || area.slug,
    kind: episodeKindOf(kind ? { kind } : existing),
    weightLabel: area.weightLabel || existing.weightLabel || '',
    order: Number.isInteger(order) ? order : (existing.order ?? 0),
    status: keepLive ? existing.status : STATUS.failed,
    error: keepLive ? (existing.error ?? null) : sentence,
    lastError: { message: sentence, at: now, attempt: 'regeneration' },
    generatedAt: keepLive ? existing.generatedAt || now : now,
    updatedAt: now,
  };
}

/**
 * Upsert the parent document that describes the certification this set
 * belongs to. A merge: the Audio Library fields an operator set (kind,
 * title, author, description, cover, tags, voice — ADR 0033 §4) survive a
 * re-run, and a set with no `kind` is a course, because every set written
 * before the library existed was one. `areaSlugs` is what the admin read
 * compares a guide chapter against to say "not in the current guide".
 *
 * A set marked deleted counts as absent, here and in `ensureSet`: a chapter
 * made in one would belong to a book nobody can open. One deleted since
 * `now`, the moment the run began, is not made again: the run stops.
 */
export async function saveSet(store, { provider, examCode, guide, cert, now, actorId }) {
  const id = setId(provider, examCode);
  return writeFromStored(store, setKey(id), (stored) => {
    assertNotDeletedSince(stored, now, 'book');
    return guideSetDoc(liveDoc(stored) || {}, { id, provider, examCode, guide, cert, now, actorId });
  });
}

const setKey = (id) => ({ container: SET_CONTAINER, id, partitionKey: id });

/** The set as a guide run leaves it, from the stored one. */
function guideSetDoc(existing, { id, provider, examCode, guide, cert, now, actorId }) {
  return {
    ...existing,
    id,
    provider,
    examCode,
    kind: existing.kind === 'book' ? 'book' : 'course',
    certSlug: cert?.slug || existing.certSlug || String(examCode).toLowerCase(),
    certTitle: cert?.title || existing.certTitle || guide.title,
    title: existing.title || cert?.title || guide.title,
    studyGuideUrl: guide.sourceUrl,
    studyGuideTitle: guide.title,
    areaCount: guide.areas.length,
    areaSlugs: guide.areas.map((area) => area.slug),
    generatedAt: now,
    generatedBy: actorId || null,
    createdAt: existing.createdAt || existing.generatedAt || now,
    updatedAt: now,
    updatedBy: actorId || null,
  };
}

/**
 * The set a source-grounded episode belongs to, created only if it is missing.
 *
 * A source episode is one episode of a certification, not a guide run, so it
 * must not do what `saveSet` does — stamp `generatedAt` and `studyGuideUrl`
 * as if the guide had been parsed again. If the set exists it is left exactly
 * as it is. If it does not (the owner grounded an episode before ever running
 * the guide), a minimal set is written so the admin list and `getSet` can
 * find the episode: `areaCount` 0 and no study-guide fields, which the guide
 * run fills in when it happens.
 */
export async function ensureSet(store, { provider, examCode, cert, now, actorId }) {
  const id = setId(provider, examCode);
  let existing = null;
  const made = await writeFromStored(store, setKey(id), (stored) => {
    assertNotDeletedSince(stored, now, 'book');
    existing = liveDoc(stored);
    return existing ? null : bareSetDoc({ id, provider, examCode, cert, now, actorId });
  });
  return made || existing;
}

/** A set with no guide yet. */
function bareSetDoc({ id, provider, examCode, cert, now, actorId }) {
  return {
    id,
    provider,
    examCode,
    kind: 'course',
    certSlug: cert?.slug || String(examCode).toLowerCase(),
    certTitle: cert?.title || String(examCode),
    title: cert?.title || String(examCode),
    studyGuideUrl: null,
    studyGuideTitle: null,
    areaCount: 0,
    generatedAt: now,
    generatedBy: actorId || null,
    createdAt: now,
    updatedAt: now,
    updatedBy: actorId || null,
  };
}

/**
 * Why a chapter may not go on the site, or null: its live take was made on
 * the ElevenLabs free plan. A chapter with no audio at all may.
 */
export function publishRefusal(doc) {
  return learningFreePlanRefusal(activeVersionOf(doc));
}

/**
 * Approve or unapprove a single episode.
 *
 * Publishing stamps who approved it and when — for AI-generated study content
 * the provenance is the point, not decoration. `ifMatch` is the version the
 * caller judged; a chapter changed since then answers 412.
 */
export async function setEpisodeStatus(
  store,
  { provider, examCode, areaSlug, status, actorId, now, ifMatch = null }
) {
  if (!Object.values(STATUS).includes(status)) {
    throw new Error(`Unknown episode status "${status}"`);
  }
  const id = setId(provider, examCode);

  return store.patchDoc(
    EPISODE_CONTAINER,
    areaSlug,
    {
      status,
      approvedAt: status === STATUS.published ? now : null,
      approvedBy: status === STATUS.published ? actorId || null : null,
    },
    { partitionKey: id, ...(ifMatch ? { ifMatch } : {}) }
  );
}
