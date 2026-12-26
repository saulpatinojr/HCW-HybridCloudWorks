/**
 * elevenlabs-request.js — one ElevenLabs request that answers with audio,
 * retried on 429, 5xx and no answer. Shared by the two-host dialogue
 * (elevenlabs.js), an article read by one voice (elevenlabs-reading.js) and
 * the intro music (intro-music/compose.js), so the three cannot come to treat
 * the same refusal differently.
 */
import { errorCode as failureCode } from '../../http/error-response.js';
import { ElevenLabsSpeechError, dialogueRefusal } from './elevenlabs-account.js';

/** Attempts per request. Which statuses are retried is the refusal reader's call. */
const MAX_ATTEMPTS = 3;

/**
 * @param {object} request
 * @param {string} request.url
 * @param {object} request.body sent as JSON
 * @param {string} request.key
 * @param {string} [request.accept]
 * @param {(status: number, bodyText: string) => { error: Error, retryable: boolean }} [request.refusal]
 *   what a non-2xx answer means; the dialogue's reading by default
 * @param {Function} request.fetchImpl
 * @param {(ms: number) => Promise<void>} request.sleep
 * @param {AbortSignal|null} [request.signal]
 * @returns {Promise<{ audio: Buffer, billedCharacters: number|null }>}
 *   `billedCharacters` is what ElevenLabs says it billed, or null when it did not say
 */
export async function requestAudio({ refusal = dialogueRefusal, sleep, signal = null, ...request }) {
  let lastError = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (signal?.aborted) throw signal.reason || new Error('aborted');
    const sent = await post({ ...request, signal });
    if (sent.response?.ok) return readAudio(sent.response);
    const failure =
      sent.failure ?? refusal(sent.response.status, await sent.response.text().catch(() => ''));
    lastError = failure.error;
    if (!failure.retryable || attempt === MAX_ATTEMPTS) throw lastError;
    await sleep(attempt * 500);
  }
  throw lastError;
}

/** `{ response }`, or a retryable `{ failure }` when ElevenLabs could not be reached. */
async function post({ url, body, key, accept = 'audio/mpeg', fetchImpl, signal }) {
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: accept },
      body: JSON.stringify(body),
      signal,
    });
    return { response };
  } catch (err) {
    const error = new ElevenLabsSpeechError(`Failed to reach ElevenLabs (${failureCode(err?.cause ?? err)}).`);
    return { failure: { error, retryable: true } };
  }
}

/** The audio of a 2xx answer, and the characters ElevenLabs says it billed. */
async function readAudio(response) {
  const audio = Buffer.from(await response.arrayBuffer());
  // `Number(null)` is 0, which would read as "billed nothing"; only a
  // header that is actually present and numeric counts as the API's word.
  const header = response.headers?.get?.('character-cost');
  const billed = header === null || header === undefined || header === '' ? NaN : Number(header);
  return { audio, billedCharacters: Number.isFinite(billed) ? billed : null };
}
