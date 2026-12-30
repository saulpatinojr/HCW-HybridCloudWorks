/**
 * The framework board's form: what it reads from a record, and what a save
 * sends. Kept apart from the board so the rule "what the board saves is what
 * the publish check accepts" can be tested as plain data.
 *
 * The shape itself (which fields hold a framework's parts, what a score needs
 * before it is shown) is in lib/frameworkShape.js.
 */
import { initialFormFrom } from '@/components/admin/ReviewBoardShell';
import {
  FRAMEWORK_PART_FIELDS,
  FRAMEWORK_PARTS_FIELD,
  FRAMEWORK_SCORES_FIELD,
  FRAMEWORK_STRUCTURE_FIELD,
  firstPresent,
  frameworkCodeOf,
  legacyScoreCountOf,
  partListOf,
  scoreRowsOf,
  storedPartsOf,
  structureOf,
} from '@/lib/frameworkShape';
import { storedFrameworkProvider } from './frameworkChoices';

/** Where the board reads parts from: the shared fields, then the intake form's own list. */
const BOARD_PART_FIELDS = [...FRAMEWORK_PART_FIELDS, 'frameworkConceptSeeds'];

const text = (value) => String(value ?? '').trim();

/**
 * Each row carries `rowKey`, a name of its own for the screen (its inputs'
 * ids, React's key), so removing a row never hands its boxes to the next
 * one. It is the form's, and is never saved.
 */
let rowCount = 0;
const nextRowKey = () => {
  rowCount += 1;
  return `row-${rowCount}`;
};

/** A new, empty row of the parts editor. */
export function emptyPartRow() {
  return { label: '', summary: '', details: '', rowKey: nextRowKey() };
}

/**
 * The older spellings of a part's three boxes. A row reads them into `label`,
 * `summary` and `details` and then lets them go, so text the editor cleared
 * cannot come back from the older key at the next read.
 */
const OLDER_PART_KEYS = ['title', 'name', 'description', 'implementation', 'guidance'];

/** A stored part that is an object, as it is; anything else as an object with no keys. */
const asObject = (entry) => (entry && typeof entry === 'object' ? entry : {});

/** A stored part that is an object, as a row. It keeps its other keys (its sources, its id). */
function objectRow(part) {
  const row = {
    ...part,
    label: text(firstPresent(part.label, part.title, part.name)),
    summary: text(firstPresent(part.summary, part.description)),
    details: text(firstPresent(part.details, part.implementation, part.guidance)),
    rowKey: nextRowKey(),
  };
  for (const key of OLDER_PART_KEYS) delete row[key];
  return row;
}

/** One stored part, a line of text or an object, as a row of the editor. */
function partRow(entry) {
  if (typeof entry === 'string') return { ...emptyPartRow(), label: entry.trim() };
  return objectRow(asObject(entry));
}

/** True when a row holds a name or any text. */
const hasText = (row) => Boolean(row.label || row.summary || row.details);

/** The name two rows are matched by: the label, capitals ignored. */
const nameOf = (row) => row.label.toLowerCase();

/** The boxes a key pillar can fill in on a part of the same name. */
const FOLDED_BOXES = ['summary', 'details'];

/**
 * Fills one empty box of a row from a key pillar. True when the pillar's
 * text for that box is now in the row (or the pillar had none).
 */
function fillBox(row, pillar, box) {
  if (!row[box]) row[box] = pillar[box];
  return !pillar[box] || row[box] === pillar[box];
}

/** Fills a row's empty boxes from a key pillar. True when all the pillar's text is in the row. */
const fillFrom = (row, pillar) =>
  FOLDED_BOXES.map((box) => fillBox(row, pillar, box)).every(Boolean);

/** The row a key pillar shares a name with, if any. A pillar with no name matches none. */
const matchFor = (byName, pillar) => (nameOf(pillar) ? byName.get(nameOf(pillar)) : undefined);

