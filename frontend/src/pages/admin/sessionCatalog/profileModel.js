/**
 * What the page does with a session profile (#2451; design:
 * docs/architecture/session-profiles.md). The fixed lists are in
 * catalogModel.js. The server checks every value again
 * (functions/src/lib/session-catalog/profile-checks.js) and is the rule; this
 * file only shapes the form, the request and the words. Pure: no requests.
 */
import { PROFILE_CHECKLIST, TRACKER_STATUSES } from './catalogModel';

export const PROFILES_NOT_AVAILABLE =
  'Session profiles are not available yet: the server has not been updated for them. Everything else on this page works as before.';

// ── what the page can check from the entry itself ──────────────────────────

/** What the sheet asks for: "about" this many words, and exactly this many objectives. */
export const SHEET_TARGETS = Object.freeze({ shortWords: 100, fullWords: 300, objectives: 3 });
/** How far from "about" a text may be before the page says so: a fifth either way. */
const ABOUT = 0.2;

export const wordCount = (text) =>
  String(text ?? '')
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

const counted = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function wordsCheck(text, target) {
  const words = wordCount(text);
  const ok = Math.abs(words - target) <= target * ABOUT;
  return {
    ok,
    says: ok
      ? counted(words, 'word')
      : `The sheet expects about ${target} words; this entry has ${words}.`,
  };
}

function objectivesCheck(list) {
  const count = (list || []).length;
  const ok = count === SHEET_TARGETS.objectives;
  return {
    ok,
    says: ok
      ? counted(count, 'objective')
      : `The sheet expects exactly ${SHEET_TARGETS.objectives} learning objectives; this entry has ${count}.`,
  };
}

/** The three checklist items the page can work out, by the item's key. The owner's tick is theirs. */
export const sheetChecks = (item) => ({
  'short-abstract-length': wordsCheck(item.shortDescription, SHEET_TARGETS.shortWords),
  'full-description-length': wordsCheck(item.abstract, SHEET_TARGETS.fullWords),
  'three-objectives': objectivesCheck(item.learningObjectives),
});

/** The sentences to show beside an entry's own fields. None for an entry without a profile. */
export function sheetWarnings(item) {
  if (!item.profile) return {};
  return Object.fromEntries(
    Object.entries(sheetChecks(item))
      .filter(([, check]) => !check.ok)
      .map(([key, check]) => [key, check.says])
  );
}

// ── the submission tracker in words ────────────────────────────────────────

/** Each status's chip. Its word is always written, so the colour is never the only sign. */
export const TRACKER_TONES = Object.freeze({
  planned: 'muted',
  submitted: 'warn',
  approved: 'ok',
  not_approved: 'bad',
});

/** The order and the short words of a count. */
const COUNT_WORDS = [
  ['approved', 'approved'],
  ['submitted', 'waiting'],
  ['not_approved', 'not approved'],
  ['planned', 'planned'],
];

/** `1 approved, 2 waiting`, or '' when nothing is counted. */
export const countsInWords = (counts) =>
  COUNT_WORDS.filter(([status]) => counts?.[status] > 0)
    .map(([status, word]) => `${counts[status]} ${word}`)
    .join(', ');

export const countRows = (rows) =>
  Object.fromEntries(TRACKER_STATUSES.map((s) => [s, rows.filter((r) => r.status === s).length]));

/** The line above the table: `3 places: 1 approved, 1 waiting, 1 planned`. */
export const trackerLine = (rows) =>
  `${counted(rows.length, 'place')}: ${countsInWords(countRows(rows))}`;

// ── Based on ───────────────────────────────────────────────────────────────

/**
 * The earlier session a profile is based on, read live from the page's list:
 * its title as it is now, and whether it is retired. The title kept with the
 * link is used only when the earlier entry is gone (`gone`), or while the
 * list has not been read (`row` null, `gone` false).
 */
export function readBasedOn(basedOn, items) {
  if (!basedOn) return null;
  const row = items.find((item) => item.catalogId === basedOn.catalogId) ?? null;
  return {
    catalogId: basedOn.catalogId,
    title: row?.title || basedOn.titleWhenLinked || basedOn.catalogId,
    row,
    retired: row?.status === 'retired',
    gone: !row && items.length > 0,
  };
}

/** The Based on pull-down: every other entry, and the present link when its entry is not among them. */
export function basedOnChoices(items, selfId, basedOn) {
  const choices = items
    .filter((item) => item.catalogId !== selfId)
    .map((item) => ({
      id: item.catalogId,
      label: `${item.title || item.catalogId}${item.status === 'retired' ? ' (retired)' : ''}`,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const link = readBasedOn(basedOn, items);
  if (!link || link.row) return choices;
  const label = link.gone ? `${link.title} (no longer in the catalog)` : link.title;
  return [{ id: link.catalogId, label }, ...choices];
}

// ── the form ───────────────────────────────────────────────────────────────

const standardItem = ({ key, label }) => ({ key, label, done: false });

/** The next free `<prefix><number>` among the ids already used. */
function nextId(prefix, used) {
  let n = used.length + 1;
  while (used.includes(`${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

/** The profile form's values: the stored profile, or a new one with the standard checklist. */
export function profileFormFromItem(item) {
  const { yearCreated, sheetVersion, basedOn, checklist, tracker } = item.profile ?? {};
  return {
    yearCreated: yearCreated ? String(yearCreated) : '',
    sheetVersion: sheetVersion ?? '',
    basedOnId: basedOn?.catalogId ?? '',
    checklist: (checklist ?? PROFILE_CHECKLIST.map(standardItem)).map((entry) => ({ ...entry })),
    // Typed and not added yet. It counts as a change, and a save adds it.
    ownItem: '',
    // `rowId` is the page's own, so a row keeps its boxes when it moves. It is never sent.
    tracker: (tracker ?? []).map((row, i) => ({ ...row, rowId: `row-${i + 1}` })),
  };
}

/** The checklist with the item still in the box, if there is one. */
const checklistToSave = ({ checklist, ownItem }) =>
  ownItem.trim() ? withOwnItem(checklist, ownItem) : checklist;

/** The form as the API's `profile`. The sheet PDF has routes of its own and is never in it. */
export function profilePayload(form) {
  return {
    yearCreated: form.yearCreated.trim(),
    sheetVersion: form.sheetVersion.trim(),
    basedOn: form.basedOnId ? { catalogId: form.basedOnId } : null,
    checklist: checklistToSave(form).map(({ key, label, done }) => ({ key, label, done })),
    tracker: form.tracker.map(({ venue, submittedOn, status }) => ({ venue, submittedOn, status })),
  };
}

/** The checklist with an item of the owner's own at the end. */
export function withOwnItem(list, label) {
  const key = nextId(
    'own-',
    list.map((entry) => entry.key)
  );
  return [...list, { key, label: label.trim(), done: false }];
}

/** The standard items the owner has removed, ready to be put back. */
export const missingStandardItems = (list) =>
  PROFILE_CHECKLIST.filter(({ key }) => !list.some((entry) => entry.key === key)).map(standardItem);

/** The tracker with an empty planned row at the end. */
export const withNewRow = (rows) => {
  const rowId = nextId(
    'row-',
    rows.map((row) => row.rowId)
  );
  return [...rows, { rowId, venue: '', submittedOn: '', status: 'planned' }];
};

/** The rows with the one at `from` moved by `step` (-1 up, 1 down); unchanged at either end. */
export function moveRow(rows, from, step) {
  const to = from + step;
  if (to < 0 || to >= rows.length) return rows;
  const next = [...rows];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}
