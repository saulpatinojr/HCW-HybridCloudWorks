/**
 * One source-grounded Listen & Learn episode (#433): the payload rules, and
 * the run.
 *
 *   owner's URLs → validated list → dialogue written from the sources → MP3 → draft doc
 *
 * The sibling of `generate.js`, which runs a whole certification from its
 * study guide. This runs ONE episode from pages and videos the owner chose,
 * and it is a separate function rather than a branch of `generateEpisodes`
 * because almost nothing is shared: there is no guide to fetch, no areas to
 * loop over, no "watch next" videos to find, and no partial success to
 * preserve — one episode either lands as a draft or the run fails, and the
 * job carries the sentence saying why. The run itself is single-episode.js,
 * shared with the class made from a recording (recording-class.js).
 *
 * A YouTube video is turned into text first (youtube-transcript.js), and the
 * text is handed to the script writer beside the pages.
 *
 * WHAT THE RUN WILL NOT DO. It will not write anything when the router
 * refuses the call — an invalid source list, no provider that can read the
 * sources, the feature disabled in the portal. Those are refusals stated before
 * a byte is sent, and a failure marker for a run that never started would
 * read as a broken episode when the fix is configuration. Every other
 * failure — a source that could not be read, a model reply with no dialogue,
 * a rejected speech key — is recorded as a failed episode of kind `source`,
 * so the set shows the gap, and then rethrown so the job fails too.
 *
 * THE PAYLOAD IS VALIDATED TWICE, on purpose. `parseSourceEpisodePayload`
 * runs at the enqueue route (handlers.js `generateSourceEpisode`), so an
 * over-cap list or a YouTube URL given as a page is refused with the
 * sentence at once, as a 400 the form can show — not as a failed job the
 * page would have to poll for. The worker runs it again as the guard for any
 * other caller of the job type, and the router validates a third time before
 * spending. Same sentences each time, because they are the same function.
 */
import { validateGroundingSources } from '../ai/router.js';
import { authoredMessage } from '../http/error-response.js';
import { USAGE_SOURCES } from '../ai/usage.js';
import { generateEpisodeScript } from './script.js';
import { SUPPORTED_PLATFORMS, isSupportedPlatform } from './generate.js';
import { EPISODE_KIND, SOURCE_EPISODE_ORDER, sourceEpisodeId } from './publish.js';
import { draftSingleEpisode } from './single-episode.js';
import { prepareVideos, videoLinkError } from './youtube-transcript.js';

/**
 * The job that runs both kinds (functions/listen-and-learn-jobs.js). One
 * name, asserted equal to the registration by the job's own test, so the
 * enqueue route and the worker cannot drift.
 */
export const LISTEN_AND_LEARN_JOB_TYPE = 'generate-listen-and-learn';

/** A title is spoken, shown as a card and slugified into an id; a paragraph is none of those. */
export const MAX_SOURCE_TITLE_LENGTH = 120;

/** A per-source title is a label for the review page, not a document. */
const MAX_SOURCE_LABEL_LENGTH = 200;

/**
 * The list as it is stored: the router's validation (http(s) only, YouTube
 * must be `video`, exact-string dedup, the caps refused rather than
 * truncated), with the owner's optional title kept beside each URL. Pages
 * first, then videos, which is the order the router lists them to the model.
 *
 * @param {Array<{ kind: 'page'|'video', url: string, title?: string }>} sources
 * @returns {Array<{ kind: 'page'|'video', url: string, title?: string }>}
 */
export function resolveSources(sources) {
  const { pages, videos } = validateGroundingSources(sources);

  // First title wins for a URL given twice; the router deduped by exact
  // string, so the lookup is by the same trimmed string.
  const titles = new Map();
  for (const source of sources) {
    const url = typeof source?.url === 'string' ? source.url.trim() : '';
    const title = typeof source?.title === 'string' ? source.title.trim() : '';
    if (url && title && !titles.has(url)) titles.set(url, title.slice(0, MAX_SOURCE_LABEL_LENGTH));
  }
  const entry = (kind) => (url) => ({
    kind,
    url,
    ...(titles.has(url) ? { title: titles.get(url) } : {}),
  });
  return [...pages.map(entry('page')), ...videos.map(entry('video'))];
}

/** The refusal for the platform, exam code or title, or null when all three are fine. */
function sourceFieldError(platform, examCode, title) {
  if (!isSupportedPlatform(platform)) {
    return `Listen & Learn is not available for "${platform}". Supported platforms: ${Object.keys(SUPPORTED_PLATFORMS).join(', ')}.`;
  }
  if (!examCode) return 'examCode is required';
  if (!title) return 'title is required for a source-grounded episode';
  if (title.length > MAX_SOURCE_TITLE_LENGTH) return `title must be at most ${MAX_SOURCE_TITLE_LENGTH} characters`;
  return null;
}

/**
 * Validate a source-episode payload. Returns `{ value }` or `{ error }`, the
 * same contract as `parseGeneratePayload`, so the route and the worker say
 * the same thing.
 */