/** A key pillar with no part of its name becomes a row of its own. */
function addRow(rows, byName, pillar) {
  rows.push(pillar);
  if (nameOf(pillar)) byName.set(nameOf(pillar), pillar);
}

/**
 * The editor's rows for a record, and whether its older "key pillars" list
 * is now wholly in them.
 *
 * Older records could hold two lists, pillars and concepts. The board keeps
 * one: the parts, then any key pillar not among them. Where a key pillar and
 * a part share a name, the part's empty summary and detail are filled from
 * the key pillar. `carried` is false when a key pillar still holds text the
 * rows do not (the part of that name has other text of its own), so that
 * text is not thrown away by a save that never looked at it.
 */
export function foldedPartRows(record = {}) {
  const rows = storedPartsOf(record, BOARD_PART_FIELDS).map(partRow);
  const byName = new Map(rows.map((row) => [nameOf(row), row]));
  let carried = true;
  for (const pillar of partListOf(record?.keyPillars).map(partRow).filter(hasText)) {
    const match = matchFor(byName, pillar);
    if (match) carried = fillFrom(match, pillar) && carried;
    else addRow(rows, byName, pillar);
  }
  return { rows, carried };
}

/** The editor's rows for a record (see foldedPartRows). */
export const initialPartRows = (record) => foldedPartRows(record).rows;

/** A new, empty row of the scores editor. No score is filled in. */
export const emptyScoreRow = () => ({
  pillar: '',
  score: null,
  source: '',
  checkedOn: '',
  rowKey: nextRowKey(),
});

/** One score as it is stored: its four values and nothing else. */
function storedScore(entry) {
  return {
    pillar: text(entry.pillar),
    score: Number.isInteger(entry.score) ? entry.score : null,
    source: text(entry.source),
    checkedOn: text(entry.checkedOn),
  };
}

/** One stored score as a row of the editor. */
const scoreRow = (entry) => ({ ...storedScore(entry), rowKey: nextRowKey() });

/**
 * The framework's form from its record: each field, the record keys it may
 * be stored under (legacy spellings included) and its default. Built per
 * call so no two forms share a fallback object.
 */
export function initialFrameworkForm(blog) {
  const folded = foldedPartRows(blog);
  return {
    ...initialFormFrom(blog, {
      title: [['title', 'Title'], ''],
      summary: [['summary', 'Summary'], ''],
      // The first word of the page address, `<topic>-<id>` (#1628). No fallback:
      // a form that never touches it sends no `topic`, so a save cannot clear a
      // topic the forge stored while the board was open. '' = pick automatically.
      topic: [['topic'], undefined],
      category: [['category'], 'Architecture'],
      complexity: [['complexity'], 'Foundation'],
      tags: [['tags', 'Tags'], []],
      featured: [['featured'], false],
      docLink: [['docLink'], ''],
      overviewHtml: [['overviewHtml', 'overview'], ''],
      commandExample: [['commandExample'], ''],
      patterns: [['patterns'], []],
      architectureRecommendation: [['architectureRecommendation', 'recommendation'], ''],
      frameworkSourceUrls: [['frameworkSourceUrls', 'officialSources'], []],
      frameworkKnowledgePrompt: [['frameworkKnowledgePrompt'], ''],
      frameworkDiagramPrompt: [['frameworkDiagramPrompt'], ''],
      frameworkImagePrompt: [['frameworkImagePrompt'], ''],
    }),
    // No provider is filled in. One the record names is held in the spelling
    // the server stores (frameworkChoices.js).
    cloudProvider: storedFrameworkProvider(
      firstPresent(blog?.cloudProvider, blog?.['Cloud Provider'])
    ),
    // The code box starts empty. The text the board used to put there is
    // read as no code, so the next save clears it (lib/frameworkShape.js).
    terraformCode: frameworkCodeOf(blog),
    // How the framework is organised: '' until the owner chooses, and
    // whether the record already said (so clearing it can be saved).
    [FRAMEWORK_STRUCTURE_FIELD]: structureOf(blog),
    hadStructure: structureOf(blog) !== '',
    // The framework's parts, one row each (lib/frameworkShape.js).
    [FRAMEWORK_PARTS_FIELD]: folded.rows,
    // True once the editor changes a part.
    partsTouched: false,
    // Scores start empty: none is filled in, and none is sent unless the
    // editor changes them (`scoresTouched`).
    [FRAMEWORK_SCORES_FIELD]: scoreRowsOf(blog).map(scoreRow),
    scoresTouched: false,
    // How many older scores with no source the record still holds, for the note.
    legacyScoreCount: legacyScoreCountOf(blog),
    // The record keeps a separate key-pillars list, and whether every word of
    // it is now in the rows above.
    hadKeyPillars: partListOf(blog?.keyPillars).length > 0,
    keyPillarsCarried: folded.carried,
  };
}

