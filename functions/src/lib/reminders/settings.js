/**
 * reminders/settings.js — the owner's dated reminders: the shape, its
 * normalizer, and when each one is due to be said.
 *
 * Owner request 2026-10-06, after a token expiry and a re-verification date
 * had been living in session notes and memory files rather than anywhere the
 * platform could act on: "reminders should leverage Telegram as well", kept
 * on a sheet of their own under Platform Settings. One `admin_config`
 * document holds them (`admin_config/reminders`, edited on Platform Settings
 * → Alerts and reminders through cms/platform-settings/reminders), and the daily
 * `sendReminders` timer (timers/reminders.js) reads it and tells the owner on
 * Telegram ahead of each date, on the day, and weekly after it until the
 * reminder is marked done.
 *
 * The shape is exactly what the timer reads, normalized on every save the
 * same way every other platform setting is (platform-settings.js): unknown
 * keys are refused, dates must be real calendar dates, and the `notified`
 * stamps the timer writes round-trip through the page unchanged, so a save
 * from the sheet never makes a reminder fire twice.
 */

import { STAGES, parseDateOnly } from './calendar.js';
import { assertOnlyKeys, fail, isPlainObject, normalizeNotified, normalizeUrl, RemindersValidationError } from './fields.js';

// The field checks and the refusal's error live in fields.js; exported again
// here so callers keep importing from settings.js.
export { MAX_URL_LENGTH, RemindersValidationError } from './fields.js';

// The calendar (dates, stages) lives beside this file; re-exported so a
// reader of the shape finds the whole of "reminders" from one import.
export {
  OVERDUE_REPEAT_DAYS,
  STAGES,
  dateOnly,
  daysUntil,
  parseDateOnly,
  stageDue,
} from './calendar.js';

export const REMINDERS_CONFIG_ID = 'reminders';
/**
 * 279 since 2026-12-31: 180 rows for the owner (unchanged since #1886), 48 for
 * the credential register, 20 for Ambassador, 1 for the server deploy check
 * and 30 for the Cert tracker (PROVIDED_ROWS below; it joined on 2026-12-30,
 * #2436).
 *
 * The register's 48 are 32 in use and 16 free. Until 2026-12-31 the reserve
 * was the exact number in use, so each new credential had to raise it. Raise
 * it, and this total by the same number, when the free ones run out. The
 * latest of the 32: two for the visitor accounts' Coder tokens (ADR 0065), whose reminders start
 * once those tokens exist (one more on 2026-12-30 for the Cloudflare
 * audit-log token; two more on 2026-12-29 for the Agent Vault
 * site key, ADR 0057, and the Bee token, ADR 0058; one more on 2026-12-21 for the Agentic AI
 * worker token, ADR 0052; one more on 2026-12-20 for NetworkEyes'
 * Docker Hub token; two more on 2026-12-15: TFC_TOKEN once its
 * real one-year expiry was recorded, and the owner's laptop terraform login
 * token; the HCP Terraform token in the Claude cloud environment came
 * earlier that day in #2199, Hermes's agent key in #2149 and the
 * Tailscale OAuth client secret in #2140).
 */
export const MAX_REMINDERS = 279;
/**
 * Rows kept for the credential register's own reminders, which an editor's
 * save of the sheet cannot use (review of #1039): without the reserve, a
 * sheet filled with the owner's rows before the register's were installed
 * would refuse every sync, and the renewal warnings would never appear.
 * credentials/reminders.test.js holds the register's rows under it.
 */
