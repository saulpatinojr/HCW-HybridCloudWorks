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
 * folder, or the vendor's portal. As a second guard, a voucher's label, hint,
 * folder and portal link, and a study spark, are refused when they hold text
 * shaped like a code. The other text and links are held to a gentler check
 * (`plainText`, `pageLink`) that lets a page's own long id through. Ids of
 * records on other Pages are not checked: an id is long by nature.
 *
 * SERVER-KEPT FIELDS. `attempts`, `transition`, `previousId` and the study
 * sparks are written only by their own routes. A save may send them back as
 * they are stored (or leave them out); a save that would change them is
 * refused, with a sentence naming the action that does. Each voucher's
 * `portalCheckedAt` is written only by **Checked today**: whatever a save
 * sends for it is replaced by the stored value.
 *
 * A SAVE REPLACES THE WHOLE RECORD'S EDITABLE FIELDS. One left out is cleared,
 * except `kind`, `status` and `exam`, which stay as stored, and `vouchers`, which a
 * save must send: leaving the list out is refused, and `[]` removes them all.
 *
 * A refusal names the field and the rule, never the value sent.
 */
import {
  CONTENT_HOOKS,
  KINDS,
  LIMITS,
  RECORD_DATE_FIELDS,
  STATUSES,
} from './lists.js';
import {
  dayOf,
  fail,
  guardedText,
  isObject,
  listOf,
  missing,
  notionUrl,
  oneOf,
  onlyKnown,
  pageLink,
  plainText,
  refOf,
  same,
} from './checks.js';
import { examOf } from './exam-details.js';
import { checkStatus } from './lifecycle.js';
import { vouchersOf } from './vouchers.js';

// Other files import these from here, as before the checks moved to checks.js.
export { TrackerValidationError, addDays, isDay, looksLikeVoucherCode } from './checks.js';
export { VOUCHER_ID } from './vouchers.js';
export { checkStatus } from './lifecycle.js';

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
    .map((d, i) => plainText(d, `Topic tag ${i + 1}`, LIMITS.domain))
    .filter(Boolean);
  const resources = listOf(v.resources, 'Study resources', LIMITS.resources)
    .map((r, i) => {
      const label = `Study resource ${i + 1}`;
      onlyKnown(r, RESOURCE_FIELDS, label);
      const out = { label: plainText(r.label, `${label} label`, LIMITS.resourceLabel), url: pageLink(r.url, `${label} link`) };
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
    out[hook] = { done: entry.done === true, note: plainText(entry.note, `Content tick ${hook} note`, LIMITS.hookNote) };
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

/** The Second Brain note a spark was written up in: its id only, or null to take the link off. Nothing else of a spark changes. */
export function validateSparkNote(input) {
  onlyKnown(input, ['brainNoteRef'], 'The spark');
  return refOf(input.brainNoteRef, 'Second Brain note') || null;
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
  'exam',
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

/** A save may send a server-kept field back only as it is stored. */
function checkServerKept(input, current) {
  for (const name of SERVER_KEPT_FIELDS) {
    if (input[name] === undefined) continue;
    const stored = current?.[name] ?? (name === 'attempts' ? [] : null);
    if (!same(input[name], stored)) fail(SERVER_KEPT_MESSAGE[name]);
  }
}

/**
 * The linked Certifications record. On an `earn` record only Mark as passed
 * links it, so a save keeps the stored link and refuses one that differs.
 */
function certificationIdOf(input, { kind, current }) {
  const sent = refOf(input.certificationId, 'Certifications record') || null;
  if (kind !== 'earn') return sent;
  const stored = current?.certificationId ?? null;
  if (sent !== stored) {
    fail('On a record working toward a certification, the Certifications record is linked only by Mark as passed.');
  }
  return stored;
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
  checkServerKept(input, current);
  if (current && !Array.isArray(input.vouchers)) {
    fail('The save leaves out the list of vouchers, so nothing was saved. Send every voucher to keep, or an empty list to remove them all.');
  }

  const kind = oneOf(input.kind, 'Kind', KINDS, { fallback: current?.kind ?? 'earn' });
  if (current && kind !== current.kind) fail('A record cannot change kind. Start a new record instead.');
  const certificationId = certificationIdOf(input, { kind, current });

  const dates = datesOf(input.dates);
  const status = oneOf(input.status, 'Status', STATUSES, { fallback: current?.status ?? 'holding' });
  checkStatus({ from: current?.status ?? null, to: status, kind, examDate: dates.examDate });

  const attempts = Array.isArray(current?.attempts) ? current.attempts : [];
  return {
    kind,
    name: plainText(input.name, 'Name', LIMITS.name, { required: true }),
    vendor: plainText(input.vendor, 'Vendor', LIMITS.vendor),
    examCode: plainText(input.examCode, 'Exam code', LIMITS.examCode),
    notionUrl: notionUrl(input.notionUrl),
    vouchers: vouchersOf(input.vouchers, { stored: current?.vouchers ?? [], attempts, uuid }),
    dates,
    exam: examOf(input.exam, { current, examDate: dates.examDate }),
    status,
    study: studyOf(input.study, { storedSparks: current?.study?.sparks ?? [] }),
    contentHooks: contentHooksOf(input.contentHooks),
    ambassadorProgramId: refOf(input.ambassadorProgramId, 'Ambassador program') || null,
    certificationId,
    notes: plainText(input.notes, 'Notes', LIMITS.notes),
  };
}
