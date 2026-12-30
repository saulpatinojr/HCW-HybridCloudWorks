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
  SCORE_MAX,
  SCORE_MIN,
  firstPresent,
  legacyScoreCountOf,
  partListOf,
  scoreRowsOf,
  storedPartsOf,
} from '@/lib/frameworkShape';

/** Where the board reads parts from: the shared fields, then the intake form's own list. */
const BOARD_PART_FIELDS = [...FRAMEWORK_PART_FIELDS, 'frameworkConceptSeeds'];

const text = (value) => String(value ?? '').trim();

/** One stored part as a row of the editor. An object keeps its other keys (its sources, its id). */
function partRow(entry) {
  if (typeof entry === 'string') return { label: entry.trim(), summary: '', details: '' };
  return {
    ...entry,
    label: text(firstPresent(entry?.label, entry?.title, entry?.name, '')),
    summary: text(firstPresent(entry?.summary, entry?.description, '')),
    details: text(firstPresent(entry?.details, entry?.implementation, entry?.guidance, '')),
  };
}

/**
 * The editor's rows for a record: its parts, then any "key pillar" that is
 * not among them. Older records could hold two different lists (pillars and
 * concepts); the board now keeps one, so neither list is lost when it opens.
 */
export function initialPartRows(record = {}) {
  const rows = storedPartsOf(record, BOARD_PART_FIELDS).map(partRow);
  const seen = new Set(rows.map((row) => row.label.toLowerCase()));
  for (const row of partListOf(record?.keyPillars).map(partRow)) {
    if (row.label && !seen.has(row.label.toLowerCase())) {
      seen.add(row.label.toLowerCase());
      rows.push(row);
    }
  }
  return rows;
}

/** A new, empty row of the parts editor. */
export const emptyPartRow = () => ({ label: '', summary: '', details: '' });

/** A new, empty row of the scores editor. No score is filled in. */
export const emptyScoreRow = () => ({ pillar: '', score: null, source: '', checkedOn: '' });

/** One stored score as a row of the editor. */
function scoreRow(entry) {
  return {
    pillar: text(entry.pillar),
    score: Number.isInteger(entry.score) ? entry.score : null,
    source: text(entry.source),
    checkedOn: text(entry.checkedOn),
  };
}

/**
 * The framework's form from its record: each field, the record keys it may
 * be stored under (legacy spellings included) and its default. Built per
 * call so no two forms share a fallback object.
 */
export function initialFrameworkForm(blog) {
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
    [FRAMEWORK_PARTS_FIELD]: initialPartRows(blog),
    // Scores start empty: none is filled in, and none is sent unless the
    // editor changes them (`scoresTouched`).
    [FRAMEWORK_SCORES_FIELD]: scoreRowsOf(blog).map(scoreRow),
    scoresTouched: false,
    // How many older scores with no source the record still holds, for the note.
    legacyScoreCount: legacyScoreCountOf(blog),
    // True when the record keeps a separate key-pillars list, which a save folds in.
    hadKeyPillars: partListOf(blog?.keyPillars).length > 0,
  };
}

/** What the form keeps for itself and a save never sends. */
const FORM_NOTES = ['scoresTouched', 'legacyScoreCount', 'hadKeyPillars'];

/** A parts row as it is saved: trimmed, and dropped when it has no label and no text. */
function savedPart({ label, summary, details, ...rest }) {
  const part = { ...rest, label: text(label), summary: text(summary), details: text(details) };
  return part.label || part.summary || part.details ? part : null;
}

const isScore = (value) => Number.isInteger(value) && value >= SCORE_MIN && value <= SCORE_MAX;

/** The scores a save stores: only rows that hold a score. null when there is none, which clears the field. */
function savedScores(rows) {
  const kept = rows.filter((row) => isScore(row.score)).map(scoreRow);
  return kept.length > 0 ? kept : null;
}

/**
 * What a save sends for a form: the record's fields in the agreed shape.
 *
 *   - Parts go to one field, as objects with a label and a summary. That is
 *     the shape the publish check accepts.
 *   - The older key-pillars list is cleared once its rows are in that field.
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
  if (form.hadKeyPillars) payload.keyPillars = null;
  if (form.scoresTouched) {
    payload[FRAMEWORK_SCORES_FIELD] = savedScores(form[FRAMEWORK_SCORES_FIELD]);
  } else {
    delete payload[FRAMEWORK_SCORES_FIELD];
  }
  return payload;
}
