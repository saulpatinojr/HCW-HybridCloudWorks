/**
 * The speech-side routes (PR #841 split of handlers.js): the options the
 * Settings tab offers, the cost estimate, the source-grounded episode
 * enqueue (#433), and the review decision. Each is a function of `ctx`
 * answering the handler.
 *
 * ROLES. Every read and every edit is editor-gated. Publishing — setting a
 * chapter's status to `published` — is publisher-gated (ADR 0033 §4), the
 * same floor as `publish-content`; withdrawing to draft stays editor.
 */
import { isPlainObject } from '../cms/content-update-validation.js';
import { authoredMessage, errorFacts } from '../http/error-response.js';
import { EPISODE_CONTAINER, SET_CONTAINER, STATUS, publishRefusal, setId, setEpisodeStatus } from './publish.js';
import { LISTEN_AND_LEARN_JOB_TYPE, parseSourceEpisodePayload } from './source-episode.js';
import { firstError } from './validate.js';
import {
  AZURE_VOICES,
  GEMINI_VOICES,
  SPEAKING_RATE,
  VOICE_PROVIDERS,
} from './speech-settings.js';
import { resolveLearningVoices } from './learning-voices.js';
import { MAX_SCRIPT_BYTES } from './script.js';
import { SPEECH_TASKS, describeSpeechProviders, estimateSpeechCostUsd } from './speech/index.js';
import { ELEVENLABS_DEFAULT_MODEL } from './speech/elevenlabs.js';
import { creditsNeeded } from './speech/elevenlabs-credits.js';
import { PRODUCT, json, parseBody } from './handlers-shared.js';

/** UTF-8 bytes of `text`, else the non-negative `bytes` given, else null. */
function speechBytesOf(body) {
  if (typeof body.text === 'string') return Buffer.byteLength(body.text, 'utf8');
  const bytes = Number(body.bytes);
  return Number.isFinite(bytes) && bytes >= 0 ? Math.ceil(bytes) : null;
}

/** `{ bytes? | text?, platform?, examCode? }` for the estimate; a `ttsModel` is ignored (the model is the task's). */
function parseEstimateBody(body) {
  const bytes = speechBytesOf(body);
  if (bytes === null) return { error: 'Give text or a byte count to price' };
  return { value: { bytes, platform: body.platform, examCode: body.examCode } };
}

/**
 * `{ platform, examCode, areaSlug, status }` for the review. 'failed' is
 * written by the generator, never chosen by a reviewer: marking a working
 * episode failed would hide it from the site with no record of why, which
 * is what `draft` is for. 'archived' has its own control on the chapter.
 */
function parseReviewBody(body) {
  const platform = String(body.platform || '')
    .trim()
    .toLowerCase();
  const examCode = String(body.examCode || '').trim();
  const areaSlug = String(body.areaSlug || '').trim();
  const status = String(body.status || '').trim();
  const error = firstError([
    [
      status !== STATUS.published && status !== STATUS.draft,
      `status must be "${STATUS.published}" or "${STATUS.draft}"`,
    ],
    [!platform || !examCode || !areaSlug, 'platform, examCode and areaSlug are required'],
  ]);
  return error ? { error } : { value: { platform, examCode, areaSlug, status } };
}

/** What the longest episode costs, in dollars and in ElevenLabs credits; null for both when nothing would read it. */
function episodeCeiling(env, model) {
  const estimate = estimateSpeechCostUsd({ product: PRODUCT, ceilingBytes: MAX_SCRIPT_BYTES, model, env });
  return {
    perEpisodeUsd: estimate?.estimatedCostUsd ?? null,
    perEpisodeCredits: estimate ? creditsNeeded(estimate.bytes) : null,
  };
}

/**
 * The voices a book with none of its own is read in, and whose choice they
 * are; `error` when the settings could not be read, so the page still opens.
 */
