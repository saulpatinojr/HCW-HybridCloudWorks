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
  firstPresent,
  legacyScoreCountOf,
  partListOf,
  scoreRowsOf,
  storedPartsOf,
} from '@/lib/frameworkShape';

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

/** One stored part as a row of the editor. An object keeps its other keys (its sources, its id). */
function partRow(entry) {
  if (typeof entry === 'string') return { ...emptyPartRow(), label: entry.trim() };
  const part = entry && typeof entry === 'object' ? entry : {};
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

/** The boxes a key pillar can fill in on a part of the same name. */
const FOLDED_BOXES = ['summary', 'details'];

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
  const byName = new Map(rows.map((row) => [row.label.toLowerCase(), row]));
  let carried = true;
  for (const pillar of partListOf(record?.keyPillars).map(partRow)) {
    const name = pillar.label.toLowerCase();
    const row = name ? byName.get(name) : null;
    if (!row) {
      // A key pillar with no part of its name becomes a row of its own.
      if (name) byName.set(name, pillar);
      if (name || pillar.summary || pillar.details) rows.push(pillar);
      continue;
    }
    for (const box of FOLDED_BOXES) {
      if (!row[box]) row[box] = pillar[box];
      if (pillar[box] && row[box] !== pillar[box]) carried = false;
    }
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
      cloudProvider: [['cloudProvider', 'Cloud Provider'], 'AWS'],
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
      terraformCode: [['terraformCode'], '# IaC example'],
    }),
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
  'partsTouched',
  'scoresTouched',
  'legacyScoreCount',
  'hadKeyPillars',
  'keyPillarsCarried',
];

/** A parts row as it is saved: trimmed, and dropped when it has no label and no text. */
function savedPart({ label, summary, details, rowKey: _rowKey, ...rest }) {
  const part = { ...rest, label: text(label), summary: text(summary), details: text(details) };
  return part.label || part.summary || part.details ? part : null;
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
 * What a save sends for a form: the record's fields in the agreed shape.
 *
 *   - Parts go to one field, as objects with a label and a summary. That is
 *     the shape the publish check accepts.
 *   - The older key-pillars list is cleared once its rows are in that field
 *     (see clearsKeyPillars).
 *   - Scores are sent only when the editor changed them. A framework with no
 *     score stores none.
 */
export function frameworkSavePayload(form) {
  const payload = {
    ...form,
    [FRAMEWORK_PARTS_FIELD]: form[FRAMEWORK_PARTS_FIELD].map(savedPart).filter(Boolean),
  };
  // The form's own notes are not fields of the record.
  for (const note of FORM_NOTES) delete payload[note];
  if (clearsKeyPillars(form)) payload.keyPillars = null;
  if (form.scoresTouched) {
    payload[FRAMEWORK_SCORES_FIELD] = savedScores(form[FRAMEWORK_SCORES_FIELD]);
  } else {
    delete payload[FRAMEWORK_SCORES_FIELD];
  }
  return payload;
}
