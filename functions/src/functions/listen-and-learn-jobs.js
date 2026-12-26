/**
 * listen-and-learn-jobs.js — episode generation as a platform job.
 *
 * Site-Main exposed this as `generateListenAndLearn`, a 540-second HTTP
 * handler. That shape does not survive the port: an Azure Functions HTTP
 * response is bounded at 230 seconds by the load balancer regardless of the
 * host's `functionTimeout`, and one certification is five model calls, five
 * syntheses and five multi-megabyte uploads. So the admin page enqueues
 * `generate-listen-and-learn` and polls (frontend/src/lib/jobs.js), exactly as
 * the RSS ingest does.
 *
 * The run still saves area by area, so a timeout leaves the finished episodes
 * behind as drafts rather than losing the work and the spend.
 *
 * The same job runs a source-grounded episode (#433): a payload carrying
 * `sources` is one episode built from the owner's pages and videos, parsed by
 * `parseSourceEpisodePayload` and run by `generateSourceEpisode`, and needs no
 * study guide URL. The admin page queues it through
 * `POST cms/listen-and-learn/source-episode` (listen-and-learn/handlers.js), which
 * validates the list before the job exists; the worker validates it again.
 */
import { generateGroundedJsonResponse } from '../lib/ai/router.js';
import {
  generateSourceEpisode,
  parseSourceEpisodePayload,
} from '../lib/listen-and-learn/source-episode.js';
import {
  RECORDING_CLASS_JOB_TYPE,
  generateRecordingClass,
  parseRecordingClassPayload,
} from '../lib/listen-and-learn/recording-class.js';
import { createDoc, readDoc, replaceDocIfMatch, upsertDoc } from '../lib/cosmos-client.js';
import { readBlobForDelivery, uploadBlob } from '../lib/blob-storage.js';
import {
  generateJsonResponse,
  getActiveAiProvider,
  getCostEstimate,
  modelForTask,
} from '../lib/ai/router.js';
import { recordAiUsageBatch, totalCostUsd } from '../lib/ai/usage.js';
import { storedFailure } from '../lib/http/error-response.js';
import { JobFailedError, registerJobType } from '../lib/jobs.js';
import {
  generateEpisodes,
  isSupportedPlatform,
  renderAudio,
  SUPPORTED_PLATFORMS,
} from '../lib/listen-and-learn/generate.js';
import { SPEAK_CHAPTER_JOB_TYPE } from '../lib/listen-and-learn/handlers.js';
import {
  EPISODE_CONTAINER,
  EPISODE_KIND,
  SET_CONTAINER,
  mergeRegeneration,
  saveEpisodeFailure,
  setId,
  speechPlanOf,
  uploadEpisodeAudio,
} from '../lib/listen-and-learn/publish.js';
import { MAX_SCRIPT_BYTES } from '../lib/listen-and-learn/script.js';
import {
  estimateSpeechCostUsd,
  resolveSpeechProvider,
  speechUsageRows,
  synthesizeDialogue,
} from '../lib/listen-and-learn/speech/index.js';
import { creditsNeeded } from '../lib/listen-and-learn/speech/elevenlabs-credits.js';
import { NARRATOR_SPEAKER } from '../lib/listen-and-learn/speech-settings.js';
import { learningVoiceFor } from '../lib/listen-and-learn/learning-voices.js';
import { liveDoc, writeEpisode } from '../lib/listen-and-learn/episode-write.js';

/** What every run here reads and writes with; a chapter is written only through the last two. */
const store = { readDoc, upsertDoc, createDoc, replaceDocIfMatch };

/** How long one guide or source run may take, and what the videos of a source run are held to. */
const GENERATE_TIMEOUT_MS = 25 * 60 * 1000;

/** Every synthesis and estimate here is for this product, never the podcast's. */
const PRODUCT = 'listenAndLearn';

