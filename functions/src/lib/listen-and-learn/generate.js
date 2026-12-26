/**
 * Orchestrates one Listen & Learn generation run.
 *
 *   study guide → skill areas → videos per area → dialogue → MP3 → draft doc
 *
 * Every stage is injected so the whole pipeline is testable without touching
 * a speech provider, YouTube or Cosmos. The run is deliberately area-by-area and
 * saves as it goes: a worker that times out on area 4 must leave areas 1-3
 * saved as drafts rather than losing the work and the spend.
 *
 * Ported from Site-Main `functions/listen-and-learn/generate.js` (088f458),
 * with one behavioural change worth stating plainly:
 *
 *   **A missing speech key degrades; a broken one fails.** Upstream treated
 *   any synthesis failure as a failed area. Here, `SpeechNotConfiguredError`
 *   — no speech provider configured yet — still saves the episode with its transcript,
 *   takeaways and videos, and records `audioError` so the admin page can say
 *   why there is no player. Every other synthesis failure (a rejected key, a
 *   400 on the request, a 5xx) still fails the area, because those are faults to
 *   fix rather than a state to ship in. The feature is therefore useful the
 *   day it deploys and gains audio the day the key lands, without a code
 *   change or a regeneration of anything but the audio.
 *
 * CREDITS (ADR 0055). The voice is ElevenLabs, paid for from a monthly
 * allowance, and a certification is several episodes. So the run checks that
 * the credits cover every episode before it writes the first script, and
 * checks again before each one (speech-preflight.js). When they run out part
 * of the way through, the run stops there: the finished episodes are saved,
 * a script that was already paid for is saved as a draft without audio, and
 * the areas not reached are reported as skipped. It stops the same way when
 * the book is deleted while it works.
 */
import { fetchStudyGuide } from './studyguide.js';
import { AuthoredError, authoredMessage, storedFailure } from '../http/error-response.js';
import { findVideosForAreas } from './videos.js';
import { MAX_SCRIPT_BYTES, generateEpisodeScript } from './script.js';
import { addIntroMusic } from '../intro-music/add-intro.js';
import { speechUsageRows, synthesizeDialogue, SpeechNotConfiguredError } from './speech/index.js';
import {
  saveEpisode,
  saveEpisodeFailure,
  saveSet,
  uploadEpisodeAudio,
  versionStamp,
  versionsOf,
  EPISODE_CONTAINER,
  STATUS,
  assertBookNotDeleted,
  setId,
} from './publish.js';
import { liveDoc } from './episode-write.js';
import { meteredUsage } from './usage-meter.js';
import { speechArgsFor, voiceSettingsOf } from './speech-settings.js';
import { learningVoiceFor } from './learning-voices.js';
import {
  NOT_STARTED_OUT_OF_CREDITS,
  assertSpeechAffordable,
  isOutOfCredits,
} from './speech-preflight.js';
import { recordAiUsageBatch, USAGE_SOURCES } from '../ai/usage.js';

/**
 * Site platform → study-guide provider.
 *
 * Only platforms with a working adapter appear here; the certification pages
 * read the same list to decide between rendering episodes and rendering a
 * "coming soon" banner, so the two can never drift apart. GitHub exams are
 * hosted on Microsoft Learn and parse with the same adapter.
 */
export const SUPPORTED_PLATFORMS = {
  azure: 'microsoft',
  github: 'microsoft',
  aws: 'aws',
};

export function isSupportedPlatform(platform) {
  return Object.hasOwn(SUPPORTED_PLATFORMS, String(platform || '').toLowerCase());
}

/**
 * A run this module refuses, in its own sentence (an unsupported platform, a
 * missing exam code, areas the guide does not have). Authored (#945): the
 * job and the episode store it as written.
 */
export class GenerateError extends AuthoredError {}