export const REGISTER_RESERVED_ROWS = 48;
export const MAX_TITLE_LENGTH = 200;
export const MAX_NOTES_LENGTH = 2000;
export const MAX_LEAD_DAYS = 365;
export const DEFAULT_LEAD_DAYS = 7;

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function normalizeReminder(entry, index) {
  const where = `reminders[${index}]`;
  if (!isPlainObject(entry)) fail(`${where} must be an object`);
  assertOnlyKeys(
    entry,
    ['id', 'title', 'dueDate', 'leadDays', 'notes', 'url', 'done', 'notified'],
    where
  );

  const id = typeof entry.id === 'string' ? entry.id.trim() : '';
  if (!ID_PATTERN.test(id)) fail(`${where}.id must be 1–64 letters, digits, - or _`);

  const title = typeof entry.title === 'string' ? entry.title.trim() : '';
  if (title === '') fail(`${where}.title is required`);
  if (title.length > MAX_TITLE_LENGTH) fail(`${where}.title is longer than ${MAX_TITLE_LENGTH} characters`);

  if (parseDateOnly(entry.dueDate) === null) fail(`${where}.dueDate must be a real date as YYYY-MM-DD`);

  const leadRaw = entry.leadDays ?? DEFAULT_LEAD_DAYS;
  const leadDays = typeof leadRaw === 'string' && leadRaw.trim() !== '' ? Number(leadRaw) : leadRaw;
  if (!Number.isInteger(leadDays) || leadDays < 0 || leadDays > MAX_LEAD_DAYS) {
    fail(`${where}.leadDays must be a whole number from 0 to ${MAX_LEAD_DAYS}`);
  }

  const notesRaw = entry.notes ?? '';
  if (typeof notesRaw !== 'string') fail(`${where}.notes must be a string`);
  const notes = notesRaw.trim();
  if (notes.length > MAX_NOTES_LENGTH) fail(`${where}.notes is longer than ${MAX_NOTES_LENGTH} characters`);

  const done = entry.done ?? false;
  if (typeof done !== 'boolean') fail(`${where}.done must be true or false`);

  return {
    id,
    title,
    dueDate: entry.dueDate,
    leadDays,
    notes,
    url: normalizeUrl(entry.url, where),
    done,
    notified: normalizeNotified(entry.notified, where),
  };
}

/**
 * `{ reminders: [...] }` → the document the timer reads. Order is kept as
 * given: the sheet sorts for display and the timer does not care.
 */
export function normalizeReminders(body) {
  if (!isPlainObject(body)) fail('Body must be a JSON object');
  assertOnlyKeys(body, ['reminders'], 'body');
  const list = body.reminders ?? [];
  if (!Array.isArray(list)) fail('reminders must be an array');
  if (list.length > MAX_REMINDERS) fail(`reminders may hold at most ${MAX_REMINDERS} entries`);
  const seen = new Set();
  const reminders = list.map((entry, index) => {
    const reminder = normalizeReminder(entry, index);
    if (seen.has(reminder.id)) fail(`reminders[${index}].id "${reminder.id}" is given more than once`);
    seen.add(reminder.id);
    return reminder;
  });
  return { reminders };
}

export const emptyReminders = () => ({ reminders: [] });

/**
 * The stored document as the timer reads it: only the `reminders` field,
 * normalized, so a hand-edited document that does not validate is a warning
 * and a skipped run, never a message built from a half-read row. Throws
 * RemindersValidationError.
 */
export function readStoredReminders(doc) {
  if (!doc) return emptyReminders();
  return normalizeReminders({ reminders: doc.reminders ?? [] });
}

/** Two `notified` maps as one: per stage, the later instant wins. */
export function mergeStamps(a, b) {
  const out = {};
  for (const stage of STAGES) {
    const [x, y] = [a?.[stage], b?.[stage]];
    const later = [x, y].filter(Boolean).sort().at(-1);
    if (later) out[stage] = later;
  }
  return out;
}

/**
 * The id prefix of the rows the credential register keeps on this sheet
 * (lib/credentials/reminders.js). Defined here, where the sheet's shape
 * lives, so the save below and the register share one spelling of it.
 */
export const CREDENTIAL_ROW_PREFIX = 'credential-';

/** Whether a row is one the credential register keeps, by its reserved id prefix. */
export const isCredentialRow = (row) =>
  typeof row?.id === 'string' && row.id.startsWith(CREDENTIAL_ROW_PREFIX);