/**
 * A USD figure to six decimals that never sits below the exact value. The
 * run total is a ceiling, and `toFixed` rounds to nearest, so the trimmed
 * figure is nudged up by one micro-dollar whenever trimming lowered it.
 */
export function roundUpUsd(usd) {
  const trimmed = parseFloat(usd.toFixed(6));
  return trimmed < usd ? parseFloat((trimmed + 1e-6).toFixed(6)) : trimmed;
}

/**
 * Bound so a single run cannot spend an unbounded amount: the largest real
 * guide is 6 areas, and a request asking for more is a bug or abuse.
 */
export const MAX_AREAS_PER_RUN = 8;

/**
 * What the speech for this run is expected to cost, stated in the 202 before
 * the run starts (ADR 0029 §2a).
 *
 * A ceiling, not a forecast: no script exists yet, so each episode is priced
 * at `MAX_SCRIPT_BYTES` — the most UTF-8 BYTES a script may hold, which
 * `estimateSpeechCostUsd` treats as bytes; ElevenLabs bills characters, and
 * bytes are never fewer than characters, so this over-estimates. The
 * episode count is the areas requested or, when the guide has not been parsed
 * to know, the most a run may generate. The run cannot spend more than this
 * figure on speech; it usually spends less.
 *
 * `credits` is the same ceiling in ElevenLabs credits, the unit the plan's
 * allowance is counted in. `provider` is null
 * when no speech provider will run, and `reason` says why, because the two
 * causes call for different actions: `not_configured` (no key at all — the
 * transcript-only state, not an error) or `pin_unavailable`
 * (`LISTEN_AND_LEARN_TTS_PROVIDER` names a provider that is not configured,
 * not known, or not this product's — the run will still go ahead, and its
 * audio step will fail with a sentence naming the pin).
 *
 * The model is the `listenAndLearnSpeech` task's (ADR 0034 slice 5, #860):
 * the worker reads it from the selection document when it runs
 * (`resolveRunModel`), and this hook is synchronous and sees only the
 * payload, so it cannot know which model that is. It does not guess:
 * `model` is null, `modelSource` is `'task'`, `modelNote` says where the
 * choice lives, and the price is the adapter's default model's, the only one
 * the dialogue endpoint serves today. A `ttsModel` in the payload is ignored, never
 * echoed back.
 *
 * @param {object} payload the raw enqueue payload
 * @param {object} [env]
 * @returns {{provider: string|null, model: string|null, modelSource: 'task'|null, modelNote?: string, episodes: number, perEpisodeUsd: number|null, estimatedCostUsd: number|null, reason?: 'not_configured'|'pin_unavailable'}}
 */
export function speechEstimateForRun(payload, env = process.env) {
  const areas = Array.isArray(payload?.areas) ? payload.areas.length : 0;
  const episodes = areas > 0 ? Math.min(areas, MAX_AREAS_PER_RUN) : MAX_AREAS_PER_RUN;
  const perEpisode = estimateSpeechCostUsd({
    product: PRODUCT,
    ceilingBytes: MAX_SCRIPT_BYTES,
    env,
  });
  if (!perEpisode) {
    return {
      provider: null,
      model: null,
      modelSource: null,
      episodes,
      perEpisodeUsd: null,
      estimatedCostUsd: null,
      credits: null,
      reason: noProviderReason(env),
    };
  }
  const perEpisodeUsd = perEpisode.estimatedCostUsd;
  return {
    provider: perEpisode.provider,
    model: null,
    modelSource: 'task',
    modelNote: TASK_MODEL_NOTE,
    episodes,
    perEpisodeUsd,
    estimatedCostUsd:
      typeof perEpisodeUsd === 'number' ? roundUpUsd(perEpisodeUsd * episodes) : null,
    credits: creditsNeeded(perEpisode.bytes) * episodes,
  };
}

/** What the 202 says in place of a model it cannot know. */
export const TASK_MODEL_NOTE = 'the model is chosen under AI Engine → Tasks (Listen & Learn speech)';

