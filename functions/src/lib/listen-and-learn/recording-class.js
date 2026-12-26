/**
 * recording-class.js — an audio class for the Learning section, made from one
 * recording (ADR 0055).
 *
 *   recording → dialogue → MP3 → draft Listen & Learn episode
 *
 * The recording is a stored one or one in the Plaud library, read exactly as
 * the podcast reads it (podcast/recording-generate.js), and the script comes
 * from the same writer (recording-script.js), so the same rules hold: nobody
 * who spoke is named or quoted, and the transcript and its summary are
 * material inside a fence. The run is single-episode.js: a draft for review,
 * never published by itself.
 *
 * RECORDINGS ARE PRIVATE, AND A CLASS IS PUBLIC ONCE IT IS APPROVED. So the
 * episode stores the script, which is a retelling, and nothing that leads
 * back: not the transcript, the summary, the recording's title or its id. The
 * title is the editor's, or the model's own, and the model is not shown the
 * recording's. The document id is a hash of the recording's id, which gives
 * the same class for the same recording and cannot be turned back into it.
 *
 * SAFE TO REPEAT. A recording has one class in a book. Asking again finds it
 * and spends nothing. `again: true` makes a new version of a draft; a class
 * that is on the site, or archived, is refused, because the approval would
 * then cover words nobody has read.
 */
import { createHash } from 'node:crypto';
import { AuthoredError } from '../http/error-response.js';
import { USAGE_SOURCES } from '../ai/usage.js';
import { parseRecordingPayload, readRecordingSource } from '../podcast/recording-generate.js';
import { plaudToolCaller } from '../podcast/plaud-note.js';
import { SUPPORTED_PLATFORMS, isSupportedPlatform } from './generate.js';
import { liveDoc } from './episode-write.js';
import { EPISODE_CONTAINER, EPISODE_KIND, SOURCE_EPISODE_ORDER, STATUS, setId } from './publish.js';
import { generateRecordingScript } from './recording-script.js';
import { draftSingleEpisode } from './single-episode.js';

/** The platform job that makes the class. Shared with the route that queues it. */
export const RECORDING_CLASS_JOB_TYPE = 'generate-class-from-recording';

export const MAX_CLASS_TITLE_LENGTH = 120;

const UNTITLED = 'Untitled audio class';

/** What the writer calls the recording in its own refusals, which are stored on the episode. */
const NO_ID = 'for this class';

export const CLASS_IS_LIVE =
  'This recording already has a class, and it is on the site or archived. Set the class back to draft in the Audio Library first, then make it again.';

/** A class that may not be made again as it stands. */
export class RecordingClassError extends AuthoredError {}

/**
 * The document id of a recording's class: `class_` and part of a hash of
 * which recording it is.
 *
 * @param {{ recordingId?: string, storedRecordingId?: string }} recording
 */
export function recordingClassId({ recordingId, storedRecordingId }) {
  const key = recordingId ? `plaud:${recordingId}` : `stored:${storedRecordingId}`;
  return `class_${createHash('sha256').update(`hcw:recording-class:v1:${key}`).digest('hex').slice(0, 24)}`;
}

const cleanText = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

function placeError({ platform, examCode, title }) {
  if (!isSupportedPlatform(platform)) {
    return `Listen & Learn is not available for "${platform}". Supported platforms: ${Object.keys(SUPPORTED_PLATFORMS).join(', ')}.`;
  }
  if (!examCode) return 'examCode is required';
  if (title.length > MAX_CLASS_TITLE_LENGTH) return `title must be at most ${MAX_CLASS_TITLE_LENGTH} characters`;
  return null;
}

/**
 * Check a class payload: which book, which recording, and an optional title.
 * `{ value }` or `{ error }`, shared by the route and the worker.
 */
export function parseRecordingClassPayload(payload) {
  const place = {
    platform: cleanText(payload?.platform).toLowerCase(),
    examCode: cleanText(payload?.examCode),
    title: cleanText(payload?.title),
  };
  const error = placeError(place);
  if (error) return { error };
  const recording = parseRecordingPayload(payload);
  if (recording.error) return recording;
  return {
    value: {
      ...place,
      recording: recording.value,
      areaSlug: recordingClassId(recording.value),
      cert: { title: cleanText(payload?.certTitle) || null, slug: cleanText(payload?.certSlug) || null },
      again: payload?.again === true,
    },
  };
}

