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

/** The server's own refusals carry a code; a 404 with none is a route it does not have. */
function explained(error) {
  if (error?.status !== 404 || error.code) return error;
  return Object.assign(new Error('The server does not have this page yet.'), {
    code: NOT_DEPLOYED,
    cause: error,
  });
}

export const readVault = async () => {
  try {
    return await getJSON(BASE);
  } catch (error) {
    throw explained(error);
  }
};

export const readVaultNote = async (path) =>
  (await getJSON(`${BASE}/note?path=${encodeURIComponent(path)}`)).note;

/** Answers `{ note }`; `note` is null when it was saved but could not be read back. */
export const saveVaultNote = (note) => sendJSON(`${BASE}/note`, 'PUT', note);

export const setVaultSwitches = async (change) =>
  (await sendJSON(`${BASE}/switches`, 'PUT', change)).control;