/**
 * Why no speech provider will run: the switch returns null for "nothing is
 * configured" and throws for "the pin is unusable", and only the first of
 * those is the normal transcript-only state.
 */
function noProviderReason(env) {
  try {
    return resolveSpeechProvider(env, { product: PRODUCT }) ? null : 'not_configured';
  } catch (err) {
    if (err?.name === 'SpeechNotConfiguredError') return 'pin_unavailable';
    throw err;
  }
}

/**
 * The first rule a guide-run payload breaks, as the message the caller sees,
 * or null when it breaks none. Checked in this order on purpose: the platform
 * first, so an unsupported one is named before anything else.
 */
function guidePayloadError({ platform, examCode, studyGuideUrl, areas }) {
  if (!isSupportedPlatform(platform)) {
    return `Listen & Learn is not available for "${platform}". Supported platforms: ${Object.keys(SUPPORTED_PLATFORMS).join(', ')}.`;
  }
  if (!examCode) return 'examCode is required';
  // https only, so a typo is answered at once. This is not the guard: where
  // the link points is checked when the run fetches it, through the guarded
  // fetch (guardedPageFetcher in lib/listen-and-learn/studyguide.js, #2011).
  if (!/^https:\/\//.test(studyGuideUrl)) {
    return 'studyGuideUrl must be an https URL';
  }
  if (areas && areas.length > MAX_AREAS_PER_RUN) {
    return `At most ${MAX_AREAS_PER_RUN} areas can be generated per request`;
  }
  return null;
}

/**
 * Validate a generate payload. Returns `{ value }` or `{ error }` so the rules
 * are testable on their own and the job worker stays a thin adapter.
 *
 * A `ttsModel` in the payload is ignored for both kinds of run (ADR 0034
 * slice 5, #860): the model is the task's, read by the worker when it runs,
 * and a client written before this slice still gets its 202.
 */
export function parseGeneratePayload(payload) {
  // A source list makes this a source-grounded episode, whatever else the
  // payload carries: the presence of the field is the switch, not its
  // length, so an empty list is refused by the source rules ("needs at least
  // one source") rather than silently becoming a guide run.
  if (payload && typeof payload === 'object' && payload.sources !== undefined) {
    return parseSourceEpisodePayload(payload);
  }

  const platform = String(payload?.platform || '').toLowerCase();
  const examCode = String(payload?.examCode || '').trim();
  const studyGuideUrl = String(payload?.studyGuideUrl || '').trim();
  const areas = Array.isArray(payload?.areas) ? payload.areas.map(String) : null;

  const error = guidePayloadError({ platform, examCode, studyGuideUrl, areas });
  if (error) return { error };

  return {
    value: {
      platform,
      examCode,
      studyGuideUrl,
      areas,
      cert: {
        title: String(payload?.certTitle || '').trim() || null,
        slug: String(payload?.certSlug || '').trim() || null,
      },
    },
  };
}

/**
 * The model this run reads with: the `listenAndLearnSpeech` task's, from the
 * selection document through the router (ADR 0034 slice 5, #860), read once
 * per run before anything is spent. A task with nothing eligible (no
 * ElevenLabs key, or a stored choice that still names a Gemini model) answers
 * null, and the switch uses the adapter's default or says "not configured"
 * (speech/index.js). A task switched off in the portal fails the run before the
 * voice is called, as the registry's route text says.
 *
 * @param {{ modelForTask: Function }} ai the router
 * @returns {Promise<string|null>}
 */
export async function resolveRunModel(ai) {
  try {
    const chosen = await ai.modelForTask({ task: 'listenAndLearnSpeech' });
    return chosen?.model || null;
  } catch (err) {
    if (err?.code === 'AI_NOT_CONFIGURED') return null;
    throw err;
  }
}

