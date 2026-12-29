/**
 * bee/api.js — the Bee API's address, the only paths this site reads, and
 * the sentences for its refusals (ADR 0058).
 *
 * THIS IS THE ONLY SOURCE FILE THAT NAMES THE API'S HOST, and it has no
 * imports and sends nothing. The client (client.js) makes the calls, and the
 * Integrations Test button (integrations/connection-probe.js) reads its one
 * URL from here. only-read-calls.test.js holds all three to GET calls on
 * these paths, which matters because a Bee token has no narrower form: the
 * same token can read, change and delete everything in the owner's Bee
 * account.
 */

/** The app setting the token arrives in (a Key Vault reference, infra/functionapp.tf). */
export const TOKEN_SETTING = 'BEE_API_TOKEN';

export const API_BASE = 'https://api.developer.bee.amazon.dev';

/** The lists this site may read, each with GET. A voice note is a "journal" in Bee's API. */
export const CHANGES_PATH = '/v1/changes';
export const VOICE_NOTES_PATH = '/v1/journals';
export const CONVERSATIONS_PATH = '/v1/conversations';
export const ALLOWED_PATHS = Object.freeze([CHANGES_PATH, VOICE_NOTES_PATH, CONVERSATIONS_PATH]);
/** The lists of which one item may be read by its id. */
export const ALLOWED_ITEM_PATHS = Object.freeze([VOICE_NOTES_PATH, CONVERSATIONS_PATH]);

/** The Test button's call: the account's own profile, of which only "it answered" is passed on. */
export const PROBE_URL = `${API_BASE}/v1/me`;

const STATUS_SENTENCES = new Map([
  [401, 'Bee did not accept the token: it is wrong, revoked or expired. Make a new one and paste it on Integrations → Keys'],
  [403, 'Bee refused the token. Make a new one and paste it on Integrations → Keys'],
  [404, 'Bee no longer has that item'],
  [429, 'Bee is limiting how often this site may ask. Wait a while and try again'],
]);

/**
 * The sentence for one HTTP status, written for the owner. Shared with the
 * Test button so the Bee view and the card say the same thing.
 *
 * @param {number|undefined} status - Bee's HTTP status, or undefined when there was no answer
 * @returns {string}
 */
export function sentenceForStatus(status) {
  if (STATUS_SENTENCES.has(status)) return STATUS_SENTENCES.get(status);
  if (!Number.isInteger(status)) return 'Bee could not be reached';
  return status >= 500 ? 'The Bee service failed on its side' : 'Bee refused the request';
}

/** The same for the Test button, or null for a status it has its own words for. */
export const probeSentence = (status) => ([401, 403, 429].includes(status) ? sentenceForStatus(status) : null);

/** Whether an answer to PROBE_URL is Bee's. One that is not JSON arrives as `{ raw }` (integrations/probe-answer.js). */
export const isProfile = (data) =>
  data !== null && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).some((name) => name !== 'raw');