export function parseSourceEpisodePayload(payload) {
  const platform = String(payload?.platform || '').toLowerCase();
  const examCode = String(payload?.examCode || '').trim();
  const title = String(payload?.title || '')
    .replace(/\s+/g, ' ')
    .trim();

  const fieldError = sourceFieldError(platform, examCode, title);
  if (fieldError) return { error: fieldError };

  let areaSlug;
  try {
    areaSlug = sourceEpisodeId(title);
  } catch (err) {
    return { error: authoredMessage(err, 'The episode title cannot be made into an id.') };
  }

  let sources;
  try {
    sources = resolveSources(payload?.sources);
  } catch (err) {
    // The router's refusals are sentences written for the person typing the
    // URLs; anything else is a fault and stays one.
    if (err?.code === 'AI_INVALID_SOURCES') {
      return { error: authoredMessage(err, 'The sources were refused.') };
    }
    throw err;
  }
  const linkError = videoLinkError(sources);
  if (linkError) return { error: linkError };

  return {
    value: {
      kind: EPISODE_KIND.source,
      platform,
      examCode,
      title,
      areaSlug,
      sources,
      cert: {
        title: String(payload?.certTitle || '').trim() || null,
        slug: String(payload?.certSlug || '').trim() || null,
      },
    },
  };
}

/**
 * Generate one source-grounded episode and save it as a draft.
 *
 * @param {object} params
 * @param {string} params.platform
 * @param {string} params.examCode
 * @param {string} params.title the episode's title; its slug is the document id
 * @param {Array<{ kind: 'page'|'video', url: string, title?: string }>} params.sources
 * @param {{ title?: string|null, slug?: string|null }} [params.cert]
 * @param {object} params.store Cosmos: readDoc, upsertDoc, createDoc, replaceDocIfMatch
 * @param {object} params.storage Blob: uploadBlob
 * @param {{ generateGroundedJsonResponse: Function, getCostEstimate: Function, modelForTask?: Function }} params.ai the router
 * @param {object} [params.env]
 * @param {string|null} [params.ttsModel] the model the job resolved for the listenAndLearnSpeech task, or null (listen-and-learn-jobs.js)
 * @param {string|null} [params.actorId]
 * @param {string} [params.now]
 * @param {object} [params.deps] test seams; see single-episode.js and youtube-transcript.js
 */
export async function generateSourceEpisode({
  platform: rawPlatform,
  examCode: rawExamCode,
  title: rawTitle,
  sources: rawSources,
  cert: rawCert = {},
  store,
  storage,
  ai,
  env = process.env,
  ttsModel = null,
  actorId = null,
  now = new Date().toISOString(),
  deps = {},
  endsAt = Infinity,
  signal = null,
}) {
  if (signal?.aborted) throw signal.reason || new Error('aborted');
  const parsed = parseSourceEpisodePayload({
    platform: rawPlatform,
    examCode: rawExamCode,
    title: rawTitle,
    sources: rawSources,
    certTitle: rawCert?.title,
    certSlug: rawCert?.slug,
  });
  if (parsed.error) {
    const err = new Error(parsed.error);
    err.code = 'AI_INVALID_SOURCES';
    throw err;
  }
  // From here on only the validated, normalised values exist: the raw
  // arguments are named `raw*` above precisely so nothing below can reach
  // one. A padded exam code (`' AZ-104 '`) validates, and the set id, the
  // document id and the blob path must come from the trimmed value the route
  // and the worker computed — not from the padding.
  const { platform, examCode, title, areaSlug, sources: resolved, cert } = parsed.value;

  // The "area" a source episode stands in for: its slug is the document id
  // and the blob path segment, its name is the title. No weighting — the
  // official guide gives none, and inventing one would be the claim to exam
  // authority the prompt forbids.
  const area = { slug: areaSlug, name: title, weightLabel: '', objectives: [] };
  const certForScript = { examCode, title: cert.title || examCode };
  const writeScript = deps.writeScript || generateEpisodeScript;
  const videos = resolved.filter((source) => source.kind === 'video');

  const report = await draftSingleEpisode({
    platform,
    examCode,
    cert,
    area,
    kind: EPISODE_KIND.source,
    order: SOURCE_EPISODE_ORDER,
    sources: resolved,
    scriptUsageSource: USAGE_SOURCES.listenAndLearnSourceScript,
    // What a video would cost is checked before anything is spent on one.
    prepare: () => (deps.prepareVideos || prepareVideos)({ videos, ai, env, endsAt, signal, deps }),
    write: async ({ prepared, usageOut, recordUsage, checkCredits }) => {
      const transcripts = await prepared.transcribe({ recordUsage });
      // Reading the videos drew on the same ElevenLabs allowance the voices need.
      if (transcripts.length > 0) await checkCredits();
      return writeScript({
        cert: certForScript,
        area,
        usageOut,
        grounding: { sources: resolved, transcripts, ai, generatedAt: now },
      });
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
  return { ...report, sourceCount: resolved.length };
}
