/**
 * One Listen & Learn episode, from "may this run?" to a saved draft: what the
 * source-grounded episode (source-episode.js) and the class made from a
 * recording (recording-class.js) have in common. They differ only in how the
 * script is written, which each hands over as `write`.
 *
 *   checks → script → MP3 → set (left alone when it exists) → draft
 *
 * The rules both keep:
 *   - The voices and the credits are checked before anything is spent, and a
 *     refusal there writes nothing: the run never started.
 *   - A refusal the AI router states before it sends a byte writes nothing
 *     either. A failure marker for a run that never started would read as a
 *     broken episode when the fix is a setting.
 *   - Any other failure is stored on the episode as a sentence and rethrown,
 *     so the job fails too.
 *   - The usage rows are written as soon as the script and the audio are
 *     paid for, before the save (usage-meter.js).
 *   - An episode or a book deleted while the run works is not made again: the
 *     run stops with a sentence that says so (publish.js).
 */
import { storedFailure } from '../http/error-response.js';
import { recordAiUsageBatch } from '../ai/usage.js';
import { MAX_SCRIPT_BYTES } from './script.js';
import { invalidateSubscription } from './speech/elevenlabs-account.js';
import { readSetting, speechUsageRows, synthesizeDialogue } from './speech/index.js';
import { renderAudio } from './generate.js';
import {
  SET_CONTAINER,
  ensureSet,
  saveEpisode,
  saveEpisodeFailure,
  setId,
  uploadEpisodeAudio,
} from './publish.js';
import { learningVoiceFor } from './learning-voices.js';
import { assertSpeechAffordable } from './speech-preflight.js';
import { meteredUsage } from './usage-meter.js';

const REFUSAL_NAMES = new Set(['AiNotConfiguredError', 'AiFeatureDisabledError']);

/** A refusal stated before spending: nothing was attempted, so nothing is recorded as failed. */
const isRefusal = (err) => REFUSAL_NAMES.has(err?.name) || err?.code === 'AI_INVALID_SOURCES';

const isAbort = (err, signal) =>
  Boolean(signal?.aborted) || err?.name === 'AbortError' || err?.message === 'aborted';

/** Real implementations unless a caller (or a test) supplies its own. */
function resolveDeps(deps, { store, ai }) {
  return {
    synthesize: deps.synthesize || synthesizeDialogue,
    uploadAudio: deps.uploadAudio || uploadEpisodeAudio,
    persistEpisode: deps.persistEpisode || saveEpisode,
    persistFailure: deps.persistFailure || saveEpisodeFailure,
    persistSet: deps.persistSet || ensureSet,
    recordUsage:
      deps.recordUsage ||
      ((records) => recordAiUsageBatch({ store, ai: { getCostEstimate: ai.getCostEstimate } }, records)),
    readAccount: deps.readAccount,
  };
}

/**
 * Draft one episode.
 *
 * @param {object} params
 * @param {string} params.platform
 * @param {string} params.examCode
 * @param {{ title?: string|null, slug?: string|null }} params.cert for the set, when this run creates it
 * @param {{ slug: string, name: string }} params.area the slug is the document id
 * @param {string} params.kind EPISODE_KIND
 * @param {number} params.order
 * @param {object[]} [params.sources] stored with the episode, and public with it
 * @param {string} params.scriptUsageSource
 * @param {Function} [params.prepare] free checks of its own, run before anything is spent
 * @param {(io: { prepared: any, usageOut: object[], recordUsage: Function, checkCredits: Function }) => Promise<object>} params.write the script
 * @param {(script: object) => string} [params.nameFrom] the episode's name, when only the script knows it
 * @param {(stored: object|null) => void} [params.mayReplace] asked about the stored episode at the moment of saving; a throw saves nothing
 * @param {object} [params.deps] test seams; see resolveDeps
 */
export async function draftSingleEpisode({
  platform,
  examCode,
  cert,
  area,
  kind,
  order,
  sources = [],
  scriptUsageSource,
  prepare = null,
  write,
  nameFrom = null,
  mayReplace = null,
  store,
  storage,
  ai,
  env = process.env,
  ttsModel = null,
  actorId = null,
  now,
  deps = {},
  signal = null,
}) {
  const io = resolveDeps(deps, { store, ai });
  const usage = meteredUsage(io.recordUsage);

  // The book's voice when the set already exists, and what the run needs to
  // finish, before anything is spent (speech-preflight.js).
  const bookId = setId(platform, examCode);
  const existingSet =
    typeof store?.readDoc === 'function' ? await store.readDoc(SET_CONTAINER, bookId, bookId) : null;
  const voice = await learningVoiceFor(store, existingSet);
  const affordable = () =>
    assertSpeechAffordable({ env, voice, characters: MAX_SCRIPT_BYTES, readAccount: io.readAccount });
  await affordable();
  const prepared = prepare ? await prepare() : null;

  const usageOut = [];
  // Also after a failure, for the attempts that were paid for.
  const countScript = () => usage.record(usageOut.splice(0).map((u) => ({ ...u, source: scriptUsageSource })));
  let script;
  let audio;
  try {
    script = await write({
      prepared,
      usageOut,
      recordUsage: usage.record,
      // The account is read again, not taken from the few seconds' cache.
      checkCredits: () => {
        invalidateSubscription(readSetting(env, 'ELEVENLABS_API_KEY'));
        return affordable();
      },
    });
    await countScript();
    audio = await renderAudio({
      script,
      platform,
      examCode,
      areaSlug: area.slug,
      storage,
      env,
      model: ttsModel,
      voice,
      now,
      synthesize: io.synthesize,
      store,
      uploadAudio: io.uploadAudio,
      signal,
    });
    await usage.record(speechUsageRows('listenAndLearn', audio));
  } catch (err) {
    await countScript();
    if (!isAbort(err, signal) && !isRefusal(err)) {
      // A sentence, not the provider's words (#945); runJob logs the code.
      await io.persistFailure(store, {
        provider: platform,
        examCode,
        area,
        error: storedFailure(err, 'The episode could not be generated.'),
        order,
        now,
        kind,
      });
    }
    throw err;
  }

  // The set after the script, not before: a refused run leaves no trace, and
  // a set that exists is left exactly as it is (publish.js `ensureSet`).
  await io.persistSet(store, { provider: platform, examCode, cert, now, actorId });
  const saved = await io.persistEpisode(store, {
    provider: platform,
    examCode,
    area: nameFrom ? { ...area, name: nameFrom(script) } : area,
    script,
    audio,
    videos: [],
    order,
    now,
    kind,
    sources,
    actorId,
    mayReplace,
  });

  return {
    kind,
    examCode,
    platform,
    areaSlug: area.slug,
    title: script.title,
    // A new version of a published episode stays published, so this is what was saved.
    status: saved.status,
    audioBytes: audio.bytes || 0,
    audioError: audio.error || null,
    transcriptBytes: script.byteLength,
    trimmedTurns: script.trimmedTurns,
    // The shape the admin page already reads from a guide run's report.
    generated: 1,
    failed: 0,
    withoutAudio: audio.error ? 1 : 0,
    costUsd: usage.costUsd,
  };
}
