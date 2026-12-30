/**
 * cert-tracker/fields.js: how a request body is checked into a Cert Tracker
 * record (#2436, design section 1).
 *
 * Every stored field is built here from a checked value; no field name comes
 * from the request, and a name this file does not know is refused, so a
 * voucher code cannot be saved under another name.
 *
 * THERE IS NO FIELD FOR A VOUCHER CODE (owner decision 3, 2026-12-28). A
 * voucher keeps only a pointer to where its code already is: the mailbox and
 * folder, or the vendor's portal. As a second guard, a voucher's label, hint
 * and folder, and a study spark, are refused when they hold text shaped like
 * a code.
 *
 * SERVER-KEPT FIELDS. `attempts`, `transition`, `previousId` and the study
 * sparks are written only by their own routes. A save may send them back as
 * they are stored (or leave them out); a save that would change them is
 * refused, with a sentence naming the action that does. Each voucher's
 * `portalCheckedAt` is written only by **Checked today**: whatever a save
 * sends for it is replaced by the stored value.
 *
 * A refusal names the field and the rule, never the value sent.
 */
import { AuthoredError } from '../http/error-response.js';
import {
  ACTION_STATUSES,
  CONTENT_HOOKS,
  KINDS,
  LIMITS,
  OBTAINED_VIA,
  RECORD_DATE_FIELDS,
  SAVE_TRANSITIONS,
  SOURCE_KINDS,
  START_STATUSES,
  STATUSES,
  VOUCHER_STATUSES,
} from './lists.js';

export class TrackerValidationError extends AuthoredError {
  constructor(message) {
    super(message, { code: 'INVALID', status: 400 });
  }
}

const fail = (message) => {
  throw new TrackerValidationError(message);
};

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const missing = (value) => value === undefined || value === null || value === '';
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const CODE_MESSAGE = (label) =>
  `${label} looks like a voucher code. Codes stay in the email or portal; write where to find it instead.`;

/** Twelve or more letters, digits and dashes in a row, with a digit among them. */
const codeRun = (text) =>
  (text.match(/[A-Za-z0-9-]+/g) || []).some((run) => run.replaceAll('-', '').length >= 12 && /\d/.test(run));

/**
 * Whether text holds something shaped like a voucher code: twelve or more
 * letters, digits and dashes in a row with a digit among them (the same rule
 * the exam-voucher stopgap on the Certifications page uses). The digit is
 * required so that an ordinary long word ("Certifications") passes; so a code
 * of letters alone, or one split by dots or underscores, is not caught, and
 * the field list stays the real guard.
 *
 * A web address is let through, because a portal's page is a good place to
 * name, but only its host and path: an address with anything after `?` or
 * `#` (where a redemption link carries its code) counts as code-shaped, and
 * so does a code-shaped run in its host or path.
 */
