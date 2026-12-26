/**
 * youtube-transcript.js — the words spoken in a YouTube video, for an episode
 * built from the owner's sources (ADR 0055).
 *
 * Claude writes the scripts and cannot watch a video, so ElevenLabs turns the
 * video into text first (Speech to Text, `source_url`:
 * https://elevenlabs.io/docs/api-reference/speech-to-text/convert, read
 * 2026-12-26). The text goes to the script writer beside the pages, as
 * `{ url, text }`, inside the same fence as any other source.
 *
 * WHAT IS CHECKED BEFORE A SECOND IS PAID FOR:
 *   - the link is a YouTube video with a real id. The address sent on is one
 *     we build from that id, so nothing else in what was typed goes anywhere;
 *   - the task that reads sources is on, and something can run it;
 *   - ElevenLabs and the YouTube Data API have a key here;
 *   - YouTube says how long each video is, and the lengths fit the limits. A
 *     length that cannot be read is a refusal, not a guess.
 *
 * WHAT IT COSTS. Speech to Text is billed by the second of audio, at $0.20 an
 * hour. Three hours an episode is therefore at most $0.60. The row is written
 * as soon as a video has been read, because the money is spent even when the
 * script then fails.
 *
 * THE KEY. A restricted ElevenLabs key needs its Speech to Text permission
 * turned on; the site's key was made without it. That refusal has its own
 * sentence, naming the page where it is changed.
 */
import { featureSource } from '../ai/usage.js';
import { fetchWithTimeout } from '../http/fetch-with-timeout.js';
import { errorCode as failureCode } from '../http/error-response.js';
import {
  API_KEYS_PAGE,
  ElevenLabsSpeechError,
  QUOTA_EXCEEDED,
  isPermissionAnswer,
  isQuotaExceeded,
} from './speech/elevenlabs-account.js';
import { readSetting } from './speech/read-setting.js';
import { readVideoLengths } from './videos.js';

export const SPEECH_TO_TEXT_URL = 'https://api.elevenlabs.io/v1/speech-to-text';
export const SPEECH_TO_TEXT_MODEL = 'scribe_v3';

/** ElevenLabs's price for one hour of audio (its API pricing page, 2026-12-26). */
export const USD_PER_AUDIO_HOUR = 0.2;

/** The longest one video, and all the videos of one episode together, may be. */
export const MAX_VIDEO_SECONDS = 2 * 60 * 60;
export const MAX_EPISODE_VIDEO_SECONDS = 3 * 60 * 60;

/** How long one video may take to come back as text. */
export const TRANSCRIBE_TIMEOUT_MS = 290_000;

/** What the script and the reading aloud need after the last video. */
export const WRITE_AND_READ_MS = 5 * 60 * 1000;

/** The slug the usage row carries beside the task, so this spend can be told apart. */
export const VIDEO_TRANSCRIPT_PRODUCT = 'listen-and-learn:video-transcript';

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** The id in a parsed YouTube address, wherever that kind of address keeps it. */
function idIn(url) {
  const segments = url.pathname.split('/').filter(Boolean);
  if (url.hostname === 'youtu.be') return segments.length === 1 ? segments[0] : '';
  if (url.pathname === '/watch') return url.searchParams.get('v') || '';
  return segments.length === 2 && segments[0] === 'shorts' ? segments[1] : '';
}

/**
 * The eleven-character id of a YouTube video link, or null for anything else:
 * another site, a playlist or channel, a sign-in or a port in the address.
 */
export function youtubeVideoId(value) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return null;
  }
  const plain = /^https?:$/.test(url.protocol) && !url.username && !url.password && !url.port;
  if (!plain || !YOUTUBE_HOSTS.has(url.hostname)) return null;
  const id = idIn(url);
  return VIDEO_ID.test(id) ? id : null;
}

/** The refusal of a source list with a video link that names no video, or null. */
export function videoLinkError(sources) {
  const bad = sources.find((source) => source.kind === 'video' && !youtubeVideoId(source.url));
  return bad
    ? `${bad.url} is not a link to one YouTube video. Open the video on YouTube and copy its address (it ends in an id of eleven letters, digits, - or _).`
    : null;
}

const refusal = (message, code) => new ElevenLabsSpeechError(message, { code });
const minutes = (seconds) => Math.ceil(seconds / 60);

/** The lengths of the videos, refused when one is unknown or they are too long. */
async function checkedLengths(ids, { env, readLengths }) {
  const apiKey = readSetting(env, 'YOUTUBE_API_KEY');
  if (!apiKey) {
    throw refusal(
      'The length of a video is checked before it is turned into text, and YOUTUBE_API_KEY is not set. Add it on Integrations → Keys, or use web pages only.',
      'youtube_not_configured'
    );
  }
  const lengths = await readLengths(ids, { apiKey });
  let total = 0;
  for (const [index, id] of ids.entries()) {
    const seconds = lengths.get(id) || 0;
    if (!seconds) {
      throw refusal(
        `YouTube did not say how long video ${index + 1} is. It may be private, removed, or a live stream. Use another video.`,
        'video_length_unknown'
      );
    }
    if (seconds > MAX_VIDEO_SECONDS) {
      throw refusal(
        `Video ${index + 1} is ${minutes(seconds)} minutes long and the limit is ${MAX_VIDEO_SECONDS / 60}. Use a shorter video.`,
        'video_too_long'
      );
    }
    total += seconds;
  }
  if (total > MAX_EPISODE_VIDEO_SECONDS) {
    throw refusal(
      `These videos are ${minutes(total)} minutes long together and the limit for one episode is ${MAX_EPISODE_VIDEO_SECONDS / 60}. Remove one.`,
      'videos_too_long'
    );
  }
  return lengths;
}

