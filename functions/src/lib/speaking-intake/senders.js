/**
 * speaking-intake/senders.js — the list of email senders allowed to create
 * speaking records by email (#2163), and how it is stored.
 *
 * ONE DOCUMENT, `admin_config/speaking_email_whitelist`, in the container and
 * partition every other admin setting uses (no new container): read, change,
 * and write back under the ETag of that read, retrying when another save got
 * there first. The list ships EMPTY: no address is written by code, ever. The owner
 * adds every entry from Speaking → Settings.
 *
 * An entry is either one address (`kind: 'email'`) or one domain
 * (`kind: 'domain'`, which allows every address at exactly that domain; a
 * sub-domain is not included, so `example.com` does not allow
 * `mail.example.com`). An entry can be switched off without being removed.
 */
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { AuthoredError } from '../http/error-response.js';
import { isLostWriteRace } from '../cosmos-precondition.js';

const CONTAINER = 'admin_config';
export const SENDERS_DOC_ID = 'speaking_email_whitelist';
export const SENDERS_DOC_TYPE = 'speaking_email_whitelist';

/** More than any real list of senders needs; keeps the document small. */
export const MAX_SENDERS = 200;
export const MAX_NOTE = 200;
export const WRITE_ATTEMPTS = 5;
export const SENDER_KINDS = Object.freeze(['email', 'domain']);

const EMAIL_RE = /^[^\s@<>"(),;:]+@[a-z0-9.-]+\.[a-z0-9-]{2,}$/;
const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;
const ID_RE = /^[A-Za-z0-9-]{1,64}$/;

/** A refusal with its own sentence (#945). */
export class SenderValidationError extends AuthoredError {
  constructor(message) {
    super(message, { code: 'INVALID_SENDER', status: 400 });
  }
}

export class SenderNotFoundError extends AuthoredError {
  constructor() {
    super('That sender is no longer on the list. Reload the page to see the current list.', {
      code: 'SENDER_NOT_FOUND',
      status: 404,
    });
  }
}

export class SenderConflictError extends AuthoredError {
  constructor() {
    super('The sender list changed while this was being saved. Nothing was lost; try again.', {
      code: 'SENDERS_CONFLICT',
      status: 409,
    });
  }
}

const fail = (message) => {
  throw new SenderValidationError(message);
};

/** An address in lower case, or '' when it is not one. Takes `Name <addr>` too. */
export function normalizeEmail(value) {
  if (typeof value !== 'string') return '';
  const angle = value.match(/<([^<>]+)>\s*$/);
  const address = (angle ? angle[1] : value).trim().toLowerCase();
  return address.length <= 254 && EMAIL_RE.test(address) ? address : '';
}

/** A domain in lower case without a leading `@`, or '' when it is not one. */
export function normalizeDomain(value) {
  if (typeof value !== 'string') return '';
  const domain = value.trim().toLowerCase().replace(/^@/, '').replace(/\.$/, '');
  return DOMAIN_RE.test(domain) ? domain : '';
}

export const isSenderId = (value) => typeof value === 'string' && ID_RE.test(value);

function cleanNote(value) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') fail('The note must be text.');
  const note = value.trim();
  if (note.length > MAX_NOTE) fail(`The note must be at most ${MAX_NOTE} characters.`);
  return note;
}

/** The body of an add, checked: `{ kind, value, note }`. */
export function parseCreateBody(body) {
  const unknown = Object.keys(body).filter((key) => !['kind', 'value', 'note'].includes(key));
  if (unknown.length) fail('The request names a field a sender does not have.');
  if (!SENDER_KINDS.includes(body.kind)) fail('Choose whether this is one email address or a whole domain.');
  const value = body.kind === 'email' ? normalizeEmail(body.value) : normalizeDomain(body.value);
  if (!value) {
    fail(body.kind === 'email' ? 'That is not an email address.' : 'That is not a domain, such as example.com.');
  }
  return { kind: body.kind, value, note: cleanNote(body.note) };
}