/** The value as a job payload: what `parseRecordingClassPayload` reads back unchanged. */
export const classJobPayload = ({ platform, examCode, title, recording, cert, again }) => ({
  platform,
  examCode,
  ...recording,
  ...(title ? { title } : {}),
  ...(cert.title ? { certTitle: cert.title } : {}),
  ...(cert.slug ? { certSlug: cert.slug } : {}),
  ...(again ? { again } : {}),
});

/**
 * What to do about a class that may already be there: `null` to make it,
 * `{ made }` when it is and nobody asked for a new one, `{ refused }` when a
 * new version may not be made. A class marked deleted, or one whose last run
 * failed, does not count as made.
 */
export function existingClass(doc, { again }) {
  const kept = liveDoc(doc);
  const made = kept?.status !== STATUS.failed && Array.isArray(kept?.transcript) && kept.transcript.length > 0;
  if (!made) return null;
  if (!again) return { made: { areaSlug: kept.id, status: kept.status } };
  return kept.status === STATUS.published || kept.status === STATUS.archived ? { refused: CLASS_IS_LIVE } : null;
}

const readClass = (store, { platform, examCode, areaSlug }) =>
  store.readDoc(EPISODE_CONTAINER, areaSlug, setId(platform, examCode));

/**
 * Make one class and save it as a draft.
 *
 * @param {object} params
 * @param {object} params.payload see parseRecordingClassPayload
 * @param {{ readDoc: Function, upsertDoc: Function, createDoc: Function, replaceDocIfMatch: Function }} params.store
 * @param {{ uploadBlob: Function }} params.storage
 * @param {{ generateJsonResponse: Function, getCostEstimate: Function }} params.ai
 * @param {object} [params.env]
 * @param {string|null} [params.ttsModel]
 * @param {string|null} [params.actorId]
 * @param {string} [params.now]
 * @param {object} [params.deps] test seams; `callTool` replaces the Plaud connection
 * @param {AbortSignal|null} [params.signal]
 */
export async function generateRecordingClass({
  payload,
  store,
  storage,
  ai,
  env = process.env,
  ttsModel = null,
  actorId = null,
  now = new Date().toISOString(),
  deps = {},
  signal = null,
}) {
  signal?.throwIfAborted();
  const parsed = parseRecordingClassPayload(payload);
  if (parsed.error) throw new RecordingClassError(parsed.error);
  const { platform, examCode, title, recording, areaSlug, cert, again } = parsed.value;

  const found = existingClass(await readClass(store, parsed.value), { again });
  if (found?.refused) throw new RecordingClassError(found.refused);
  if (found) return { kind: EPISODE_KIND.recording, ...found.made, alreadyMade: true, generated: 0, failed: 0, costUsd: 0 };

  const writeScript = deps.writeScript || generateRecordingScript;
  const generate = (params) => ai.generateJsonResponse({ ...params, feature: 'listenAndLearn' });
  let leaks = 0;

  const report = await draftSingleEpisode({
    platform,
    examCode,
    cert,
    area: { slug: areaSlug, name: title || UNTITLED },
    kind: EPISODE_KIND.recording,
    order: SOURCE_EPISODE_ORDER,
    scriptUsageSource: USAGE_SOURCES.listenAndLearnScript,
    // Read before anything is spent; a refused Plaud sign-in ends the run here.
    prepare: () => readRecordingSource(recording, { store, callTool: deps.callTool || plaudToolCaller(store, env) }),
    write: async ({ prepared, usageOut }) => {
      const script = await writeScript({
        recording: { ...prepared.recording, id: NO_ID, title: null },
        segments: prepared.segments,
        summary: prepared.summary,
        product: 'class',
        generate,
        usageOut,
      });
      leaks = script.attributionLeaks?.length ?? 0;
      return title ? { ...script, title } : script;
    },
    nameFrom: (script) => script.title,
    // It may have been approved while this run was writing.
    mayReplace: (stored) => {
      const live = existingClass(stored, { again: true })?.refused;
      if (live) throw new RecordingClassError(live);
    },
    store,
    storage,
    ai,
    env,
    ttsModel,
    actorId,
    now,
    deps,
    signal,
  });
  // How many speaker labels the script repeats, for the reviewer; never which.
  return { ...report, attributionLeaks: leaks };
}
