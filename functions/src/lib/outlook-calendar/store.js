/**
 * outlook-calendar/store.js: the one document this feature keeps,
 * `admin_config/outlook_calendar`.
 *
 *   readable    clientId, send, invite, account, calendarId, status,
 *               connectedAt, last { at, count, error }, waiting's code and
 *               address while a sign-in is under way
 *   write-only  refreshToken, accessToken, accessExpiresAt, deviceCode
 *
 * The tokens are the same kind of value, kept the same way, as the sign-ins
 * of the AI tool servers (ai/mcp-oauth.js): in the private database, never
 * in an answer, a log or an audit row, and left out of the yearly archive
 * (backup/archive-classification-admin.js). Key Vault cannot hold them,
 * because this app may only write to it (secret-vault.js), and a value that
 * renews itself every hour has to be read back.
 */
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { AuthoredError } from '../http/error-response.js';
import { SEND_ALL } from './blocks.js';
import { NO_INVITE } from './invites.js';

export const CONTAINER = 'admin_config';
export const DOC_ID = 'outlook_calendar';
const TRIES = 4;

export class OutlookBusyError extends AuthoredError {
  constructor() {
    super('This is being changed somewhere else right now. Try again in a moment.', { code: 'CONFLICT', status: 409 });
  }
}

const empty = () => ({
  id: DOC_ID,
  configScope: ADMIN_CONFIG_PARTITION,
  docType: DOC_ID,
  status: 'off',
  clientId: '',
  send: { ...SEND_ALL },
  invite: { ...NO_INVITE },
});

export async function readConnection(store) {
  const doc = await store.readDoc(CONTAINER, DOC_ID, ADMIN_CONFIG_PARTITION);
  return doc ? { ...empty(), ...doc } : empty();
}

/** A field set to undefined is taken out of the document. */
const without = (doc) => Object.fromEntries(Object.entries(doc).filter(([, value]) => value !== undefined));

async function write(store, current, next) {
  const { _etag: etag, ...doc } = without(next);
  if (!etag) return (await store.createDoc(CONTAINER, doc)) ?? doc;
  return store.replaceDocIfMatch(CONTAINER, { ...doc, _etag: current._etag }, { partitionKey: ADMIN_CONFIG_PARTITION });
}

/**
 * Read the document, let `change` say what is different, and write it only
 * if nobody wrote in between; otherwise start again from what they wrote.
 * `change` may answer null to leave it as it is.
 *
 * @returns {Promise<object>} the document as it now stands
 */
export async function changeConnection(store, change) {
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const current = await readConnection(store);
    const updates = change(current);
    if (!updates) return current;
    try {
      return { ...empty(), ...(await write(store, current, { ...current, ...updates })) };
    } catch (error) {
      if (!isLostWriteRace(error)) throw error;
    }
  }
  throw new OutlookBusyError();
}

/** The fields that sign in, all cleared at once. */
export const SIGNED_OUT = Object.freeze({
  refreshToken: undefined,
  accessToken: undefined,
  accessExpiresAt: undefined,
  deviceCode: undefined,
  waiting: undefined,
});