/** One generation run against production dependencies. */
export async function runListenAndLearnGeneration(payload, { context, job, signal } = {}) {
  const endsAt = Date.now() + GENERATE_TIMEOUT_MS;
  if (signal?.aborted) throw signal.reason || new Error('aborted');
  const parsed = parseGeneratePayload(payload);
  if (parsed.error) throw new JobFailedError(parsed.error);

  const ttsModel = await resolveRunModel({ modelForTask });

  if (parsed.value.kind === 'source') {
    const source = parsed.value;
    const report = await generateSourceEpisode({
      platform: source.platform,
      examCode: source.examCode,
      title: source.title,
      sources: source.sources,
      cert: source.cert,
      store,
      storage: { uploadBlob, readBlobForDelivery },
      ai: { generateGroundedJsonResponse, getCostEstimate, modelForTask },
      ttsModel,
      actorId: job?.requestedBy?.oid || null,
      endsAt,
      signal,
    });
    // Counts only: the exam code is typed by an editor and is half of the
    // set's document id, and the episode id comes from the owner's title,
    // so neither belongs in a log line (#1635).
    context?.log?.(
      `generate-listen-and-learn: source-grounded episode drafted from ${report.sourceCount} sources${report.audioError ? ', without audio' : ''}, $${report.costUsd} spent`
    );
    return report;
  }

  const { platform, examCode, studyGuideUrl, areas, cert } = parsed.value;

  const report = await generateEpisodes({
    platform,
    examCode,
    studyGuideUrl,
    cert,
    store,
    storage: { uploadBlob, readBlobForDelivery },
    ai: { generateJsonResponse, getActiveAiProvider, getCostEstimate },
    ttsModel,
    youtubeApiKey: process.env.YOUTUBE_API_KEY || '',
    actorId: job?.requestedBy?.oid || null,
    onlyAreas: areas,
    signal,
  });

  // The model id is a setting, not content; naming it is what answers "why
  // does this run sound different" from the log alone.
  context?.log?.(
    `generate-listen-and-learn: ${report.generated} drafted, ${report.failed} failed, ${report.skipped} not started, ${report.withoutAudio} without audio, $${report.costUsd} spent (speech model ${ttsModel || 'default'})`
  );

  return report;
}

/**
 * Validate a speak-chapter payload (ADR 0033 §4): the set and the chapter
 * id; a `ttsModel` is ignored (the model is the task's). `{ value }` or
 * `{ error }`, like the guide payload.
 */
export function parseSpeakChapterPayload(payload) {
  const platform = String(payload?.platform || '')
    .trim()
    .toLowerCase();
  const examCode = String(payload?.examCode || '').trim();
  const chapterId = String(payload?.chapterId || '').trim();
  if (!/^[a-z][a-z0-9-]{1,30}$/.test(platform)) return { error: 'platform is required' };
  if (!examCode) return { error: 'examCode is required' };
  if (!/^[a-z0-9][a-z0-9_-]{0,120}$/.test(chapterId)) return { error: 'chapterId is required' };
  return { value: { platform, examCode, chapterId } };
}

/** Kept on a chapter whose text the owner changed while the old text was being read. */
export const TEXT_CHANGED =
  'The text was changed while this audio was being made, so the audio reads the earlier text. Make the audio again to hear the new one.';

/**
 * Write what a reading changed, onto the chapter as it is now: the owner may
 * have edited, approved or archived it meanwhile, and that stays. A chapter
 * deleted meanwhile is left alone, and the job says so.
 */
async function saveSpoken({ chapterId, id }, change) {
  const saved = await writeEpisode(store, { id: chapterId, setId: id }, (stored) => {
    const current = liveDoc(stored);
    return current ? change(current) : null;
  });
  if (!saved) throw new JobFailedError('The chapter was deleted while its audio was being made, so nothing was saved.');
  return saved;
}

