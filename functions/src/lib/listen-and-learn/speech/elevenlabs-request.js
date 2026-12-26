/**
 * elevenlabs-request.js — one paid ElevenLabs request, its answer read as bytes,
 * retried on 429, 5xx and no answer. Shared by the two-host dialogue
 * (elevenlabs.js), an article read by one voice (elevenlabs-reading.js) and
 * the intro music (intro-music/), so the three cannot come to treat
 * the same refusal differently.
 */
import { errorCode as failureCode } from '../../http/error-response.js';
import { ElevenLabsSpeechError, dialogueRefusal } from './elevenlabs-account.js';

/** Attempts per request. Which statuses are retried is the refusal reader's call. */
const MAX_ATTEMPTS = 3;

/**
 * @param {object} request
 * @param {string} request.url
 * @param {object|FormData} request.body a form is sent as it is, anything else as JSON
 * @param {string} request.key
 * @param {string} [request.accept]
 * @param {(status: number, bodyText: string) => { error: Error, retryable: boolean }} [request.refusal]
 *   what a non-2xx answer means; the dialogue's reading by default
 * @param {Function} request.fetchImpl
 * @param {(ms: number) => Promise<void>} request.sleep
 * @param {AbortSignal|null} [request.signal]
 * @param {(billed: number|null) => void} [request.onBilled] told what ElevenLabs says it billed as soon as it
 *   answers, before the sound is downloaded, so a download that breaks is still counted; null when it did not say,
 *   and null too for a request this side cut off, which may well have been billed
 * @returns {Promise<{ audio: Buffer, billedCharacters: number|null }>}
 *   `billedCharacters` is what ElevenLabs says it billed, or null when it did not say
 */
export async function requestAudio({ refusal = dialogueRefusal, sleep, signal = null, onBilled = () => {}, ...request }) {
  let lastError = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (signal?.aborted) throw signal.reason || new Error('aborted');
    const sent = await post({ ...request, signal });
    if (sent.response?.ok) {
      const billedCharacters = billedBy(sent.response);
      onBilled(billedCharacters);
      return { audio: Buffer.from(await sent.response.arrayBuffer()), billedCharacters };
    }
    if (sent.failure && signal?.aborted) onBilled(null);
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
  // A form carries its own content type, with the boundary only fetch knows.
  const isForm = body instanceof FormData;
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'xi-api-key': key, Accept: accept, ...(isForm ? {} : { 'Content-Type': 'application/json' }) },
      body: isForm ? body : JSON.stringify(body),
      signal,
    });
    return { response };
  } catch (err) {
    const error = new ElevenLabsSpeechError(`Failed to reach ElevenLabs (${failureCode(err?.cause ?? err)}).`);
    return { failure: { error, retryable: true } };
  }
}

/** The characters ElevenLabs says it billed for a 2xx answer, or null. */
function billedBy(response) {
  // `Number(null)` is 0, which would read as "billed nothing"; only a
  // header that is actually present and numeric counts as the API's word.
  const header = response.headers?.get?.('character-cost');
  const billed = header === null || header === undefined || header === '' ? NaN : Number(header);
  return Number.isFinite(billed) ? billed : null;
}