/** Real implementations unless a caller (or a test) supplies its own. */
function resolveDeps(deps = {}) {
  return {
    fetchGuide: deps.fetchGuide || fetchStudyGuide,
    findVideos: deps.findVideos || findVideosForAreas,
    writeScript: deps.writeScript || generateEpisodeScript,
    synthesize: deps.synthesize || synthesizeDialogue,
    uploadAudio: deps.uploadAudio || uploadEpisodeAudio,
    persistEpisode: deps.persistEpisode || saveEpisode,
    persistFailure: deps.persistFailure || saveEpisodeFailure,
    persistSet: deps.persistSet || saveSet,
    recordUsage: deps.recordUsage || null,
    readAccount: deps.readAccount,
  };
}

/**
 * Synthesise and upload, or explain why there is no audio.
 *
 * Returns `{ error }` only for the not-configured case; everything else
 * throws, which fails the area. See the module header for why the two are
 * treated differently.
 *
 * Exported for the source-grounded run (source-episode.js, #433), which
 * renders one episode's audio under exactly this policy.
 *
 * Always the `listenAndLearn` product, which ElevenLabs reads
 * (speech/index.js). `model` is the model the
 * job resolved for the `listenAndLearnSpeech` task (ADR 0034 slice 5,
 * router.js modelForTask), or null for the setting and module default.
 * `voice` is the book's voice settings with the chosen voices filled in
 * (learning-voices.js `learningVoiceFor`): the hosts, a narrator for a
 * single-voice chapter, the language and the rate. `now` stamps the blob path so this take has a path of
 * its own and never overwrites the one before it.
 */
export async function renderAudio({
  script,
  platform,
  examCode,
  areaSlug,
  storage,
  env,
  model = null,
  voice = null,
  narrator = false,
  now = new Date().toISOString(),
  synthesize,
  uploadAudio,
  store = null,
  addIntro = addIntroMusic,
  signal = null,
}) {
  if (signal?.aborted) throw signal.reason || new Error('aborted');
  const speech = speechArgsFor(voice || voiceSettingsOf(null), { narrator });
  let rendered;
  try {
    rendered = await synthesize({
      product: 'listenAndLearn',
      dialogue: script.dialogue,
      model,
      voices: speech.voices,
      provider: speech.provider,
      lang: speech.lang,
      speakingRate: speech.speakingRate,
      env,
      signal,
    });
  } catch (err) {
    if (err instanceof SpeechNotConfiguredError || err?.name === 'SpeechNotConfiguredError') {
      return { error: authoredMessage(err, 'No speech provider is configured.') };
    }
    throw err;
  }

  if (store) rendered = await addIntro('listenAndLearn', rendered, { store, storage });

  const uploaded = await uploadAudio({
    storage,
    provider: platform,
    examCode,
    areaSlug,
    audio: rendered.audio,
    contentType: rendered.contentType,
    stamp: versionStamp(now),
  });

  // Which voice read it, kept for the same reason the approver is kept: for
  // AI-generated study content the provenance is the point. It also answers
  // "why does this episode sound different from that one" after a provider or
  // model change, which is otherwise unanswerable once the audio is a blob.
  return {
    ...uploaded,
    speechProvider: rendered.provider || null,
    speechModel: rendered.model || null,
    voice: speech.voices,
    // The plan it was made on decides whether it may be published
    // (speech-licence.js). Null for a provider that has no plan.
    speechTier: rendered.subscription?.tier ?? null,
    speechFreePlan: rendered.subscription ? rendered.subscription.freePlan === true : null,
    // Gemini measures this from the PCM it decoded, so for that provider it
    // is the real length; Azure derives it from the text at a pessimistic
    // speaking rate, so there it is an over-estimate. The field name is the
    // document's, which the players read as the duration either way.
    durationSeconds: rendered.estimatedSeconds ?? null,
    ...(rendered.introMusic ? { introMusic: rendered.introMusic } : {}),
    // What the synthesis is billed on, which decides an episode's cost: for
    // ElevenLabs the characters it read (speech/elevenlabs.js, "How cost is
    // recorded").
    promptTokens: rendered.promptTokens ?? 0,
    completionTokens: rendered.completionTokens ?? 0,
    estimatedTokens: rendered.estimatedTokens === true,
  };
}

/**
 * The audio of one area, or `{ error, outOfCredits }` when the credits ran
 * out under it: the script has been paid for by then, so it is worth keeping.
 *
 * Not for a chapter that already has a take. Its transcript has to stay the
 * one its audio reads, so there the refusal is thrown and the caller records
 * it beside the take that stays live.
 */