export function looksLikeVoucherCode(text) {
  return String(text ?? '')
    .split(/\s+/)
    .some((word) => {
      if (!/^https?:\/\//i.test(word)) return codeRun(word);
      if (/[?#]/.test(word)) return true;
      const rest = word.replace(/^https?:\/\//i, '');
      // Only whole path segments and host labels are read, so a long page name with no digit passes.
      return rest.split(/[/.]/).some((part) => codeRun(part) && !/[a-z]{4,}-[a-z]/i.test(part));
    });
}

function onlyKnown(value, allowed, label) {
  if (!isObject(value)) fail(`${label} must be a set of fields.`);
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length) fail(`${label} names a field this page does not know, so nothing was saved.`);
}

/** Text, trimmed, at most `max` characters; '' when missing. */
function textOf(value, label, max, { required = false } = {}) {
  if (missing(value)) {
    if (required) fail(`${label} is required.`);
    return '';
  }
  if (typeof value !== 'string') fail(`${label} must be text.`);
  const text = value.replace(/\r\n/g, '\n').trim();
  if (required && !text) fail(`${label} is required.`);
  if (text.length > max) fail(`${label} is longer than ${max} characters.`);
  return text;
}

/** Text a person might paste a code into. */
function guardedText(value, label, max, options) {
  const text = textOf(value, label, max, options);
  if (looksLikeVoucherCode(text)) fail(CODE_MESSAGE(label));
  return text;
}

function oneOf(value, label, allowed, { fallback } = {}) {
  if (missing(value) && fallback !== undefined) return fallback;
  if (!allowed.includes(value)) fail(`${label} must be one of: ${allowed.join(', ')}.`);
  return value;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar day written YYYY-MM-DD. */
export function isDay(value) {
  if (typeof value !== 'string') return false;
  const m = DAY.exec(value);
  if (!m) return false;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return date.toISOString().slice(0, 10) === value;
}

/** A calendar day, or null when missing. */
function dayOf(value, label, { required = false } = {}) {
  if (missing(value)) {
    if (required) fail(`${label} is required.`);
    return null;
  }
  if (!isDay(value)) fail(`${label} must be a calendar day written YYYY-MM-DD.`);
  return value;
}

/** The day `days` after `day` (both YYYY-MM-DD). */
export function addDays(day, days) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** An https:// address, or '' when missing. */
function httpsUrl(value, label) {
  const text = textOf(value, label, LIMITS.url);
  if (!text) return '';
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    fail(`${label} must be a whole web address starting with https://.`);
  }
  if (parsed.protocol !== 'https:') fail(`${label} must be a whole web address starting with https://.`);
  if (parsed.username || parsed.password) fail(`${label} must not carry a user name or password.`);
  return parsed.toString();
}

const NOTION_HOSTS = ['notion.so', 'notion.site'];

/** A link to a Notion page: https, on notion.so or notion.site (or a workspace's subdomain of either). */
function notionUrl(value) {
  const href = httpsUrl(value, 'Notion link');
  if (!href) return '';
  const host = new URL(href).hostname.toLowerCase();
  if (!NOTION_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
    fail('Notion link must be a page on notion.so or notion.site.');
  }
  return href;
}

/**
 * A portal's sign-in page. Nothing after `?` or `#` is kept, because that is
 * where a code or a token would ride in a link.
 */
function portalUrl(value) {
  const href = httpsUrl(value, 'Portal link');
  if (!href) return '';
  const parsed = new URL(href);
  if (parsed.search || parsed.hash) {
    fail("Portal link must be the portal's sign-in page with nothing after ? or #, so no code or token is stored.");
  }
  return href;
}

const REF = /^[A-Za-z0-9][A-Za-z0-9_.:-]*$/;

/** An id of a record on another Page (a reference only), or '' when missing. */
function refOf(value, label) {
  const text = textOf(value, label, LIMITS.ref);
  if (text && !REF.test(text)) fail(`${label} must be an id of letters, digits, dots, dashes, colons and underscores.`);
  return text;
}

function listOf(value, label, max) {
  if (missing(value)) return [];
  if (!Array.isArray(value)) fail(`${label} must be a list.`);
  if (value.length > max) fail(`${label} holds more than ${max} items.`);
  return value;
}

// ── the source pointer ────────────────────────────────────────────────────

const SOURCE_FIELDS = Object.freeze(['kind', 'mailbox', 'folder', 'portal', 'portalUrl', 'hint']);

function sourceOf(value, label) {
  if (missing(value)) fail(`${label}: where to find it is required.`);
  onlyKnown(value, SOURCE_FIELDS, `${label} source`);
  const source = {
    kind: oneOf(value.kind, `${label} source kind`, SOURCE_KINDS),
    mailbox: textOf(value.mailbox, `${label} mailbox`, LIMITS.mailbox),
    folder: guardedText(value.folder, `${label} folder`, LIMITS.folder),
    portal: textOf(value.portal, `${label} portal`, LIMITS.portal),
    portalUrl: portalUrl(value.portalUrl),
    hint: guardedText(value.hint, `${label} hint`, LIMITS.hint),
  };
  if (source.kind === 'mailbox' && !source.mailbox && !source.folder) {
    fail(`${label}: name the mailbox or the folder it is filed in.`);
  }
  if (source.kind === 'vendor-portal' && !source.portal && !source.portalUrl) {
    fail(`${label}: name the vendor portal or give its sign-in page.`);
  }
  return source;
}

// ── vouchers ──────────────────────────────────────────────────────────────

const VOUCHER_FIELDS = Object.freeze([
  'id',
  'label',
  'obtainedVia',
  'source',
  'bookingDeadline',
  'expires',
  'portalCheckDate',
  'portalCheckedAt',
  'status',
]);

/** A voucher id this code made: `v_` and a UUID. */
export const VOUCHER_ID = /^v_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The vouchers of a save. An entry with an id must be one already on the
 * record; an entry without one is new and gets an id made here. A voucher an
 * attempt names cannot be removed (mark it used instead).
 */
function vouchersOf(value, { stored = [], attempts = [], uuid }) {
  const list = listOf(value, 'Vouchers', LIMITS.vouchers);
  const byId = new Map(stored.map((v) => [v.id, v]));
  const seen = new Set();
  const out = list.map((entry, i) => {
    const label = `Voucher ${i + 1}`;
    onlyKnown(entry, VOUCHER_FIELDS, label);
    let id;
    if (missing(entry.id)) {
      id = `v_${uuid()}`;
    } else {
      if (typeof entry.id !== 'string' || !byId.has(entry.id)) {
        fail(`${label} is not on this record any more. Reload the record and try again.`);
      }
      if (seen.has(entry.id)) fail(`${label} appears twice.`);
      id = entry.id;
    }
    seen.add(id);
    const voucher = {
      id,
      label: guardedText(entry.label, `${label} label`, LIMITS.voucherLabel),
      obtainedVia: oneOf(entry.obtainedVia, `${label} how it was obtained`, OBTAINED_VIA),
      source: sourceOf(entry.source, label),
      bookingDeadline: dayOf(entry.bookingDeadline, `${label} book-by day`),
      expires: dayOf(entry.expires, `${label} expiry`),
      portalCheckDate: dayOf(entry.portalCheckDate, `${label} portal check day`),
      // Kept from the stored voucher: only **Checked today** writes it.
      portalCheckedAt: byId.get(id)?.portalCheckedAt ?? null,
      status: oneOf(entry.status, `${label} status`, VOUCHER_STATUSES, { fallback: 'live' }),
    };
    if (voucher.bookingDeadline && voucher.expires && voucher.bookingDeadline > voucher.expires) {
      fail(`${label}: the book-by day must be on or before its expiry.`);
    }
    if (voucher.status === 'live' && !voucher.bookingDeadline && !voucher.expires && !voucher.portalCheckDate) {
      fail(`${label} has no book-by day and no expiry, so it needs a day to check the portal.`);
    }
    return voucher;
  });
  const kept = new Set(out.map((v) => v.id));
  for (const attempt of attempts) {
    if (attempt?.voucherId && byId.has(attempt.voucherId) && !kept.has(attempt.voucherId)) {
      fail('A voucher used on an exam attempt cannot be removed. Mark it used instead.');
    }
  }
  return out;
}

// ── the record's own dates, study and content ticks ────────────────────────

function datesOf(value) {
  if (missing(value)) return Object.fromEntries(RECORD_DATE_FIELDS.map((f) => [f, null]));
  onlyKnown(value, RECORD_DATE_FIELDS, 'Dates');
  return {
    courseAccessExpiry: dayOf(value.courseAccessExpiry, 'Course access end'),
    examDate: dayOf(value.examDate, 'Exam day'),
  };
}

const STUDY_FIELDS = Object.freeze(['targetDate', 'lastStudiedAt', 'domains', 'resources', 'sparks']);
const RESOURCE_FIELDS = Object.freeze(['label', 'url']);

function studyOf(value, { storedSparks }) {
  const v = missing(value) ? {} : value;
  onlyKnown(v, STUDY_FIELDS, 'Study plan');
  if (v.sparks !== undefined && !same(v.sparks, storedSparks)) {
    fail('Study sparks are added and removed one at a time with their own buttons, so nothing was saved.');
  }
  const domains = listOf(v.domains, 'Topic tags', LIMITS.domains)
    .map((d, i) => textOf(d, `Topic tag ${i + 1}`, LIMITS.domain))
    .filter(Boolean);
  const resources = listOf(v.resources, 'Study resources', LIMITS.resources)
    .map((r, i) => {
      const label = `Study resource ${i + 1}`;
      onlyKnown(r, RESOURCE_FIELDS, label);
      const out = { label: textOf(r.label, `${label} label`, LIMITS.resourceLabel), url: httpsUrl(r.url, `${label} link`) };
      if (!out.label && !out.url) return null;
      if (!out.url) fail(`${label} needs a link.`);
      return out;
    })
    .filter(Boolean);
  return {
    targetDate: dayOf(v.targetDate, 'Target day'),
    lastStudiedAt: dayOf(v.lastStudiedAt, 'Last studied'),
    domains: [...new Set(domains)],
    resources,
    sparks: storedSparks,
  };
}

const HOOK_FIELDS = Object.freeze(['done', 'note']);

function contentHooksOf(value) {
  const v = missing(value) ? {} : value;
  onlyKnown(v, CONTENT_HOOKS, 'Content ticks');
  const out = {};
  for (const hook of CONTENT_HOOKS) {
    const entry = missing(v[hook]) ? {} : v[hook];
    onlyKnown(entry, HOOK_FIELDS, `Content tick ${hook}`);
    if (entry.done !== undefined && typeof entry.done !== 'boolean') fail(`Content tick ${hook} must be ticked or not.`);
    out[hook] = { done: entry.done === true, note: textOf(entry.note, `Content tick ${hook} note`, LIMITS.hookNote) };
  }
  return out;
}

// ── sparks (their own route) ──────────────────────────────────────────────

const SPARK_FIELDS = Object.freeze(['day', 'text', 'minutes', 'brainNoteRef']);

/** One new study spark from its route's body; the id is made here. */
export function validateSpark(input, { uuid, today }) {
  onlyKnown(input, SPARK_FIELDS, 'The spark');
  let minutes = null;
  if (!missing(input.minutes)) {
    const n = typeof input.minutes === 'number' ? input.minutes : NaN;
    if (!Number.isInteger(n) || n < 1 || n > LIMITS.sparkMinutes) {
      fail(`Minutes must be a whole number from 1 to ${LIMITS.sparkMinutes}.`);
    }
    minutes = n;
  }
  const day = dayOf(input.day, 'Spark day') ?? today;
  if (day > today) fail('A spark cannot be dated after today.');
  return {
    id: `s_${uuid()}`,
    day,
    text: guardedText(input.text, 'The spark', LIMITS.sparkText, { required: true }),
    minutes,
    brainNoteRef: refOf(input.brainNoteRef, 'Second Brain note') || null,
  };
}

// ── the whole record ──────────────────────────────────────────────────────

/** The fields a save may send. Anything else is refused by name-less sentence. */
export const EDITABLE_FIELDS = Object.freeze([
  'kind',
  'name',
  'vendor',
  'examCode',
  'notionUrl',
  'vouchers',
  'dates',
  'status',
  'study',
  'contentHooks',
  'ambassadorProgramId',
  'certificationId',
  'notes',
]);

/** Written only by their own routes; a save may send them back unchanged. */
export const SERVER_KEPT_FIELDS = Object.freeze(['attempts', 'transition', 'previousId']);

const SERVER_KEPT_MESSAGE = {
  attempts: 'Exam attempts are added only by Mark as passed and Record a fail, so nothing was saved.',
  transition: 'The pass transition is written only by Mark as passed, so nothing was saved.',
  previousId: 'The record a renewal came from is set only by Mark as passed, so nothing was saved.',
};

/** The status a save asks for, checked against the lifecycle. */
export function checkStatus({ from, to, kind, examDate }) {
  if (from === null) {
    if (ACTION_STATUSES[to]) fail(`A new record cannot start as ${to}. Use ${ACTION_STATUSES[to]} once it is scheduled.`);
    if (!START_STATUSES.includes(to)) fail(`A new record starts as one of: ${START_STATUSES.join(', ')}.`);
  } else if (from !== to) {
    if (ACTION_STATUSES[to]) fail(`Status ${to} is set only by ${ACTION_STATUSES[to]}, so nothing was saved.`);
    const allowed = SAVE_TRANSITIONS[from] ?? [];
    if (!allowed.includes(to)) {
      fail(
        allowed.length
          ? `A record that is ${from} can move only to: ${allowed.join(', ')}.`
          : `A record that is ${from} is closed and its status cannot change.`
      );
    }
  }
  if (to === 'scheduled' && !examDate) fail('A scheduled record needs its exam day.');
  if (!KINDS.includes(kind)) fail(`Kind must be one of: ${KINDS.join(', ')}.`);
}

/**
 * The fields of a create (`current` null) or a save, checked and tidied.
 * Returns the editable fields to store; the server-kept ones are the
 * caller's to carry over from `current`.
 *
 * @param {object} input the request's `fields`
 * @param {{ current?: object|null, uuid: () => string }} options
 */
export function validateFields(input, { current = null, uuid }) {
  if (!isObject(input)) fail('fields must be a set of fields.');
  const unknown = Object.keys(input).filter((k) => !EDITABLE_FIELDS.includes(k) && !SERVER_KEPT_FIELDS.includes(k));
  if (unknown.length) fail('The save names a field this page does not know, so nothing was saved.');
  for (const name of SERVER_KEPT_FIELDS) {
    if (input[name] === undefined) continue;
    const stored = current?.[name] ?? (name === 'attempts' ? [] : null);
    if (!same(input[name], stored)) fail(SERVER_KEPT_MESSAGE[name]);
  }

  const kind = oneOf(input.kind, 'Kind', KINDS, { fallback: current?.kind ?? 'earn' });
  if (current && kind !== current.kind) fail('A record cannot change kind. Start a new record instead.');

  let certificationId = refOf(input.certificationId, 'Certifications record') || null;
  if (kind === 'earn' && (certificationId ?? null) !== (current?.certificationId ?? null)) {
    fail('On a record working toward a certification, the Certifications record is linked only by Mark as passed.');
  }
  if (kind === 'earn') certificationId = current?.certificationId ?? null;

  const dates = datesOf(input.dates);
  const status = oneOf(input.status, 'Status', STATUSES, { fallback: current?.status ?? 'holding' });
  checkStatus({ from: current?.status ?? null, to: status, kind, examDate: dates.examDate });

  const attempts = Array.isArray(current?.attempts) ? current.attempts : [];
  return {
    kind,
    name: textOf(input.name, 'Name', LIMITS.name, { required: true }),
    vendor: textOf(input.vendor, 'Vendor', LIMITS.vendor),
    examCode: textOf(input.examCode, 'Exam code', LIMITS.examCode),
    notionUrl: notionUrl(input.notionUrl),
    vouchers: vouchersOf(input.vouchers, { stored: current?.vouchers ?? [], attempts, uuid }),
    dates,
    status,
    study: studyOf(input.study, { storedSparks: current?.study?.sparks ?? [] }),
    contentHooks: contentHooksOf(input.contentHooks),
    ambassadorProgramId: refOf(input.ambassadorProgramId, 'Ambassador program') || null,
    certificationId,
    notes: textOf(input.notes, 'Notes', LIMITS.notes),
  };
}
