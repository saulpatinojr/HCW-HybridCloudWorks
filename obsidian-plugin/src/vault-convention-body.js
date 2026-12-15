// vault-convention-body.js: how a site reference reads as a note (what opens
// it, where it came from, the source text below). Import from
// vault-convention.js, which re-exports everything here.
import { CONVENTION_VERSION, MAX_TAGS, UNDATED, sourceLabelOf } from "./vault-convention-data.js";
import { cleanTitle, shortTitle } from "./vault-convention-names.js";
import { monthFolder, topicTagsOf } from "./vault-convention-properties.js";

// ---------------------------------------------------------------- structured data

const OBSIDIAN_LINK = /^\[\[/;
const OPENS_STRUCTURE = /^[[{]\s*["{[\]}]/;
// A list of numbers, true, false or null that was cut off ("[1,2,3", "[true",
// "[1"): a value followed by a comma, by the end of the text, or by a closing
// bracket that ends the text. "[1] A footnote" is not one: text follows the "]".
const CUT_OFF_LIST = /^\[\s*(?:-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|true|false|null)\s*(?:,|\]\s*$|$)/i;

function parsesAsJson(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** True when text opens with structured data (a JSON object or list) rather than prose. */
export function opensWithRawData(text) {
  const start = String(text ?? "").trimStart();
  // An Obsidian [[link]] is prose.
  if (!/^[[{]/.test(start) || OBSIDIAN_LINK.test(start)) return false;
  return OPENS_STRUCTURE.test(start) || CUT_OFF_LIST.test(start) || parsesAsJson(start);
}

// ---------------------------------------------------------------- opening paragraph

const BLOCK_BREAK = /\r?\n\s*\r?\n/;
const SKIPPED_BLOCK = /^(#|```|~~~|\||>|---|<)/;

/** True when a block is a paragraph a person would read: words, and not a heading, code, table or data. */
function isReadable(block) {
  const trimmed = block.trim();
  return /\p{L}/u.test(trimmed) && !SKIPPED_BLOCK.test(trimmed) && !opensWithRawData(trimmed);
}

/** The first paragraph a person would read: not a heading, code, table or structured data. */
export function firstCleanParagraph(text, max = 600) {
  const block = String(text ?? "").split(BLOCK_BREAK).find(isReadable);
  return block ? shortTitle(block, max) : "";
}

/**
 * The text without the opening the note already shows. `lead` is the
 * opening, and the block it is compared with is the first readable one,
 * which may come after a heading or code.
 *
 * When the opening is the body's own paragraph (firstCleanParagraph's
 * choice), it may be shortened: that block is taken out, and the rest of its
 * words stay in its place. When the opening is the site's summary (`exact`),
 * the block is taken out only when it is exactly the summary, so a longer
 * paragraph that merely starts with the same words is kept whole. Every
 * other block is kept as it was.
 */
function withoutLead(text, lead, exact = false) {
  const blocks = text.split(BLOCK_BREAK);
  const index = lead ? blocks.findIndex(isReadable) : -1;
  const flat = index < 0 ? "" : cleanTitle(blocks[index]);
  const matches = exact ? flat === lead : flat.startsWith(lead);
  if (!lead || !matches) return text;
  const rest = flat.slice(lead.length).replace(/^[\s,;:–—.-]+/, "");
  blocks.splice(index, 1, ...(rest ? [rest] : []));
  return blocks.join("\n\n").trim();
}

// ---------------------------------------------------------------- the note

const RAW_NOTE =
  "_The source text is stored as structured data and has not been cleaned into prose yet, so it is left out of this note. Open the source link to read it._";

/** The reference's properties, in the order a person reads them. */
function referenceProperties(item, label, url) {
  const dated = monthFolder(item.datedAt) !== UNDATED;
  return {
    title: cleanTitle(item.title),
    tags: topicTagsOf(item.tags, MAX_TAGS.reference).tags,
    hcw_id: item.id,
    hcw_type: "reference",
    hcw_source_label: label,
    ...(url && { hcw_source: url }),
    ...(item.status && { hcw_status: cleanTitle(item.status) }),
    hcw_dated: dated ? item.datedAt : null,
    ...(item.updatedAt && { hcw_updated: item.updatedAt }),
    hcw_reference_truncated: item.truncated === true,
    hcw_convention: CONVENTION_VERSION,
  };
}

/** What opens the note: the site's summary when it is prose, else the body's first clean paragraph. */
function openingOf(summary, item, raw) {
  if (summary && !opensWithRawData(summary)) return summary;
  return raw ? "" : firstCleanParagraph(item.body);
}

/**
 * A site reference as a note: its properties and its body. The body opens
 * with what the thing is (the site's summary, or the first clean paragraph),
 * then where it came from, then the source text under "Source notes".
 * Structured data never opens the note and, by default, is left out. Nothing
 * is invented: no "why it matters" until someone has actually assessed it.
 *
 * `site` is the address the `href` is relative to.
 */
export function encodeReference(item, site = "https://hybridcloudworks.com") {
  const container = item.source?.container;
  const label = sourceLabelOf(container) || "Unknown source";
  const raw = item.bodyFormat === "raw" || opensWithRawData(item.body);
  const summary = cleanTitle(item.summary);
  const opening = openingOf(summary, item, raw);
  const url = item.href ? `${site}${item.href}` : null;
  const properties = referenceProperties(item, label, url);
  const when = properties.hcw_dated === null ? "Undated" : String(item.datedAt).slice(0, 10);
  const lines = opening ? [opening, ""] : [];
  lines.push(`Source: ${url ? `[${label}](${url})` : label} · ${when}`);
  // The opening is not repeated below: the body's own paragraph is taken out,
  // and so is a body paragraph that is exactly the summary.
  const notes = raw ? RAW_NOTE : withoutLead(String(item.body ?? "").trim(), opening, opening === summary);
  if (notes) lines.push("", "## Source notes", "", notes);
  if (!raw && item.truncated) lines.push("", "_The source is longer than the part kept here._");
  return { properties, body: `${lines.join("\n")}\n` };
}