/** The body of a change, checked: `{ note?, enabled? }` with at least one. */
export function parsePatchBody(body) {
  const unknown = Object.keys(body).filter((key) => !['note', 'enabled'].includes(key));
  if (unknown.length) fail('The request names a field a sender does not have.');
  const patch = {};
  if (body.note !== undefined) patch.note = cleanNote(body.note);
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') fail('On or off must be true or false.');
    patch.enabled = body.enabled;
  }
  if (Object.keys(patch).length === 0) fail('Nothing to change.');
  return patch;
}

const isRecord = (row) => Boolean(row) && typeof row === 'object';
const isEntry = (row) =>
  isRecord(row) && isSenderId(row.id) && SENDER_KINDS.includes(row.kind) && typeof row.value === 'string';

/** The stored list, with anything that is not an entry left out. */
export function readSenders(doc) {
  return Array.isArray(doc?.senders) ? doc.senders.filter(isEntry) : [];
}

/** What the browser is sent for one entry. */
export const presentSender = (row) => ({
  id: row.id,
  kind: row.kind,
  value: row.value,
  note: typeof row.note === 'string' ? row.note : '',
  enabled: row.enabled !== false,
  addedAt: row.addedAt ?? null,
  updatedAt: row.updatedAt ?? null,
});

/**
 * Whether `from` is allowed: an enabled entry names the address, or the
 * exact domain after its `@`. False for anything that is not an address.
 */
export function isAllowedSender(senders, from) {
  const address = normalizeEmail(from);
  if (!address) return false;
  const domain = address.slice(address.lastIndexOf('@') + 1);
  return senders.some(
    (row) =>
      row.enabled !== false &&
      ((row.kind === 'email' && row.value === address) || (row.kind === 'domain' && row.value === domain))
  );
}

/** Whether receipts are on: only a stored `true` is on. */
export const readSendReceipts = (doc) => doc?.sendReceipts === true;

/** The stored list. */
export async function readSenderList(store) {
  return readSenders(await store.readDoc(CONTAINER, SENDERS_DOC_ID, ADMIN_CONFIG_PARTITION));
}

/** The stored list and the receipt switch, from one read. */
export async function readIntakeConfig(store) {
  const doc = await store.readDoc(CONTAINER, SENDERS_DOC_ID, ADMIN_CONFIG_PARTITION);
  return { senders: readSenders(doc), sendReceipts: readSendReceipts(doc) };
}

/** The body of a settings change, checked: `{ sendReceipts }`. */
export function parseSettingsBody(body) {
  const unknown = Object.keys(body).filter((key) => key !== 'sendReceipts');
  if (unknown.length) fail('The request names a setting the email intake does not have.');
  if (typeof body.sendReceipts !== 'boolean') fail('Receipts on or off must be true or false.');
  return { sendReceipts: body.sendReceipts };
}

/**
 * Apply `change(senders, settings)` → `{ senders, result, settings?, write? }`
 * to the stored list and write it under the ETag it was read at; a lost race reads again and
 * applies the change again. `change` must be pure for that reason, and may
 * throw an AuthoredError to refuse, which writes nothing. A change that
 * returns `write: false` (nothing to change) writes nothing either.
 */
export async function changeSenders(store, change, { now = () => new Date() } = {}) {
  for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt += 1) {
    const stored = await store.readDoc(CONTAINER, SENDERS_DOC_ID, ADMIN_CONFIG_PARTITION);
    const settings = { sendReceipts: readSendReceipts(stored) };
    const outcome = change(readSenders(stored), settings);
    // A change that leaves the list and the settings as they were writes nothing.
    if (outcome.write === false) return outcome;
    const doc = {
      id: SENDERS_DOC_ID,
      configScope: ADMIN_CONFIG_PARTITION,
      docType: SENDERS_DOC_TYPE,
      senders: outcome.senders,
      // Kept on every write; changed only when the change returns settings.
      sendReceipts: (outcome.settings ?? settings).sendReceipts === true,
      updatedAt: now().toISOString(),
    };
    try {
      if (stored) {
        await store.replaceDocIfMatch(CONTAINER, { ...doc, _etag: stored._etag }, { partitionKey: ADMIN_CONFIG_PARTITION });
      } else {
        await store.createDoc(CONTAINER, doc);
      }
      return outcome;
    } catch (error) {
      if (!isLostWriteRace(error)) throw error;
    }
  }
  throw new SenderConflictError();
}