/**
 * The Cert tracker's rows for an exam with its hours (cert-tracker/
 * reminder-rows.js). Such a title already has the exam's own day and time,
 * and the row's `dueDate` is only the day of the last message, which is the
 * day before for an early exam. So the timer says no "due" beside it, and
 * never calls it overdue: the exam has been.
 */
export const TIMED_EXAM_ROW_PREFIX = 'cert-tracker-exam-';

export const isTimedExamRow = (row) => typeof row?.id === 'string' && row.id.startsWith(TIMED_EXAM_ROW_PREFIX);

/**
 * Every part of the platform that keeps its own rows on this sheet (#1886),
 * by reserved id prefix, with the rows kept for it and who keeps them. A
 * provider writes its rows through reminders/provided-rows.js; the owner's
 * save below can neither add, change nor remove one. A new provider is one
 * entry here plus its sync in REMINDER_PROVIDERS (reminders/providers.js).
 */
export const PROVIDED_ROWS = Object.freeze([
  Object.freeze({
    prefix: CREDENTIAL_ROW_PREFIX,
    reserved: REGISTER_RESERVED_ROWS,
    keeper: 'the credential register',
    agentSection: 'admin.platform',
    ownDashboardSource: false,
  }),
  Object.freeze({
    prefix: 'ambassador-',
    reserved: 20,
    keeper: 'Ambassador',
    agentSection: 'admin.spotlight',
    ownDashboardSource: true,
  }),
  // One row while server code on main waits for a deploy (#1971,
  // server-deploy/reminder-rows.js). The Dashboard lists it from its own
  // source (decision-center/sources.js), so the reminders source skips it.
  Object.freeze({
    prefix: 'server-deploy-',
    reserved: 1,
    keeper: 'the server deploy check',
    agentSection: 'admin.platform',
    ownDashboardSource: true,
  }),
  // The owner's exam dates and voucher deadlines (#2436,
  // cert-tracker/reminder-rows.js). The tracker is the owner's alone, so no
  // agent key's switch opens these rows and an editor does not see them. The
  // Dashboard has them in its Cert tracker box, and the ones that wait on the
  // owner in its own source (cert-tracker/decision-source.js).
  Object.freeze({
    prefix: 'cert-tracker-',
    reserved: 30,
    keeper: 'the Cert tracker',
    agentSection: null,
    ownDashboardSource: true,
    ownerOnly: true,
  }),
]);

/*
 * Each provider also names:
 *   agentSection        the agent key's switch for the Page the rows come
 *                       from. While it is off, the key's reads of the sheet
 *                       and of the alert log leave the rows out
 *                       (reminders/agent-visibility.js), because a row names
 *                       a record on that Page. `null` when no switch opens
 *                       it, so no key ever sees the rows.
 *   ownDashboardSource  true when the Page already puts the same items on the
 *                       Dashboard itself, so the reminders source there skips
 *                       the rows instead of listing each item twice.
 *   ownerOnly           true when the Page is the owner's alone: a person
 *                       below the owner's role does not see the rows, or the
 *                       alerts sent for them, either.
 */

/** The rows kept for every provider together. */
export const PROVIDED_RESERVED_ROWS = PROVIDED_ROWS.reduce((sum, provider) => sum + provider.reserved, 0);

/** Whether a row is one a provider keeps, by its reserved id prefix. */
export const isProvidedRow = (row) =>
  typeof row?.id === 'string' && PROVIDED_ROWS.some(({ prefix }) => row.id.startsWith(prefix));

/**
 * The stored document's register rows, each normalized on its own, stamps
 * included. A row that does not validate is left out and the rest are kept
 * (#1041): the whole sheet used to be validated at once, so one malformed
 * owner row dropped every register row and its `notified` stamps, and the
 * next run said a stage again. A dropped row comes back, valid, at the
 * register's next sync. A second row under an id already kept is dropped,
 * as a whole-sheet read would have refused it.
 */