/** What the form keeps for itself and a save never sends. */
const FORM_NOTES = [
  'hadStructure',
  'partsTouched',
  'scoresTouched',
  'legacyScoreCount',
  'hadKeyPillars',
  'keyPillarsCarried',
];

/** A parts row as it is saved: trimmed, and dropped when it has no label and no text. */
function savedPart({ label, summary, details, rowKey: _rowKey, ...rest }) {
  const part = { ...rest, label: text(label), summary: text(summary), details: text(details) };
  return hasText(part) ? part : null;
}

/** True when a score row holds anything at all. */
const hasAnyValue = (score) =>
  Boolean(score.pillar || score.score || score.source || score.checkedOn);

/**
 * The scores a save stores: every row that holds something, complete or not
 * (the site shows only the complete ones). null when there is none, which
 * clears the field.
 */
function savedScores(rows) {
  const kept = rows.map(storedScore).filter(hasAnyValue);
  return kept.length > 0 ? kept : null;
}

/**
 * Whether a save clears the older key-pillars list. Only when the record has
 * one, and either the editor changed the parts (so the rows are now the
 * owner's word) or every word of that list is already in the rows. A save
 * that changes something else, a title say, never deletes text it did not
 * carry across.
 */
const clearsKeyPillars = (form) =>
  form.hadKeyPillars && (form.partsTouched || form.keyPillarsCarried);

/**
 * How the framework is organised, as a save sends it: the choice; a null to
 * clear one the record held; and nothing at all for a record that never had
 * one, so an untouched box adds no field.
 */
function setStructure(payload, form) {
  if (form[FRAMEWORK_STRUCTURE_FIELD]) return;
  if (form.hadStructure) payload[FRAMEWORK_STRUCTURE_FIELD] = null;
  else delete payload[FRAMEWORK_STRUCTURE_FIELD];
}

/**
 * What a save sends for a form: the record's fields in the agreed shape.
 *
 *   - Parts go to one field, as objects with a label and a summary. That is
 *     the shape the publish check accepts.
 *   - The older key-pillars list is cleared once its rows are in that field
 *     (see clearsKeyPillars).
 *   - Scores are sent only when the editor changed them. A framework with no
 *     score stores none.
 *   - A provider and a structure are sent only when one is chosen.
 */
export function frameworkSavePayload(form) {
  const payload = {
    ...form,
    [FRAMEWORK_PARTS_FIELD]: form[FRAMEWORK_PARTS_FIELD].map(savedPart).filter(Boolean),
  };
  // The form's own notes are not fields of the record.
  for (const note of FORM_NOTES) delete payload[note];
  if (clearsKeyPillars(form)) payload.keyPillars = null;
  // No provider chosen: none is sent, so a save writes no provider the owner
  // did not pick (and the server refuses an empty one).
  if (!payload.cloudProvider) delete payload.cloudProvider;
  setStructure(payload, form);
  if (form.scoresTouched) {
    payload[FRAMEWORK_SCORES_FIELD] = savedScores(form[FRAMEWORK_SCORES_FIELD]);
  } else {
    delete payload[FRAMEWORK_SCORES_FIELD];
  }
  return payload;
}
