/**
 * work-bookings/settings.js: the one document this feature keeps,
 * `admin_config/work_bookings`.
 *
 *   enabled   whether the Calendar reads the bookings
 *   mailbox   the address whose calendar Microsoft Bookings writes to
 *   names     the names of the owner's meeting types, as Bookings shows them
 *
 * No password, key or token: the site signs in to Microsoft as itself
 * (microsoft.js). No booking is ever kept here or anywhere else.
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

const EMAIL = /^[^\s@<>,;"/?#]{1,64}@[^\s@<>,;"/?#]+\.[^\s@<>,;"/?#]{2,}$/;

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

const CLEAN = Object.freeze({ enabled: cleanEnabled, mailbox: cleanMailbox, names: cleanNames });

/** The settings a save names, each checked. */
export function parseSettings(body) {
  const isObject = body !== null && typeof body === 'object' && !Array.isArray(body);
  if (!isObject || Object.keys(body).length === 0 || Object.keys(body).some((key) => !Object.hasOwn(CLEAN, key))) {
    throw new BookingsInputError('Nothing in this save is a setting of the bookings.');
  }
  return Object.fromEntries(Object.entries(body).map(([key, value]) => [key, CLEAN[key](value)]));
}

/** Whether the settings say enough to read a calendar and know a booking on it. */
export const isComplete = ({ mailbox, names }) => Boolean(mailbox) && names.length > 0;

async function write(store, current, next) {
  const { _etag: etag, ...doc } = next;
  if (!current._etag) return (await store.createDoc(CONTAINER, doc)) ?? doc;
  return store.replaceDocIfMatch(CONTAINER, { ...doc, _etag: etag }, { partitionKey: ADMIN_CONFIG_PARTITION });
}

/** Save `settings` over what is stored now; written again from a fresh read when somebody else wrote first. */
export async function saveSettings(store, settings) {
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const current = await readSettings(store);
    const next = { ...current, ...settings };
    if (next.enabled && !isComplete(next)) {
      throw new BookingsInputError('Type the calendar’s address and at least one meeting name before you switch this on.');
    }
    try {
      return { ...empty(), ...(await write(store, current, next)) };
    } catch (error) {
      if (!isLostWriteRace(error)) throw error;
    }
  }
  throw new BookingsBusyError();
}