async function renderOrKeepScript(params, { store, areaSlug }) {
  try {
    return await renderAudio(params);
  } catch (err) {
    if (!isOutOfCredits(err)) throw err;
    const id = setId(params.platform, params.examCode);
    const existing = store?.readDoc ? liveDoc(await store.readDoc(EPISODE_CONTAINER, areaSlug, id)) : null;
    if (versionsOf(existing).length > 0) throw err;
    return { error: storedFailure(err, 'The ElevenLabs credits ran out.'), outOfCredits: true };
  }
}

/**
 * Script → synthesize → upload → save, for a single skill area.
 *
 * Throws on any failure so the caller owns the decision to record a gap and
 * carry on; keeping that policy in one place is what makes a partial run
 * predictable.
 */
async function generateOneArea({
  area,
  order,
  cert,
  platform,
  examCode,
  videos,
  store,
  storage,
  env,
  ttsModel,
  voice,
  actorId,
  now,
  ai,
  writeScript,
  synthesize,
  uploadAudio,
  persistEpisode,
  recordUsage,
  signal = null,
}) {
  if (signal?.aborted) throw signal.reason || new Error('aborted');
  // The product declares the feature, not the generator — the same shape as
  // lib/podcast/generate.js. A literal call site, because ai-call-sites.test.js
  // reads the source: `listenAndLearn` was declared inside script.js behind
  // the injected `generate`, where the scan could not see it, and so was
  // listed in no catalogue and gated by no portal toggle.
  //
  // Wrapped only when there is something to wrap. A router with no
  // `generateJsonResponse` hands the script writer `undefined`, so its own
  // "generate is required" guard names the problem, rather than a TypeError
  // from inside this closure on the first call. A plain call, not `.call(ai)`:
  // the router's methods are closures with no `this`, and the scan matches the
  // method name followed directly by its open paren — `.call` in between would
  // hide this site from it.
  const generate =
    typeof ai?.generateJsonResponse === 'function'
      ? (params) => ai.generateJsonResponse({ ...params, feature: 'listenAndLearn' })
      : undefined;

  // Recorded as soon as each part is paid for, and before the save, so that
  // an episode which is then not kept is still counted (usage-meter.js).
  const usage = meteredUsage(recordUsage);
  const scriptUsage = [];
  let script;
  try {
    script = await writeScript({
      cert,
      area,
      generate,
      usageOut: scriptUsage,
    });
  } finally {
    await usage.record(scriptUsage.map((u) => ({ ...u, source: USAGE_SOURCES.listenAndLearnScript })));
  }

  const audio = await renderOrKeepScript(
    {
      script,
      platform,
      examCode,
      areaSlug: area.slug,
      storage,
      env,
      model: ttsModel,
      voice,
      now,
      synthesize,
      uploadAudio,
      store,
      signal,
    },
    { store, areaSlug: area.slug }
  );

  await usage.record(speechUsageRows('listenAndLearn', audio));

  const saved = await persistEpisode(store, {
    provider: platform,
    examCode,
    area,
    script,
    audio,
    videos,
    order,
    now,
    actorId,
  });

  return {
    areaSlug: area.slug,
    areaName: area.name,
    status: STATUS.draft,
    audioBytes: audio.bytes || 0,
    audioError: audio.error || null,
    transcriptBytes: script.byteLength,
    trimmedTurns: script.trimmedTurns,
    videoCount: saved.videos.length,
    costUsd: usage.costUsd,
    outOfCredits: audio.outOfCredits === true,
  };
}

/** The sentence of a credit check that failed for want of credits, else null; any other failure is thrown. */
async function creditShortage(check) {
  try {
    await check();
    return null;
  } catch (err) {
    if (!isOutOfCredits(err)) throw err;
    return storedFailure(err, 'The ElevenLabs credits ran out.');
  }
}

/** The report row of an area the run did not reach. Nothing was written for it. */
const skippedArea = (area, stopped) => ({
  areaSlug: area.slug,
  areaName: area.name,
  status: 'skipped',
  error: stopped.why,
});

