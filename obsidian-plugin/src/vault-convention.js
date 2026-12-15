// vault-convention.js: the one set of rules for how files in the HCW
// Obsidian vault are named, filed, tagged and laid out. The rules in words,
// and the list of every creator, are on docs/standards/vault-convention.md;
// this file is the code that page describes, written once so the plugin, the
// idea scripts and the server's tests all use the same rules.
//
// The short version: the file name is for a person, the identity is in the
// properties. A name is a plain title (no hash, id, date or status), the
// folder says what the file is for, and `hcw_id` and the other properties
// carry what a program needs.
//
// Import everything from this file. The rules are kept in small sibling
// files so each part stays easy to read, and this file re-exports them all:
//   vault-convention-data.js        folders, labels, tags, limits, creators
//   vault-convention-names.js       file names and the name checker
//   vault-convention-properties.js  dates, month folders, tags, front matter
//   vault-convention-body.js        how a reference reads as a note
// This file adds the paths, the note checker and the preview report.
//
// Pure: no file, network or Obsidian calls, so Node scripts and tests can
// import it as it is. Nothing here renames a file that already exists; a
// caller uses these rules only for a file it has never written.
import { MAX_TAGS, PURPOSE_FOLDERS, SOURCE_LABELS, UNDATED, CONVENTION_VERSION, sourceLabelOf } from "./vault-convention-data.js";
import { humanName, isGoodName, nameProblems, referenceName, safeName } from "./vault-convention-names.js";
import { dayLabel, isTopicTag, monthFolder, topicTagsOf } from "./vault-convention-properties.js";
import { opensWithRawData } from "./vault-convention-body.js";

export * from "./vault-convention-data.js";
export * from "./vault-convention-names.js";
export * from "./vault-convention-properties.js";
export * from "./vault-convention-body.js";

// ---------------------------------------------------------------- paths

/** The names to try for a reference, in order: the plain name, then by day and status, then numbered. */
function candidateNames(base, item) {
  const facts = [dayLabel(item.datedAt), safeName(item.status || "")].filter(Boolean);
  // A day or status that would make a name the checker refuses (too long, or
  // a status holding a date or an id) is skipped, so a numbered name is used.
  const named = facts.map((fact) => `${base} (${fact})`).filter((name) => isGoodName(name));
  const candidates = [base, ...named];
  for (let n = 2; candidates.length < 1000; n++) candidates.push(`${base} (${n})`);
  return candidates;
}

/**
 * The first name (without `.md`) from `base` that no file in `takenNames`
 * already has, by the same clash rule as a reference: the plain name, then
 * the day (`facts.datedAt`), then the status (`facts.status`), then `(2)`,
 * `(3)`. `takenNames` are names without `.md`, compared without regard to
 * case. The promotion script uses it for a new draft in `Drafts/`.
 */
export function freeName(base, facts = {}, takenNames = []) {
  // Compared in one Unicode form and without case, as macOS and Windows file systems do.
  const fold = (name) => String(name).normalize("NFC").toLowerCase();
  const used = new Set([...takenNames].map(fold));
  const name = candidateNames(base, facts).find((candidate) => !used.has(fold(candidate)));
  if (!name) throw new Error("Too many files share this name in one folder.");
  return name;
}

/**
 * The path for a site reference the plugin has never written.
 *
 * `item` carries `title`, `source.container`, and `datedAt` (a stable date,
 * or null). `taken` is every path already in use in the vault or pinned in
 * plugin state; it is compared without regard to case, because Windows and
 * macOS treat `Note.md` and `note.md` as one file.
 *
 * A clash is settled without a hash: the source and month folders first,
 * then the day, then the status, then a small number, `(2)`, `(3)`. The path
 * is worked out once; the caller pins it, and a later title change on the
 * site changes only the `title` property.
 */
export function referencePath(item, taken = []) {
  const label = sourceLabelOf(item?.source?.container);
  if (!label)
    throw new Error("This source has no folder in the vault convention yet. Add it to SOURCE_LABELS first.");
  const folder = `${PURPOSE_FOLDERS.reference}/${label}/${monthFolder(item.datedAt)}`;
  // Compared without regard to case, and with accents in one Unicode form
  // (macOS can store "é" as two characters), so one file never gets two names.
  const sameName = (path) => path.normalize("NFC").toLowerCase();
  const used = new Set([...taken].map(sameName));
  const base = referenceName(item.title, item.source.container);
  const path = candidateNames(base, item)
    .map((name) => `${folder}/${name}.md`)
    .find((candidate) => !used.has(sameName(candidate)));
  if (!path) throw new Error("Too many references share this title in one month.");
  return path;
}