function storedProvidedRows(storedDoc) {
  const storedRows = Array.isArray(storedDoc?.reminders) ? storedDoc.reminders : [];
  const kept = new Map();
  for (const entry of storedRows) {
    let row;
    try {
      [row] = normalizeReminders({ reminders: [entry] }).reminders;
    } catch (error) {
      if (error instanceof RemindersValidationError) continue;
      throw error;
    }
    if (isProvidedRow(row) && !kept.has(row.id)) kept.set(row.id, row);
  }
  return [...kept.values()];
}

/**
 * The sheet's save, with any stamp the timer wrote while the page was open
 * kept: for each incoming row that the stored document also holds, `notified`
 * is the merge of both. Rows the owner removed stay removed, rows they added
 * carry only what they sent. Review of #910: without this, a save made after
 * the 13:00 run erased that morning's stamp and the reminder was said again.
 *
 * The same holds for every provider in PROVIDED_ROWS (#1886): Ambassador's
 * rows say a deadline or an activity requirement, and an editor's save does not
 * silence them either. What follows says "register" for all of them.
 *
 * THE CREDENTIAL REGISTER'S ROWS ARE NOT THE SHEET'S TO CHANGE (review of
 * #1039). This page saves at `editor`, below the `super_admin` that records
 * a rotation, so a save that could mark a `credential-` row done, re-date
 * it, or remove it would let an editor silence a renewal warning. A save
 * therefore carries every stored register row through exactly as stored,
 * stamps included, and drops any register row the request sent, new or
 * changed: it cannot add, remove or alter one. Their stamps are the stored
 * ones, not a merge with the request's, because the stored row already
 * holds every stamp the timer wrote (what the merge above exists to keep),
 * and a request's stamp could otherwise be a forged one that silences a
 * stage. Recording a rotation on Integrations → Credentials is the only way
 * a register row's cycle ends. The owner's own rows behave exactly as
 * before.
 *
 * Editors can still READ the register rows, and so the credential names in
 * their titles and notes. That is accepted: those names (secret names,
 * variable names, file paths) are public in this repository's own docs,
 * docs/standards/required-inputs.md among them; the rows carry no value.
 *
 * Throws RemindersValidationError when the owner's rows and the stored
 * register rows together pass MAX_REMINDERS.
 */
export function mergeStoredStamps(value, storedDoc) {
  // A stored `reminders` that is not a list (a malformed sheet) holds no rows
  // to keep stamps from: this save repairs it, as storedCredentialRows does,
  // rather than throwing a TypeError into a 500 (review of #1039).
  const storedRows = Array.isArray(storedDoc?.reminders) ? storedDoc.reminders : [];
  const stored = new Map(storedRows.map((row) => [row?.id, row?.notified]));
  const ownRows = value.reminders
    .filter((row) => !isProvidedRow(row))
    .map((row) =>
      stored.has(row.id) ? { ...row, notified: mergeStamps(stored.get(row.id), row.notified) } : row
    );
  const ownLimit = MAX_REMINDERS - PROVIDED_RESERVED_ROWS;
  if (ownRows.length > ownLimit) {
    fail(
      `reminders may hold at most ${ownLimit} of your own entries; ${PROVIDED_RESERVED_ROWS} are kept for the rows other parts of the platform keep`
    );
  }
  const reminders = [...ownRows, ...storedProvidedRows(storedDoc)];
  if (reminders.length > MAX_REMINDERS) {
    fail(`reminders may hold at most ${MAX_REMINDERS} entries, the kept rows included`);
  }
  return { reminders };
}

/** What the audit row records: counts and the next date, never titles. */
export function summarizeReminders(value) {
  const open = value.reminders.filter((reminder) => !reminder.done);
  const nextDue = open.map((reminder) => reminder.dueDate).sort()[0] ?? null;
  return { reminders: value.reminders.length, open: open.length, nextDue };
}