const NOT_STARTED_BOOK_DELETED = 'Not started: the book was deleted.';

/** Why a run ends early: `sentence` for the run, `why` for each area it did not reach. */
const outOfCreditsStop = (sentence) => ({ sentence, why: NOT_STARTED_OUT_OF_CREDITS });

/** The stop a failure means for the whole run, or null when it is one area's. */
function stopFor(err, sentence) {
  if (isOutOfCredits(err)) return outOfCreditsStop(sentence);
  return err?.bookDeleted ? { sentence, why: NOT_STARTED_BOOK_DELETED } : null;
}

/**
 * The related videos of every area, gathered up front so cross-area deduping
 * works. A failure here is survivable: the episodes ship without links.
 */
async function gatherVideos(findVideos, areas, options) {
  try {
    const found = await findVideos(areas, options);
    return { videosByArea: new Map(found.map((r) => [r.areaSlug, r])), videoError: null };
  } catch (err) {
    // The search's sentence when it wrote one, else a fixed one with the
    // code: the job result is served to the admin page as stored (#945).
    return { videosByArea: new Map(), videoError: storedFailure(err, 'The video search failed.') };
  }
}

/** Whether a failure is the job being stopped, which ends the run rather than one area. */
const isAbort = (err, signal) =>
  Boolean(signal?.aborted) || err?.name === 'AbortError' || err?.message === 'aborted';

/**
 * One area of a run: `{ result, stopped }`, where `stopped` is why the run
 * ends here (the credits ran out, or the book was deleted), or null.
 *
 * One area failing must not abandon the rest — the spend on the areas that
 * already succeeded is real, and a gap is more useful than nothing. The
 * episode and the job result store this module's sentence, or a fixed one
 * with the error's code, never a provider's words (#945).
 */
async function runArea(area, order, { signal, canSpeak, bookStillThere, generate, recordFailure }) {
  try {
    if (order > 0) await bookStillThere();
    // Asked again for this episode alone: the credits are shared with the podcast.
    const shortage = order > 0 ? await creditShortage(() => canSpeak(1)) : null;
    if (shortage) {
      const stopped = outOfCreditsStop(shortage);
      return { result: skippedArea(area, stopped), stopped };
    }
    const { outOfCredits, ...result } = await generate(area, order);
    return { result, stopped: outOfCredits ? outOfCreditsStop(result.audioError) : null };
  } catch (err) {
    if (isAbort(err, signal)) throw err;
    const error = storedFailure(err, 'The episode could not be generated.');
    await recordFailure(area, order, error);
    return {
      result: { areaSlug: area.slug, areaName: area.name, status: STATUS.failed, error },
      stopped: stopFor(err, error),
    };
  }
}

/** Every area in turn, until the job is stopped, the credits run out or the book is deleted. */
async function runAreas(areas, steps) {
  const results = [];
  let stopped = null;
  for (const [order, area] of areas.entries()) {
    if (steps.signal?.aborted) throw steps.signal.reason || new Error('aborted');
    const done = stopped
      ? { result: skippedArea(area, stopped), stopped }
      : await runArea(area, order, steps);
    results.push(done.result);
    stopped = done.stopped;
  }
  return { results, stopped };
}

/**
 * Generate every episode for one certification.
 *
 * Returns a per-area report rather than throwing on the first failure —
 * partial success is the normal outcome when a quota runs out mid-run, and
 * the admin page needs to show which areas are missing and why.
 *
 * `ttsModel` is the model the job resolved for the `listenAndLearnSpeech`
 * task (listen-and-learn-jobs.js resolveRunModel, ADR 0034 slice 5), or null
 * to let the setting and the module default decide.
 */