/**
 * Refuse a video the job may not finish: each is paid for, and one read too
 * late leaves no time to write the episode and read it aloud.
 */
function assertTimeFor(index, msLeft) {
  if (msLeft >= TRANSCRIBE_TIMEOUT_MS + WRITE_AND_READ_MS) return;
  throw refusal(
    `The run has too little time left to turn video ${index + 1} into text and still make the episode. Use fewer videos, or shorter ones.`,
    'not_enough_time'
  );
}

/** The sentence for an answer that was not a transcript. */
function answerError(status, body, label) {
  if (isPermissionAnswer(status, body)) {
    return new ElevenLabsSpeechError(
      `The ElevenLabs key is not allowed to turn speech into text. Open ${API_KEYS_PAGE}, edit the key, set Speech to Text to Access and save. Then run this again.`,
      { status, code: 'missing_permissions' }
    );
  }
  if (isQuotaExceeded(status, body)) {
    return new ElevenLabsSpeechError(
      `ElevenLabs has no credits left to turn ${label} into text. Run this again after the allowance resets.`,
      { status, code: QUOTA_EXCEEDED }
    );
  }
  const hint =
    status === 400 || status === 422 ? ' The video may be private, age-restricted or without sound.' : '';
  return new ElevenLabsSpeechError(`ElevenLabs could not turn ${label} into text (HTTP ${status}).${hint}`, { status });
}

/** The text of an answer; one without any is a refusal, because there is nothing to write from. */
function readTranscript(body, label) {
  let answer = null;
  try {
    answer = JSON.parse(body);
  } catch {
    // Read as an answer with no text, below.
  }
  const text = typeof answer?.text === 'string' ? answer.text.trim() : '';
  if (!text) {
    throw new ElevenLabsSpeechError(`ElevenLabs heard no speech in ${label}. Use a video in which someone talks.`, {
      code: 'transcript_empty',
    });
  }
  const seconds = Number(answer.audio_duration_secs);
  return { text, seconds: seconds > 0 ? seconds : null };
}

/** What is asked for: the words only, with no "(laughter)" tags, speakers or per-word times. */
function transcriptForm(id) {
  const form = new FormData();
  form.set('model_id', SPEECH_TO_TEXT_MODEL);
  form.set('source_url', `https://www.youtube.com/watch?v=${id}`);
  form.set('tag_audio_events', 'false');
  form.set('diarize', 'false');
  form.set('timestamps_granularity', 'none');
  return form;
}

/**
 * One video as text.
 *
 * @returns {Promise<{ text: string, seconds: number|null }>}
 */
async function transcribeOne(id, { label, key, fetchImpl, signal }) {
  let status;
  let body;
  try {
    const response = await fetchWithTimeout(fetchImpl, SPEECH_TO_TEXT_URL, {
      method: 'POST',
      headers: { 'xi-api-key': key },
      body: transcriptForm(id),
      signal,
      timeoutMs: TRANSCRIBE_TIMEOUT_MS,
    });
    status = response.status;
    body = await response.text();
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ElevenLabsSpeechError(
      `ElevenLabs could not be reached to turn ${label} into text (${failureCode(err)}). Run this again.`
    );
  }
  if (status < 200 || status > 299) throw answerError(status, body, label);
  return readTranscript(body, label);
}

const usageRow = (seconds) => ({
  provider: 'elevenlabs',
  model: SPEECH_TO_TEXT_MODEL,
  source: featureSource('sourceGrounding'),
  product: VIDEO_TRANSCRIPT_PRODUCT,
  audioSeconds: seconds,
  costUsd: (seconds / 3600) * USD_PER_AUDIO_HOUR,
});

/**
 * Check an episode's videos, and hand back the call that reads them.
 *
 * `transcribe({ recordUsage })` answers `[{ url, text }]`, one for each video
 * source with the url as the owner gave it: the shape the router's
 * `transcripts` takes. A video given twice in two spellings is read once.
 *
 * @param {object} params
 * @param {Array<{ kind: 'video', url: string }>} params.videos
 * @param {{ modelForTask?: Function }} params.ai
 * @param {object} params.env
 * @param {number} [params.endsAt] when the job's time is up, in epoch milliseconds
 * @param {AbortSignal|null} [params.signal]
 * @param {{ readVideoLengths?: Function, fetchImpl?: Function }} [params.deps]
 */
export async function prepareVideos({ videos, ai, env, endsAt = Infinity, signal = null, deps = {} }) {
  if (videos.length === 0) return { transcribe: async () => [] };
  // Throws the router's own refusal when the task is off or nothing can run it.
  await ai.modelForTask?.({ task: 'sourceGrounding' });
  const key = readSetting(env, 'ELEVENLABS_API_KEY');
  if (!key) {
    throw refusal(
      'A video is turned into text by ElevenLabs, and ELEVENLABS_API_KEY is not set. Add it on Integrations → Keys, or use web pages only.',
      'not_configured'
    );
  }
  const ids = [...new Set(videos.map((video) => youtubeVideoId(video.url)))];
  const lengths = await checkedLengths(ids, { env, readLengths: deps.readVideoLengths || readVideoLengths });

  const transcribe = async ({ recordUsage }) => {
    const texts = new Map();
    for (const [index, id] of ids.entries()) {
      assertTimeFor(index, endsAt - (deps.now || Date.now)());
      const read = await transcribeOne(id, {
        label: `video ${index + 1}`,
        key,
        fetchImpl: deps.fetchImpl || fetch,
        signal,
      });
      texts.set(id, read.text);
      await recordUsage([usageRow(read.seconds ?? lengths.get(id))]);
    }
    return videos.map(({ url }) => ({ url, text: texts.get(youtubeVideoId(url)) }));
  };
  return { transcribe };
}
