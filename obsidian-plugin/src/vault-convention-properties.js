// vault-convention-properties.js: what goes in a vault file's properties
// (its stable date and month folder, its controlled tags) and how they are
// written as front matter. Import from vault-convention.js, which re-exports
// everything here.
import { MAX_TAGS, TAG_ALIASES, TOPIC_TAGS, UNDATED } from "./vault-convention-data.js";

// ---------------------------------------------------------------- dates

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// An invalid Date (new Date(NaN)) cannot be formatted (toISOString throws), so it reads as no date.
const textOfDate = (value) => {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : value.toISOString();
  return typeof value === "string" ? value.trim() : "";
};

/** The number of days in a month (1-12) of a year. */
const daysIn = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** True when a year, month and (optional) day name a real calendar day this convention files. */
function isRealDate(year, month, day) {
  const monthOk = month >= 1 && month <= 12 && year >= 1990 && year <= 2200;
  // Date.parse accepts "2026-02-31" and rolls it into March, so the day is
  // checked against the month's real length: a day that does not exist means
  // the date cannot be trusted, and the reference goes to Undated.
  return monthOk && (day === null || (day >= 1 && day <= daysIn(year, month)));
}

function dateParts(value) {
  const text = textOfDate(value);
  const match = text.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (!match || Number.isNaN(Date.parse(text))) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), match[3] ? Number(match[3]) : null];
  return isRealDate(year, month, day) ? { year, month, day } : null;
}

/**
 * The month folder for a stable date (when a thing was made or published,
 * never when it was last edited): `YYYY-MM`, or `Undated` when there is no
 * date or it cannot be read.
 */
export function monthFolder(datedAt) {
  const parts = dateParts(datedAt);
  return parts ? `${parts.year}-${String(parts.month).padStart(2, "0")}` : UNDATED;
}

/** "13 Dec", the day as a person says it, for telling two same-named references apart. */
export function dayLabel(datedAt) {
  const parts = dateParts(datedAt);
  return parts?.day ? `${parts.day} ${MONTHS[parts.month - 1]}` : null;
}

// ---------------------------------------------------------------- tags

/**
 * The topic tag for a site tag already lower-cased and tidied, or null. Only
 * the alias list's own entries count: a tag such as "constructor" or
 * "__proto__" is not looked up on Object.prototype.
 */
const aliasOf = (key) => (Object.hasOwn(TAG_ALIASES, key) ? TAG_ALIASES[key] : null);

/** A site tag as an alias key: no `#`, lower case, single spaces; "" when it is not a string. */
const aliasKey = (raw) => (typeof raw === "string" ? raw.trim().replace(/^#/, "").toLowerCase().replace(/\s+/g, " ") : "");

/**
 * Site tags → controlled topic tags. Answers the tags kept (at most `max`)
 * and the ones that have no verified alias, for the preview report. A tag
 * with no alias is dropped, never invented.
 */
export function topicTagsOf(siteTags, max = MAX_TAGS.reference) {
  const tags = [];
  const unmapped = [];
  for (const raw of Array.isArray(siteTags) ? siteTags : []) {
    const key = aliasKey(raw);
    if (!key) continue;
    const tag = aliasOf(key);
    if (!tag) unmapped.push(raw.trim());
    else if (!tags.includes(tag)) tags.push(tag);
  }
  return { tags: tags.slice(0, max), unmapped };
}

/** True when a tag is on the controlled list. */
export const isTopicTag = (tag) => TOPIC_TAGS.includes(tag);

// ---------------------------------------------------------------- front matter

const yamlValue = (v) => (v === null || v === undefined ? "null" : typeof v === "string" ? JSON.stringify(v) : String(v));

/** One property as YAML lines: a list one item a line, anything else on one line. */
function yamlLines(key, v) {
  if (!Array.isArray(v)) return [`${key}: ${yamlValue(v)}`];
  return v.length === 0 ? [`${key}: []`] : [`${key}:`, ...v.map((x) => `  - ${yamlValue(x)}`)];
}

/**
 * Front matter as YAML, for a caller without Obsidian's stringifyYaml (the
 * scripts and the samples). Strings are double-quoted (valid YAML), lists are
 * one item a line.
 */
export function frontMatterOf(properties) {
  const lines = Object.entries(properties).flatMap(([key, v]) => yamlLines(key, v));
  return `${["---", ...lines, "---"].join("\n")}\n`;
}