async function learningVoiceReport(store, context) {
  try {
    const { source, voices } = await resolveLearningVoices(store.readDoc);
    return { source, voices, error: null };
  } catch (error) {
    context.warn?.('listenAndLearnSpeechOptions: voices unread:', errorFacts(error));
    return { source: null, voices: {}, error: 'The chosen voices could not be read.' };
  }
}

/**
 * The `listenAndLearnSpeech` task's effective model for the Settings tab
 * (ADR 0034 slice 5, #860): the provider and model the resolver answers,
 * the reason, and the per-episode ceiling at the script cap — or `error`
 * with the resolver's own sentence when nothing is eligible or the task is
 * switched off, and null with no router wired. The page links to AI Engine
 * → Tasks to change it; nothing here is editable.
 */
async function taskModelReport({ ai, env }) {
  if (typeof ai?.modelForTask !== 'function') return null;
  try {
    const chosen = await ai.modelForTask({ task: 'listenAndLearnSpeech' });
    return {
      task: SPEECH_TASKS.listenAndLearn,
      provider: chosen.provider,
      model: chosen.model,
      why: chosen.why,
      ...episodeCeiling(env, chosen.model),
    };
  } catch (err) {
    // The router's refusal (not configured, switched off) is authored; a
    // fault is not shown (#945). With a key and nothing chosen, the voice
    // still reads with its own default model (speech/index.js).
    if (err?.code === 'AI_NOT_CONFIGURED' && describeSpeechProviders(env, { product: PRODUCT }).wouldRun) {
      return {
        task: SPEECH_TASKS.listenAndLearn,
        provider: 'elevenlabs',
        model: ELEVENLABS_DEFAULT_MODEL,
        why: 'the default model of the voice',
        ...episodeCeiling(env, ELEVENLABS_DEFAULT_MODEL),
      };
    }
    return {
      task: SPEECH_TASKS.listenAndLearn,
      provider: null,
      model: null,
      error: authoredMessage(err, 'The speech model could not be chosen.'),
    };
  }
}

/**
 * GET /api/cms/listen-and-learn/speech-options — what the Settings tab
 * and the book voice dialog offer: the task's effective model (`model`,
 * read-only here; chosen under AI Engine → Tasks), the voices per provider,
 * the providers with their configuration state and the one that would
 * run, the pin, the voices chosen for Learning, and the speaking-rate
 * bounds. `voices` still lists the older Gemini and Azure names, which the
 * live page draws; the ElevenLabs voices are listed by
 * `GET cms/podcast/elevenlabs/voices`. Read from the server so the
 * page cannot describe a fallback the code does not have.
 */
export const speechOptions = ({ store, env, ai, guarded }) =>
  guarded(
    'editor',
    'listenAndLearnSpeechOptions',
    'Failed to read the speech options',
    async ({ context }) => {
      return json(200, {
        success: true,
        model: await taskModelReport({ ai, env }),
        defaultModel: ELEVENLABS_DEFAULT_MODEL,
        voices: { gemini: GEMINI_VOICES, azure: AZURE_VOICES },
        voiceProviders: VOICE_PROVIDERS,
        learningVoices: await learningVoiceReport(store, context),
        speakingRate: SPEAKING_RATE,
        speech: describeSpeechProviders(env, { product: PRODUCT }),
      });
    }
  );

/**
 * POST /api/cms/listen-and-learn/estimate
 * `{ bytes? | text?, platform?, examCode? }`
 *
 * What speaking this much text would cost, before it is spoken: by the
 * book's voice when one is named, with the task's model. A ceiling, in the
 * same arithmetic the 202 uses. A `ttsModel` in the body is ignored.
 */
export const estimateSpeech = ({ store, estimateFor, guarded }) =>
  guarded(
    'editor',
    'listenAndLearnEstimate',
    'Failed to estimate the speech cost',
    async ({ request }) => {
      const read = parseBody(await request.json().catch(() => null), parseEstimateBody);
      if (!read.ok) return json(read.status, { error: read.error });
      const { bytes, platform, examCode } = read.parsed;

      let set = null;
      if (platform && examCode) {
        const id = setId(String(platform), String(examCode));
        set = await store.readDoc(SET_CONTAINER, id, id);
      }
      return json(200, {
        success: true,
        ...(await estimateFor(set, { bytes })),
      });
    }
  );