/**
 * Speak one hand-made chapter's text as a new audio version (ADR 0033 §4).
 *
 * One narrator, the book's voice settings, the text chunked by the provider.
 * On success the take is appended to `versions[]` and made active, the
 * top-level audio fields mirror it, and the chapter's status is KEPT — a
 * published chapter stays published in its new voice, unless the take was
 * made on the ElevenLabs free plan, which is kept but not put on the site
 * (publish.js mergeRegeneration). The text exists already, so the adapter's
 * own credit check is the only one needed: nothing is spent before it. On a synthesis
 * failure the chapter keeps its current take and status and records
 * `lastError`, so the card can offer Retry and Keep current; a chapter that
 * had no take is marked failed. A missing speech provider is the
 * transcript-only state, not a failure: `audioError` says which setting is
 * missing and nothing else changes.
 *
 * The reading takes minutes, so the take is added to the chapter as it is
 * when the reading ends (`saveSpoken`), not as it was when it began.
 */
export async function runSpeakChapter(payload, { context, job, signal } = {}) {
  if (signal?.aborted) throw signal.reason || new Error('aborted');
  const parsed = parseSpeakChapterPayload(payload);
  if (parsed.error) throw new JobFailedError(parsed.error);
  const { platform, examCode, chapterId } = parsed.value;

  const id = setId(platform, examCode);
  const [set, chapter] = await Promise.all([
    readDoc(SET_CONTAINER, id, id),
    readDoc(EPISODE_CONTAINER, chapterId, id),
  ]);
  if (!liveDoc(chapter)) {
    throw new JobFailedError(`No chapter ${chapterId} in ${id}`);
  }
  const text = typeof chapter.sourceText === 'string' ? chapter.sourceText.trim() : '';
  if (!text) throw new JobFailedError(`Chapter ${chapterId} has no text to speak`);

  const now = new Date().toISOString();
  const actorId = job?.requestedBy?.oid || null;
  const ttsModel = await resolveRunModel({ modelForTask });
  const voice = await learningVoiceFor(store, set);

  let audio;
  try {
    audio = await renderAudio({
      script: { dialogue: [{ speaker: NARRATOR_SPEAKER, text }] },
      platform,
      examCode,
      areaSlug: chapterId,
      storage: { uploadBlob, readBlobForDelivery },
      env: process.env,
      model: ttsModel,
      voice,
      narrator: true,
      now,
      synthesize: synthesizeDialogue,
      uploadAudio: uploadEpisodeAudio,
      store,
      signal,
    });
  } catch (err) {
    if (signal?.aborted || err?.name === 'AbortError' || err?.message === 'aborted') throw err;
    // The chapter stores a sentence, not the provider's words (#945); the
    // log line holding the code and the id is runJob's, for the rethrow.
    await saveEpisodeFailure(store, {
      provider: platform,
      examCode,
      area: { slug: chapterId, name: chapter.title || chapter.areaName || chapterId },
      error: storedFailure(err, 'The chapter could not be voiced.', {
        correlationId: context?.invocationId ?? null,
      }),
      order: chapter.order,
      now,
      kind: EPISODE_KIND.manual,
    });
    throw err;
  }

  if (audio.error) {
    // No provider: nothing to version. Say why on the chapter and stop.
    const saved = await saveSpoken({ chapterId, id }, (current) => ({ ...current, audioError: audio.error, updatedAt: now }));
    context?.log?.('speak-listen-and-learn-chapter: no speech provider');
    return {
      chapterId,
      status: saved.status,
      generated: 1,
      failed: 0,
      withoutAudio: 1,
      costUsd: 0,
    };
  }

  const usage = await recordAiUsageBatch(
    { store, ai: { getCostEstimate } },
    speechUsageRows('listenAndLearn', audio)
  );
  const costUsd = totalCostUsd(usage);

  const spoken = {
    kind: EPISODE_KIND.manual,
    audioUrl: audio.url,
    audioPath: audio.path,
    audioBytes: audio.bytes,
    durationSeconds: audio.durationSeconds ?? null,
    speechProvider: audio.speechProvider,
    speechModel: audio.speechModel,
    ...speechPlanOf(audio),
    voice: audio.voice,
    ...(audio.introMusic ? { introMusic: audio.introMusic } : {}),
    generatedAt: now,
  };
  const merged = await saveSpoken({ chapterId, id }, (current) =>
    mergeRegeneration(
      current,
      { ...current, ...spoken, audioError: current.sourceText === chapter.sourceText ? null : TEXT_CHANGED },
      { now, actorId, costUsd }
    )
  );

  context?.log?.(
    `speak-listen-and-learn-chapter: ${audio.bytes} bytes, $${costUsd} spent (${audio.speechProvider} ${audio.speechModel || ''})`
  );
  return {
    chapterId,
    status: merged.status,
    audioBytes: audio.bytes,
    durationSeconds: audio.durationSeconds ?? null,
    generated: 1,
    failed: 0,
    withoutAudio: 0,
    costUsd,
  };
}

