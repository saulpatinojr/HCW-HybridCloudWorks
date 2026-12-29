/**
 * The Agent vault page's calls (ADR 0057): the owner-only routes under
 * `cms/agent-notes`. The server reads the notes live from the lab host with a
 * key that never reaches the browser.
 *
 *   readVault()                  GET  the switches, what was written or refused, both Now notes, every path
 *   readVaultNote(path)          GET  one note
 *   saveVaultNote(note)          PUT  { path, body, version }; From Owner/ only, version null for a new note
 *   setVaultSwitches(change)     PUT  { agent, paused?, writes? }
 */
import { getJSON, sendJSON } from '@/lib/api';

const BASE = 'cms/agent-notes';

/** The code the API answers with while the site has no key for the notes. */
export const NOT_CONFIGURED = 'AGENT_NOTES_NOT_CONFIGURED';

/** The code for a server from before these routes: the website goes live first. */
export const NOT_DEPLOYED = 'AGENT_NOTES_NOT_DEPLOYED';

/** The code for a save nobody can vouch for: the lab host, or the server, never answered. */
const NOT_CONFIRMED = 'SAVE_NOT_CONFIRMED';

export const isUnconfirmed = (error) => error?.code === NOT_CONFIRMED;

const coded = (message, code, cause) => Object.assign(new Error(message), { code, cause });

/** The request went out and no answer came: the browser gave up waiting, or the line dropped. */
const unanswered = (error) =>
  !error?.status && (error instanceof TypeError || /timed out after/.test(error?.message));

/** The server's own refusals carry a code; a 404 with none is a route it does not have. */
async function ask(call, noAnswer) {
  try {
    return await call();
  } catch (error) {
    if (error?.status === 404 && !error.code) {
      throw coded('The server does not have this page yet.', NOT_DEPLOYED, error);
    }
    if (unanswered(error)) throw coded(noAnswer.message, noAnswer.code, error);
    throw error;
  }
}

const READ_UNANSWERED = { message: 'The server did not answer in time.' };
const SAVE_UNANSWERED = {
  message: 'The server did not answer in time, so it may or may not be saved.',
  code: NOT_CONFIRMED,
};

export const readVault = () => ask(() => getJSON(BASE), READ_UNANSWERED);

export const readVaultNote = async (path) =>
  (await ask(() => getJSON(`${BASE}/note?path=${encodeURIComponent(path)}`), READ_UNANSWERED)).note;

/** Answers `{ note }`; `note` is null when it was saved but could not be read back. */
export const saveVaultNote = (note) =>
  ask(() => sendJSON(`${BASE}/note`, 'PUT', note), SAVE_UNANSWERED);

export const setVaultSwitches = async (change) =>
  (await ask(() => sendJSON(`${BASE}/switches`, 'PUT', change), SAVE_UNANSWERED)).control;