/** Hermes's agent work: `Hermes/Inbox/<title>.md`, or `Hermes/<Project>/<title>.md`. */
export function hermesPath(title, project = null) {
  const folder = project ? `${PURPOSE_FOLDERS.hermes}/${humanName(project)}` : PURPOSE_FOLDERS.hermesInbox;
  return `${folder}/${humanName(title)}.md`;
}

// ---------------------------------------------------------------- checks

const SOURCE_FOLDERS = Object.values(SOURCE_LABELS);
const isSourceFolder = (folder) => SOURCE_FOLDERS.includes(folder);

/** Each part a reference path must have: Reference/<Source>/<YYYY-MM or Undated>/<name>.md. */
const REFERENCE_PATH_PARTS = [
  (parts) => parts.length === 4,
  (parts) => parts[0] === PURPOSE_FOLDERS.reference,
  (parts) => isSourceFolder(parts[1]),
  // The same date rules as monthFolder: "2026-99" or "1980-01" is not a month folder.
  (parts) => parts[2] === UNDATED || monthFolder(parts[2]) === parts[2],
  (parts) => parts[3].endsWith(".md"),
];

/** What is wrong with a reference path; empty when nothing is. */
function pathProblems(path) {
  const parts = String(path).split("/");
  if (!REFERENCE_PATH_PARTS.every((check) => check(parts)))
    return ["the path is not Reference/<Source>/<YYYY-MM or Undated>/<name>.md"];
  return nameProblems(parts[3].slice(0, -3));
}

/**
 * The tags property as a list: a list as it is, one tag written on its own
 * (`tags: Azure`) as a list of one, and no property as none. Anything else
 * (a number, an object) is null, which the checker reports.
 */
function tagListOf(value) {
  if (value === undefined || value === null) return [];
  if (typeof value === "string") return [value];
  return Array.isArray(value) ? value : null;
}

/** What is wrong with a reference's tags; empty when nothing is. */
function tagProblems(properties) {
  const tags = tagListOf(properties?.tags);
  if (!tags) return ["the tags property is not a list of tags"];
  const problems = tags.length > MAX_TAGS.reference ? [`more than ${MAX_TAGS.reference} tags`] : [];
  for (const tag of tags) if (!isTopicTag(tag)) problems.push(`the tag "${tag}" is not on the controlled list`);
  return problems;
}

/** What is wrong with a reference's source property: missing, or naming another source than its folder. */
function sourceLabelProblems(path, properties) {
  const label = properties?.hcw_source_label;
  if (!label) return ["the source property is missing"];
  const folder = String(path).split("/")[1];
  // A path with no source folder is already reported by pathProblems.
  if (!isSourceFolder(folder) || label === folder) return [];
  return [`the source property "${label}" does not match the folder "${folder}"`];
}

/** What is wrong with a reference note's path and properties; empty when nothing is. */
export function referenceProblems(path, properties, body) {
  const problems = pathProblems(path);
  if (!properties?.hcw_id) problems.push("the hcw_id property is missing");
  problems.push(...sourceLabelProblems(path, properties));
  problems.push(...tagProblems(properties));
  if (opensWithRawData(body)) problems.push("the note opens with structured data, not prose");
  return problems;
}

/** One item's line in the preview report, written into `report`. */
function previewItem(report, item, used) {
  const path = referencePath(item, used);
  used.push(path);
  const base = referenceName(item.title, item.source?.container);
  if (!path.endsWith(`/${base}.md`)) report.collisions.push({ id: item.id, path, wanted: base });
  if (monthFolder(item.datedAt) === UNDATED) report.undated.push(item.id);
  const { tags, unmapped } = topicTagsOf(item.tags);
  if (unmapped.length) report.unmappedTags.push({ id: item.id, tags: unmapped });
  report.planned.push({ id: item.id, path, tags });
}

/**
 * A dry run for a set of references: where each would go, and what needs a
 * person's eye (clashes, undated items, unmapped tags, blockers). It moves
 * nothing; it is the report shape a later, separately approved clean-up
 * reads before it touches a file.
 */
export function previewReport(items, taken = []) {
  const used = [...taken];
  const report = { version: CONVENTION_VERSION, planned: [], collisions: [], undated: [], unmappedTags: [], blockers: [] };
  for (const item of items) {
    try {
      previewItem(report, item, used);
    } catch (error) {
      report.blockers.push({ id: item.id, reason: error.message });
    }
  }
  return report;
}