/**
 * POST /api/cms/listen-and-learn/source-episode
 * `{ platform, examCode, title, sources: [{ kind, url, title? }], certTitle?, certSlug? }`
 *
 * Queues one source-grounded episode (#433) and answers 202 with the job
 * id, like `enqueueJob`; the episode appears in the set as a draft when
 * the job finishes. The list is validated here with the worker's own
 * validator — see the handlers.js header for why — and the payload written
 * to the job is the normalised one, so the worker cannot read a field the
 * route did not check.
 *
 * `io` is `{ enqueue: (message: {jobId: string, type: string}) => void }` — the queue output.
 */
export const generateSourceEpisode = ({ queueJob, guarded }) =>
  guarded(
    'editor',
    'generateSourceEpisode',
    'Failed to queue the source-grounded episode',
    async ({ request, context, auth, io }) => {
      const read = parseBody(await request.json().catch(() => null), parseSourceEpisodePayload);
      if (!read.ok) return json(read.status, { error: read.error });
      const { platform, examCode, title, areaSlug, sources, cert } = read.parsed;

      if (typeof io.enqueue !== 'function') {
        context.error?.('generateSourceEpisode: no queue output wired');
        return json(500, { error: 'Job queue is not configured' });
      }

      // The job id is the correlation key; the episode id would be the
      // owner's title, which is content and stays out of the log.
      const response = await queueJob({
        type: LISTEN_AND_LEARN_JOB_TYPE,
        payload: {
          platform,
          examCode,
          title,
          sources,
          ...(cert.title ? { certTitle: cert.title } : {}),
          ...(cert.slug ? { certSlug: cert.slug } : {}),
        },
        user: auth.user,
        enqueue: io.enqueue,
        extra: { areaSlug, sourceCount: sources.length },
      });
      context.log?.(
        `generateSourceEpisode: queued (${sources.length} sources)`
      );
      return response;
    }
  );

/**
 * POST /api/cms/listen-and-learn/review
 * `{ platform, examCode, areaSlug, status: 'published' | 'draft' }`
 *
 * Publishing is publisher-gated; withdrawing to draft is editor-gated
 * (ADR 0033 §4). The role is read from the body before the guard runs,
 * and an unreadable body is refused by the editor floor first. Publishing a
 * chapter whose audio was made on the ElevenLabs free plan answers 409 and
 * writes nothing (ADR 0055, podcast/speech-licence.js).
 */
export const reviewEpisode =
  ({ store, stamp, actorOf, guarded }) =>
  async (request, context) => {
    const body = await request.json().catch(() => null);
    const wantsPublish =
      isPlainObject(body) && String(body.status || '').trim() === STATUS.published;
    const review = guarded(
      wantsPublish ? 'publisher' : 'editor',
      'reviewListenAndLearn',
      'Failed to update the episode',
      async ({ auth }) => {
        const read = parseBody(body, parseReviewBody);
        if (!read.ok) return json(read.status, { error: read.error });
        const { platform, examCode, areaSlug, status } = read.parsed;

        const id = setId(platform, examCode);
        const chapter =
          status === STATUS.published ? await store.readDoc(EPISODE_CONTAINER, areaSlug, id) : null;
        const licence = publishRefusal(chapter);
        if (licence) {
          context.log?.('reviewListenAndLearn: refused (free_plan_licence)');
          return json(409, { error: licence, code: 'free_plan_licence' });
        }

        const updated = await setEpisodeStatus(store, {
          provider: platform,
          examCode,
          areaSlug,
          status,
          actorId: actorOf(auth),
          now: stamp(),
          ifMatch: chapter?._etag || null,
        });

        context.log?.(
          `reviewListenAndLearn: → ${status}`
        );
        return json(200, { success: true, examCode, areaSlug, status, item: updated || null });
      }
    );
    return review(request, context);
  };
