/**
 * work-bookings/settings.js: the one document this feature keeps,
 * `admin_config/work_bookings`.
 *
 *   readable    enabled, mailbox (the business account's address), names (the
 *               meeting types, as Bookings shows them), clientId, status
 *               (off, connected or signed-out), account, connectedAt
 *   write-only  refreshToken, accessToken, accessExpiresAt, renewedAt,
 *               pending (a sign-in under way), told
 *
 * The tokens are kept the way the owner's Outlook sign-in is, and for the
 * same reasons (outlook-calendar/store.js): in the private database, never in
 * an answer, a log or an audit row, and left out of the yearly archive. No
 * booking is ever kept here or anywhere else.
 */
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { AuthoredError } from '../http/error-response.js';

export const CONTAINER = 'admin_config';
export const DOC_ID = 'work_bookings';
/** The two meeting types that Microsoft puts on every new personal booking page. */
export const FIRST_NAMES = Object.freeze(['30 minutes meeting', '15 minutes meeting']);
export const MAX_NAMES = 20;
export const NAME_MAX = 120;
const TRIES = 4;

/** The part after the @ also names the directory to sign in to, so it is a plain domain name. */
const EMAIL = /^[^\s@<>,;"/?#]{1,64}@([a-z0-9-]+\.)+[a-z]{2,}$/i;
const GUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export class BookingsInputError extends AuthoredError {
  constructor(message) {
    super(message, { code: 'INVALID', status: 400 });
  }
}

export class BookingsBusyError extends AuthoredError {
  constructor() {
    super('This is being changed somewhere else right now. Try again in a moment.', { code: 'CONFLICT', status: 409 });
  }
}

const empty = () => ({
  id: DOC_ID,
  configScope: ADMIN_CONFIG_PARTITION,
  docType: DOC_ID,
  enabled: false,
  mailbox: '',
  names: [...FIRST_NAMES],
  clientId: '',
  status: 'off',
});

/** The fields that sign in, all cleared at once. */
export const SIGNED_OUT = Object.freeze({
  refreshToken: undefined,
  accessToken: undefined,
  accessExpiresAt: undefined,
  renewedAt: undefined,
  pending: undefined,
});

export async function readSettings(store) {
  const doc = await store.readDoc(CONTAINER, DOC_ID, ADMIN_CONFIG_PARTITION);
  return doc ? { ...empty(), ...doc } : empty();
}

function cleanEnabled(value) {
  if (typeof value !== 'boolean') throw new BookingsInputError('enabled is true or false.');
  return value;
}

function cleanMailbox(value) {
  const address = typeof value === 'string' ? value.trim() : '';
  if (address && (address.length > 254 || !EMAIL.test(address))) {
    throw new BookingsInputError('Type one whole email address for the calendar.');
  }
  return address;
}

function cleanClientId(value) {
  const id = typeof value === 'string' ? value.trim() : '';
  if (id && !GUID.test(id)) {
    throw new BookingsInputError('The application id is 32 letters and numbers in five groups, like 00000000-0000-0000-0000-000000000001.');
  }
  return id.toLowerCase();
}

/** The names without blanks or doubles, in the order they were typed. */
function cleanNames(value) {
  if (!Array.isArray(value) || value.some((name) => typeof name !== 'string')) {
    throw new BookingsInputError('names is a list of meeting names.');
  }
  const names = [...new Map(value.map((name) => name.replace(/\s+/g, ' ').trim()).filter(Boolean).map((name) => [name.toLowerCase(), name])).values()];
  if (names.length > MAX_NAMES || names.some((name) => name.length > NAME_MAX)) {
    throw new BookingsInputError(`Up to ${MAX_NAMES} meeting names, each up to ${NAME_MAX} characters.`);
  }
  return names;
}

const CLEAN = Object.freeze({ enabled: cleanEnabled, mailbox: cleanMailbox, clientId: cleanClientId, names: cleanNames });

/** The settings a save names, each checked. */
export function parseSettings(body) {
  const isObject = body !== null && typeof body === 'object' && !Array.isArray(body);
  if (!isObject || Object.keys(body).length === 0 || Object.keys(body).some((key) => !Object.hasOwn(CLEAN, key))) {
    throw new BookingsInputError('Nothing in this save is a setting of the bookings.');
  }
  return Object.fromEntries(Object.entries(body).map(([key, value]) => [key, CLEAN[key](value)]));
}

/** A field set to undefined is taken out of the document. */
const without = (doc) => Object.fromEntries(Object.entries(doc).filter(([, value]) => value !== undefined));

async function write(store, next) {
  const { _etag: etag, ...doc } = without(next);
  if (!etag) return (await store.createDoc(CONTAINER, doc)) ?? doc;
  return store.replaceDocIfMatch(CONTAINER, { ...doc, _etag: etag }, { partitionKey: ADMIN_CONFIG_PARTITION });
}

/**
 * Read the document, let `change` say what is different, and write it only
 * if nobody wrote in between; otherwise start again from what they wrote.
 * `change` may answer null to leave it as it is.
 */
export async function changeSettings(store, change) {
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const current = await readSettings(store);
    const updates = change(current);
    if (!updates) return current;
    try {
      return { ...empty(), ...(await write(store, { ...current, ...updates })) };
    } catch (error) {
      if (!isLostWriteRace(error)) throw error;
    }
  }
  throw new BookingsBusyError();
}

/** Save what the owner typed or switched. */
export function saveSettings(store, settings) {
  return changeSettings(store, (current) => {
    const next = { ...current, ...settings };
    if (current.status === 'connected' && (next.mailbox !== current.mailbox || next.clientId !== current.clientId)) {
      throw new BookingsInputError('Disconnect the business account before you change its address or application id.');
    }
    if (settings.enabled && next.status === 'off') {
      throw new BookingsInputError('Connect your business account before you switch this on.');
    }
    if (next.enabled && next.names.length === 0) {
      throw new BookingsInputError('Type at least one meeting name, or switch this off first.');
    }
    return settings;
  });
}
