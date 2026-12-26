/**
 * elevenlabs-reading.js — one written text read aloud by one voice, as an MP3
 * in the format every other audio file here has (elevenlabs.js
 * ELEVENLABS_OUTPUT_FORMAT). Used for "Listen to this article"
 * (lib/article-audio, ADR 0056).
 *
 * It asks `POST /v1/text-to-speech/{voice_id}`, not Text to Dialogue: there is
 * one speaker, and the reading model (Eleven v4) takes far longer texts there.
 * A text is still cut into requests of at most MAX_CHARACTERS characters, at a
 * paragraph where possible, because a long request that fails is billed again
 * from the start.
 *
 * SQUARE BRACKETS. Eleven v3 and v4 read `[whispering]` as a stage direction.
 * The caller must hand in text without them; article-audio/spoken-text.js does.
 *
 * The credit check comes first, for the whole text, so a text the account
 * cannot pay for in full spends nothing.
 */
import {
  ElevenLabsSpeechError,
  assertCreditsCover,
  invalidateSubscription,
} from './elevenlabs-account.js';
import { characterCount, chunkTurnsByCharacters } from './elevenlabs-chunks.js';
import { requestAudio } from './elevenlabs-request.js';
import {
  ELEVENLABS_OUTPUT_FORMAT,
  INVALID_VOICE,
  OUTPUT_BITS_PER_SECOND,
} from './elevenlabs.js';
import { isElevenLabsVoiceId } from './elevenlabs-voice-plan.js';
import { readSetting } from './read-setting.js';

/**
 * Characters per request. The API takes up to 10,000 for Eleven v4
 * (elevenlabs.io/pricing/api, read 2026-12-26); 4,000 is about four minutes
 * of speech, which answers well inside a request's lifetime.
 */
export const MAX_CHARACTERS = 4000;

const SPEECH_URL = 'https://api.elevenlabs.io/v1/text-to-speech';

/** The requests a text becomes: whole paragraphs, joined with a blank line. */
export function readingRequests(text) {
  const paragraphs = String(text ?? '')
    .split(/\n{2,}/)
    .map((paragraph) => ({ speaker: 'reader', text: paragraph }));
  // Two characters go between paragraphs, so the limit leaves room for them.
  return chunkTurnsByCharacters(paragraphs, MAX_CHARACTERS - 200)
    .map((chunk) => chunk.map((turn) => turn.text).join('\n\n'))
    .flatMap((part) => (characterCount(part) <= MAX_CHARACTERS ? [part] : part.split('\n\n')));
}

/**
 * @param {object} params
 * @param {string} params.text what to read, ready to be spoken
 * @param {string} params.voiceId an ElevenLabs voice id
 * @param {string} params.model an ElevenLabs speech model
 * @param {(billed: { billedCharacters: number, billedEstimated: boolean }) => Promise<void>} [params.onBilled]
 *   told what was charged, once, whether the reading finished or failed part-way
 * @returns {Promise<{ audio: Buffer, contentType: string, bytes: number, model: string,
 *   estimatedSeconds: number, characters: number, billedCharacters: number,
 *   billedEstimated: boolean, subscription: object }>}
 */
export async function readAloud({
  text,
  voiceId,
  model,
  onBilled = async () => {},
  env = process.env,
  fetchImpl = fetch,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  signal = null,
}) {
  const key = readSetting(env, 'ELEVENLABS_API_KEY');
  if (!key) throw new ElevenLabsSpeechError('ELEVENLABS_API_KEY is not configured');
  if (!isElevenLabsVoiceId(voiceId)) {
    throw new ElevenLabsSpeechError('The chosen voice is not an ElevenLabs voice id. Nothing was sent.', {
      code: INVALID_VOICE,
    });
  }
  const requests = readingRequests(text);
  if (requests.length === 0) throw new ElevenLabsSpeechError('There is no text to read.');

  const characters = requests.reduce((total, part) => total + characterCount(part), 0);
  const subscription = await assertCreditsCover({ key, characters, what: 'this article', fetchImpl, sleep });

  const parts = [];
  let billedCharacters = 0;
  let billedEstimated = false;
  try {
    // One after another: the parts are joined in order, and a burst is the
    // reliable way to meet the account's 429.
    for (const part of requests) {
      const { audio } = await requestAudio({
        url: `${SPEECH_URL}/${voiceId}?output_format=${ELEVENLABS_OUTPUT_FORMAT}`,
        body: { model_id: model, text: part },
        key,
        fetchImpl,
        sleep,
        signal,
        onBilled: (billed) => {
          billedCharacters += billed ?? characterCount(part);
          billedEstimated ||= billed === null;
        },
      });
      parts.push(audio);
    }
  } finally {
    invalidateSubscription(key);
    if (billedCharacters > 0) await onBilled({ billedCharacters, billedEstimated });
  }

  const audio = Buffer.concat(parts);
  return {
    audio,
    contentType: 'audio/mpeg',
    bytes: audio.length,
    model,
    estimatedSeconds: Math.round((audio.length * 8) / OUTPUT_BITS_PER_SECOND),
    characters,
    billedCharacters,
    billedEstimated,
    subscription,
  };
}
