// reference-shape.js: the parts of a Second Brain reference that the vault
// convention (docs/standards/vault-convention.md, #2177) depends on. Pure:
// no store, no clock.
//
// - `datedAt`: the date a record was made or published, which does not
//   change when it is edited, so the plugin can file a reference in a month
//   folder that never moves. `updatedAt` stays a separate field.
// - `bodyFormat`: `markdown` for text a person can read, `raw` for text that
//   is still structured data, so the plugin never shows it as prose.
// - Dialogue transcripts (a list of `{ speaker, text }` turns) as Markdown.

/**
 * Tells the plugin the references on a page carry `datedAt` and
 * `bodyFormat`. Absent on an older server: the plugin then keeps its old
 * path rule rather than filing every new reference as Undated. Additive, so
 * the sync `protocol` stays 1.
 */
export const REFERENCE_FORMAT = 2;

const CONTENT_DATES = [
  'publishedDate',
  'datePublished',
  'Published At',
  'blogPublishedAt',
  'publishedAt',
  'Created At',
  'createdAt',
];

/**
 * Where each source's stable date is read from, first trusted value wins.
 * The reasons are on the convention page ("The date each source sends").
 * A path is a list of keys, for a date nested in the record.
 * `updatedAt` is never on this list: it changes on every edit.
 */
export const DATED_FIELDS = Object.freeze({
  content: CONTENT_DATES,
  frameworks: CONTENT_DATES,
  designs: CONTENT_DATES,
  newsletters: ['sentAt', 'createdAt'],
  social_posts: ['createdAt'],
  recordings: ['recordedAt', 'createdAt'],
  // generatedAt and approvedAt are left out on purpose: a regeneration
  // replaces the whole transcript and stamps both again.
  podcast_transcripts: [['source', 'recordedAt']],
});

const ISO_DATE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i;

const daysIn = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

const between = (value, low, high) => value >= low && value <= high;

/** True when the day exists in that month and the year is 1990 to 2200. */
const realDay = (year, month, day) =>
  between(year, 1990, 2200) && between(month, 1, 12) && between(day, 1, daysIn(year, month));

/** An ISO date string a person can trust, as given, or null. */
function trustedText(value) {
  const textValue = value.trim();
  const match = textValue.match(ISO_DATE);
  if (!match || Number.isNaN(Date.parse(textValue))) return null;
  const [year, month, day] = match.slice(1, 4).map(Number);
  // Date.parse accepts 2026-02-31 and rolls it into March, so the day is
  // checked against the month's real length.
  return realDay(year, month, day) ? textValue : null;
}

/** A Date, or a stored timestamp object ({ seconds } or { _seconds }), as ISO text, or null. */
function trustedMoment(value) {
  const seconds = value?.seconds ?? value?._seconds;
  const date =
    value instanceof Date ? value : Number.isFinite(seconds) ? new Date(seconds * 1000) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  return trustedText(date.toISOString());
}

/**
 * A stored date as text the plugin can file by, or null when it cannot be
 * trusted: missing, not ISO 8601 (`March 14` is refused, because reading it
 * means guessing a time zone), a day that does not exist, or a year outside
 * 1990 to 2200.
 */
export function trustedDate(value) {
  if (typeof value === 'string') return trustedText(value);
  if (value && typeof value === 'object') return trustedMoment(value);
  return null;
}

const valueAt = (doc, path) =>
  (Array.isArray(path) ? path : [path]).reduce(
    (value, key) => (value && typeof value === 'object' ? value[key] : undefined),
    doc,
  );

/** The source's stable date for a record, or null. */
export function stableDateOf(container, doc) {
  for (const path of DATED_FIELDS[container] || []) {
    const date = trustedDate(valueAt(doc, path));
    if (date) return date;
  }
  return null;
}

// ---------------------------------------------------------------- raw data
// The same rule as opensWithRawData in obsidian-plugin/src/vault-convention-body.js;
// reference-shape.test.js runs both over the same texts.

const OBSIDIAN_LINK = /^\[\[/;
const OPENS_STRUCTURE = /^[[{]\s*["{[\]}]/;
const CUT_OFF_LIST = /^\[\s*(?:-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|true|false|null)\s*(?:,|\]\s*$|$)/i;

function parsesAsJson(textValue) {
  try {
    JSON.parse(textValue);
    return true;
  } catch {
    return false;
  }
}

/** True when text opens with structured data (a JSON object or list) rather than prose. */
export function opensWithRawData(textValue) {
  const start = String(textValue ?? '').trimStart();
  if (!/^[[{]/.test(start) || OBSIDIAN_LINK.test(start)) return false;
  return OPENS_STRUCTURE.test(start) || CUT_OFF_LIST.test(start) || parsesAsJson(start);
}

// ---------------------------------------------------------------- dialogue

const MAX_TURNS = 5000;

/** A speaker's name, safe to put between two `**`: one line, no `*`, at most 100 characters. */
const speakerName = (value) =>
  typeof value === 'string'
    ? value.replace(/[\r\n*_`]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100)
    : '';

/** One turn as a paragraph: `**Speaker:** text`, or the text alone when no one is named. */
function turnMarkdown(turn) {
  if (typeof turn?.text !== 'string' || !turn.text.trim()) return '';
  const name = speakerName(turn.speaker);
  return name ? `**${name}:** ${turn.text.trim()}` : turn.text.trim();
}

/**
 * A dialogue (a list of `{ speaker, text }` turns) as Markdown, one
 * paragraph per turn, or '' when the value is not a list or no turn has
 * text. Turns without text are skipped; nothing is added or reworded.
 */
export function dialogueMarkdown(value) {
  if (!Array.isArray(value)) return '';
  return value.slice(0, MAX_TURNS).map(turnMarkdown).filter(Boolean).join('\n\n');
}

/**
 * Text that is a dialogue stored as JSON (`[{"speaker":…,"text":…}]`), as
 * Markdown, or '' when it is anything else.
 */
export function dialogueFromJson(textValue) {
  const start = String(textValue ?? '').trimStart();
  if (!start.startsWith('[')) return '';
  try {
    const parsed = JSON.parse(start);
    const isDialogue =
      Array.isArray(parsed) &&
      parsed.length > 0 &&
      parsed.every((turn) => turn && typeof turn === 'object' && typeof turn.text === 'string');
    return isDialogue ? dialogueMarkdown(parsed) : '';
  } catch {
    return '';
  }
}

/**
 * The body a reference sends, and its format. A dialogue stored as JSON
 * text is turned into Markdown; any other text that opens with structured
 * data is sent as it is and marked `raw`.
 */
export function shapedBody(textValue) {
  const dialogue = dialogueFromJson(textValue);
  if (dialogue) return { body: dialogue, bodyFormat: 'markdown' };
  return { body: textValue, bodyFormat: opensWithRawData(textValue) ? 'raw' : 'markdown' };
}