export async function generateEpisodes({
  platform,
  examCode,
  studyGuideUrl,
  cert = {},
  store,
  storage,
  ai,
  env = process.env,
  ttsModel = null,
  youtubeApiKey,
  actorId = null,
  onlyAreas = null,
  now = new Date().toISOString(),
  deps = {},
  signal = null,
}) {
  if (signal?.aborted) throw signal.reason || new Error('aborted');
  const provider = SUPPORTED_PLATFORMS[String(platform || '').toLowerCase()];
  if (!provider) {
    const supported = Object.keys(SUPPORTED_PLATFORMS).join(', ');
    throw new GenerateError(
      `Listen & Learn is not available for "${platform}". Supported platforms: ${supported}.`
    );
  }
  if (!examCode) throw new GenerateError('examCode is required');
  if (!studyGuideUrl) throw new GenerateError(`No study guide URL for ${examCode}`);

  const {
    fetchGuide,
    findVideos,
    writeScript,
    synthesize,
    uploadAudio,
    persistEpisode,
    persistFailure,
    persistSet,
    recordUsage: injectedRecordUsage,
    readAccount,
  } = resolveDeps(deps);

  // Spend is recorded against the same container the portal's Usage tab reads,
  // so a Listen & Learn run appears next to every other model call rather than
  // in a second place nobody looks. Needs the cost table, hence `ai`.
  const recordUsage =
    injectedRecordUsage ||
    ((records) =>
      recordAiUsageBatch({ store, ai: { getCostEstimate: ai.getCostEstimate } }, records));

  const guide = await fetchGuide({ provider, examCode, sourceUrl: studyGuideUrl });

  // Filtered after parsing, not before: regenerating one area must still be
  // checked against the current guide, which is how a re-scoped exam gets
  // noticed instead of quietly regenerating a stale area.
  const areas = onlyAreas?.length
    ? guide.areas.filter((a) => onlyAreas.includes(a.slug))
    : guide.areas;

  if (areas.length === 0) {
    throw new GenerateError(
      `None of the requested areas (${onlyAreas?.join(', ')}) exist in the current ${examCode} study guide`
    );
  }

  // The merged set is what carries the book's voice settings (ADR 0033 §4);
  // a test double that returns nothing reads as the defaults.
  const set = await persistSet(store, { provider: platform, examCode, guide, cert, now, actorId });
  const voice = await learningVoiceFor(store, set);

  // Before anything is spent: a voice for each host, and credits for every
  // episode of this run at the longest a script may be.
  const canSpeak = (episodes) =>
    assertSpeechAffordable({ env, voice, characters: MAX_SCRIPT_BYTES, episodes, readAccount });
  await canSpeak(areas.length);

  const { videosByArea, videoError } = await gatherVideos(findVideos, areas, {
    examCode,
    apiKey: youtubeApiKey,
  });

  const runUsage = meteredUsage(recordUsage);
  const certForScript = { examCode: guide.examCode, title: cert.title || guide.title };
  const { results, stopped } = await runAreas(areas, {
    signal,
    canSpeak,
    bookStillThere: () => assertBookNotDeleted(store, { provider: platform, examCode, now }),
    generate: (area, order) =>
      generateOneArea({
        area,
        order,
        cert: certForScript,
        platform,
        examCode,
        videos: videosByArea.get(area.slug)?.videos || [],
        store,
        storage,
        env,
        ttsModel,
        voice,
        actorId,
        now,
        ai,
        writeScript,
        synthesize,
        uploadAudio,
        persistEpisode,
        recordUsage: runUsage.record,
        signal,
      }),
    recordFailure: (area, order, error) =>
      persistFailure(store, { provider: platform, examCode, area, error, order, now }),
  });

  const generated = results.filter((r) => r.status === STATUS.draft);

  return {
    examCode: guide.examCode,
    platform,
    provider,
    studyGuideUrl: guide.sourceUrl,
    areaCount: areas.length,
    generated: generated.length,
    failed: results.filter((r) => r.status === STATUS.failed).length,
    // Areas not started because the run stopped early, and why it did.
    skipped: results.filter((r) => r.status === 'skipped').length,
    stoppedReason: stopped?.sentence ?? null,
    // Reported once at the top rather than only per area, because "no speech
    // key" is one configuration fact about the whole run, not five failures.
    withoutAudio: generated.filter((r) => r.audioError).length,
    // What the run cost, summed from the rows actually written, those of a
    // failed area included. The admin page
    // shows it when the job finishes, which is the moment it is worth knowing.
    costUsd: runUsage.costUsd,
    videoError,
    results,
  };
}
