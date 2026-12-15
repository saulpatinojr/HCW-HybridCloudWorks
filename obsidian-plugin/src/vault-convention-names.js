// vault-convention-names.js: how a vault file is named. Import from
// vault-convention.js, which re-exports everything here.
//
// The file name is for a person: a plain title, with no hash, id, date or
// status. Nothing here renames a file that already exists.
import { MAX_NAME, untitledNameOf } from "./vault-convention-data.js";

const CONTROL = /[\u0000-\u001f\u007f]/g;
// Windows refuses these names for a file whatever comes after the first dot
// ("CON", "con.txt", "COM1 .md"), so the check is on the part before it.
// https://learn.microsoft.com/windows/win32/fileio/naming-a-file#naming-conventions
const DEVICE_STEM = /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?=\s*(?:\.|$))/i;

/** One line of plain text: Unicode-normalised, no control characters, single spaces. */
export function cleanTitle(raw) {
  return String(raw ?? "")
    .normalize("NFC")
    .replace(CONTROL, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The title with every character a file name cannot hold on Windows, macOS
 * or Linux, or that breaks an Obsidian [[link]], swapped for a safe one. A
 * colon reads as a dash; a question mark is dropped (the title property keeps
 * it). A leading dot (a hidden file) is dropped, and a Windows device name
 * gets " note" after it, before any dot: "CON.txt" becomes "CON note.txt".
 */
export function safeName(raw) {
  return cleanTitle(raw)
    .replace(/\s*:\s*/g, " - ")
    .replace(/[/\\|]/g, "-")
    .replace(/"/g, "'")
    .replace(/[<>?*#^[\]]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[.\s-]+/, "")
    .replace(/[.\s]+$/, "")
    .replace(DEVICE_STEM, "$1 note");
}

const CLAUSE_END = /[.;:!?–—](?=\s)|\s-\s|,(?=\s)/g;

/** Where to cut a room of text: the last clause break past 40% of `max`, else the last space, else -1. */
function cutPoint(room, max) {
  let clause = -1;
  for (const match of room.matchAll(CLAUSE_END)) if (match.index >= max * 0.4) clause = match.index;
  return clause > 0 ? clause : room.lastIndexOf(" ");
}

/**
 * Shorten a title to at most `max` characters for a file name. It cuts at the
 * last clause break (a full stop, colon, semicolon, dash or comma followed by
 * a space) that keeps at least 40% of the room, else at the last space, and
 * cuts inside a word only when the title has no space to cut at (one very
 * long word, or a script written without spaces).
 */
export function shortTitle(raw, max = MAX_NAME) {
  const title = cleanTitle(raw);
  const chars = Array.from(title);
  if (chars.length <= max) return title;
  const room = chars.slice(0, max).join("");
  // The character just past the room: a space there means the room ends on a whole word.
  const cut = /\s/.test(chars[max]) ? -1 : cutPoint(room, max);
  return tidyEnd(cut > 0 ? room.slice(0, cut) : room);
}

const tidyEnd = (text) => text.replace(/[\s,;:–—-]+$/, "").replace(/[.\s]+$/, "");

/** The person-readable file name (without `.md`) for a title. Never empty. */
export function humanName(title, max = MAX_NAME) {
  return shortTitle(safeName(title), max) || "Untitled";
}

// Parts of a generated title that a machine added, not a person. Only these
// are taken out; the words a person wrote are left exactly as they were, and
// nothing is guessed (a slug's hyphens stay hyphens).
//
// A generated id is only one of the shapes this estate's programs make: the
// server's `ref_<hex>` (sourceKey), a UUID (randomUUID), or a run of hex
// digits holding at least one digit. Human text after `--`, such as
// "Plan--phase-12", is none of those and stays in the name.
const UUID_SOURCE = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const GENERATED_ID = `(?:ref_[0-9a-f]+|${UUID_SOURCE}|(?=[0-9a-f]*\\d)[0-9a-f]{8,})`;
const MACHINE_PREFIX = /^blog-(?=\S)/i;
const MACHINE_SUFFIX = new RegExp(`\\s*--${GENERATED_ID}$`, "i");
const UUID = new RegExp(`\\b${UUID_SOURCE}\\b`, "gi");
const HASH_TOKEN = /(?<![0-9a-z])(?:ref_)?[0-9a-f]{12,}(?![0-9a-z])/gi;
// A date, with the time a recorder adds after it ("2026-04-30 11-05-53",
// "2026-04-30T11:05:53Z"). The date lives in the month folder and properties.
const DATE_TOKEN =
  /\b(?:19|20)\d{2}-\d{2}(?:-\d{2})?(?:[ T_]\d{1,2}[-:.h]\d{2}(?:[-:.]\d{2})?(?:\.\d+)?Z?)?\b/gi;

/** The title with its machine-added prefix and suffix taken off, as often as they repeat. */
function withoutMachineEnds(text) {
  let rest = text;
  for (let before = null; before !== rest; ) {
    before = rest;
    rest = rest.replace(MACHINE_PREFIX, "").replace(MACHINE_SUFFIX, "").trim();
  }
  return rest;
}

/**
 * The plain file name (without `.md`) for a title: the machine-added parts (a
 * `blog-` prefix, a `--ref_<hash>` or `--<id>` suffix, a hash, an id, a date
 * or timestamp) taken out, then made safe and short. The words a person wrote
 * keep their own spelling and capitals. Answers "" when nothing a person
 * wrote is left, so each caller decides what to do then.
 */
export function plainName(title) {
  const text = withoutMachineEnds(cleanTitle(title))
    .replace(UUID, " ")
    .replace(HASH_TOKEN, " ")
    .replace(DATE_TOKEN, " ")
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-_–—,;:.]+|[\s\-_–—,;:]+$/g, "");
  const name = /[\p{L}\p{N}]/u.test(text) ? shortTitle(safeName(text)) : "";
  return isGoodName(name) ? name : "";
}

/**
 * The file name (without `.md`) for a generated reference: its plain name
 * (see plainName), or the source's untitled name when nothing a person wrote
 * is left.
 */
export function referenceName(title, container) {
  return plainName(title) || untitledNameOf(container) || "Untitled";
}

// ---------------------------------------------------------------- checks

const HASHLIKE = new RegExp(
  `(?:^|[^0-9a-z])(?:ref_)?[0-9a-f]{12,}(?:$|[^0-9a-z])|${UUID_SOURCE}|--${GENERATED_ID}$`,
  "i",
);
const DATELIKE = /\b(?:19|20)\d{2}-\d{2}(?:-\d{2})?\b/;

/** Each rule a name is held to: a test that is true when the name breaks it, and the sentence that says so. */
const NAME_RULES = [
  [(name) => HASHLIKE.test(name), () => "the name holds a hash or id; keep that in the hcw_id property"],
  [(name, o) => !o.orderMatters && DATELIKE.test(name), () => "the name holds a date; keep dates in the properties"],
  [(name) => /^blog-/i.test(name), () => "the name starts with blog-; the type belongs in the properties"],
  [(name, o) => Array.from(name).length > o.max + 12, (o) => `the name is longer than about ${o.max} characters`],
  [(name) => /^\./.test(name), () => "the name starts with a dot, which hides the file"],
  [(name) => /[.\s]$/.test(name), () => "the name ends with a dot or space, which Windows cannot keep"],
  [(name) => DEVICE_STEM.test(name), () => "the name is a device name Windows reserves (CON, NUL, COM1 and the like)"],
  [
    (name) => /[<>:"/\\|?*#^[\]\u0000-\u001f]/.test(name),
    () => "the name holds a character a file name or link cannot",
  ],
];

/**
 * What is wrong with a file name (without `.md`) under this convention, as
 * plain sentences; empty when nothing is. The idea checker and the tests use
 * it; it never renames anything.
 */
export function nameProblems(name, { max = MAX_NAME, orderMatters = false } = {}) {
  if (!cleanTitle(name)) return ["the name is empty"];
  const options = { max, orderMatters };
  return NAME_RULES.filter(([breaks]) => breaks(name, options)).map(([, say]) => say(options));
}

/** True when a name is non-empty and breaks no rule. */
export const isGoodName = (name, options) => Boolean(name) && nameProblems(name, options).length === 0;