/** One recording → one draft class, against production dependencies. */
export async function runRecordingClass(payload, { context, job, signal } = {}) {
  if (signal?.aborted) throw signal.reason || new Error('aborted');
  const parsed = parseRecordingClassPayload(payload);
  if (parsed.error) throw new JobFailedError(parsed.error);

  const report = await generateRecordingClass({
    payload,
    store,
    storage: { uploadBlob, readBlobForDelivery },
    ai: { generateJsonResponse, getCostEstimate },
    ttsModel: await resolveRunModel({ modelForTask }),
    actorId: job?.requestedBy?.oid || null,
    signal,
  });
  // Counts only: a recording is private, its title included.
  context?.log?.(
    report.alreadyMade
      ? `${RECORDING_CLASS_JOB_TYPE}: the class was already there, $0 spent`
      : `${RECORDING_CLASS_JOB_TYPE}: drafted${report.audioError ? ' without audio' : ''}, ${report.attributionLeaks} speaker label(s) to review, $${report.costUsd} spent`
  );
  return report;
}

registerJobType(RECORDING_CLASS_JOB_TYPE, {
  // A draft, like the podcast's own job; publishing it is a separate action.
  role: 'editor',
  description:
    'Turn one stored or Plaud library recording into an audio class: script it, read it aloud and save it as a draft Listen & Learn episode for review.',
  // One recording id, the book, and up to three short titles.
  maxPayloadBytes: 2048,
  // Up to three Plaud reads, one model call, the dialogue requests, an upload.
  timeoutMs: 15 * 60 * 1000,
  worker: runRecordingClass,
});

registerJobType(SPEAK_CHAPTER_JOB_TYPE, {
  // Speaks and stores a take; publishing it is a separate action.
  role: 'editor',
  description:
    'Read one hand-made Audio Library chapter aloud from its stored text and save the take as a new version.',
  maxPayloadBytes: 1024,
  // A 60,000-character chapter is about thirty ElevenLabs requests of 2,000
  // characters at several seconds each, one after another, plus one upload.
  timeoutMs: 20 * 60 * 1000,
  worker: runSpeakChapter,
});

registerJobType('generate-listen-and-learn', {
  // Generates and stores an episode; publishing it is a separate action.
  role: 'editor',
  description:
    'Parse a certification study guide, script one episode per skill area, synthesise the audio and save every episode as a draft for review.',
  // Enough for the URL, the exam code and up to eight area slugs — or, for a
  // source-grounded episode, twenty page URLs and ten video URLs with a title
  // each (#433): the router's caps, which the route refuses over rather than
  // this limit truncating.
  maxPayloadBytes: 16384,
  // Five areas at roughly two minutes each — one model call plus one or two
  // synthesis requests plus an upload — with headroom for a slow guide fetch.
  timeoutMs: GENERATE_TIMEOUT_MS,
  // The expected speech spend, in the 202, so the admin page can show it at
  // the moment the run is requested rather than after the usage rows land.
  acceptedDetails: (payload) => ({ speech: speechEstimateForRun(payload) }),
  worker: runListenAndLearnGeneration,
});
