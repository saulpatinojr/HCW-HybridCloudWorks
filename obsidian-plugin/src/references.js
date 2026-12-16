import { hash, notePath } from "./notes.js";
import { LEGACY_REFERENCE_FOLDER } from "./vault-convention-data.js";
import {
  encodeReference,
  frontMatterOf,
  referencePath,
  sourceLabelOf,
} from "./vault-convention.js";

// The oldest reference format the site must answer with before a NEW
// reference is filed under Reference/<Source>/<YYYY-MM or Undated>/. Format 2
// is the first that sends `datedAt` (the date a thing was made or published)
// and `bodyFormat`. An older site sends neither, and filing by a missing date
// would pin every new reference in Undated for good, so against an older site
// new references keep the old HCW/Site path (docs/standards/vault-convention.md,
// "Known differences", item 2).
export const CONVENTION_REFERENCE_FORMAT = 2;

/** True when a page of references comes from a site that sends the dates new paths need. */
export const usesConvention = (page) =>
  Number(page?.referenceFormat) >= CONVENTION_REFERENCE_FORMAT;

/** A reference as a note under the vault convention: its properties, then its body. */
export function conventionText(item) {
  const { properties, body } = encodeReference(item);
  return `${frontMatterOf(properties)}${body}`;
}

// The text for a reference, in the format its file was first written in. A
// file keeps that format for good, so a server upgrade never rewrites an old
// HCW/Site reference into the new layout (or moves it).
const textOf = (engine, item, format) =>
  format === CONVENTION_REFERENCE_FORMAT
    ? conventionText(item)
    : engine.files.encode({ ...item, type: "reference" }, "");

// Every path already in use, for choosing a new reference's path: each file
// and folder in the vault, and every path pinned in plugin state (a pinned
// file the person has deleted still owns its path). Read once per sync and
// added to as new references are written. referencePath compares them
// without regard to case.
function takenPaths(engine, run) {
  run.taken ||= [
    ...engine.files.paths(),
    ...Object.values(engine.state.references).map((e) => e.path),
    ...Object.values(engine.state.entries).map((e) => e.path),
  ];
  return run.taken;
}

const sameName = (path) => path.normalize("NFC").toLowerCase();

/**
 * `path` with each of its folders spelt the way the vault already spells it.
 * Windows and macOS treat `reference/` and `Reference/` as one folder, so a
 * folder that differs only in case is reused rather than created a second
 * time (Obsidian looks folders up by exact case, and creating the twin would
 * fail and stop the sync). The file name itself is left as chosen.
 */
export function inExistingFolders(path, taken) {
  const spelling = new Map();
  for (const p of taken) if (!spelling.has(sameName(p))) spelling.set(sameName(p), p);
  const parts = path.split("/");
  const name = parts.pop();
  let folder = "";
  for (const part of parts) {
    const wanted = folder ? `${folder}/${part}` : part;
    folder = spelling.get(sameName(wanted)) ?? wanted;
  }
  return folder ? `${folder}/${name}` : name;
}

/**
 * True when `raw` is still a note this plugin wrote for reference `id`: its
 * properties carry that `hcw_id`. A person's own note at the same path does
 * not, so it is never taken for an edited copy and replaced.
 */
export function holdsReference(raw, id) {
  const block = String(raw).match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || "";
  const line = block.split(/\r?\n/).find((l) => /^hcw_id\s*:/.test(l));
  if (!line) return false;
  const value = line.replace(/^hcw_id\s*:\s*/, "").trim().replace(/^(["'])(.*)\1$/, "$2");
  return value === id;
}

// A reference the plugin has never written, from a site that sends dates:
// its path is worked out once by the convention and pinned in state. It is
// written only where nothing exists yet (expected text null), so a note a
// person made is never overwritten or taken over, even one that appeared
// after the vault was listed. The pin is saved at once, so a sync cut short
// after the write cannot write the same reference again as "(2)".
async function writeNewReference(engine, item, run) {
  // A source this plugin has no folder for yet is left for a newer plugin
  // rather than guessed at; it is not written or pinned, and it is reported.
  if (!sourceLabelOf(item.source?.container)) {
    run.problems.push("a reference from a source this plugin version has no folder for was left out; update the plugin");
    return;
  }
  const taken = takenPaths(engine, run);
  const path = inExistingFolders(referencePath(item, taken), taken);
  const encoded = conventionText(item);
  await engine.files.compareAndWrite(path, null, encoded);
  taken.push(path);
  engine.state.references[item.id] = {
    path,
    hash: hash(encoded),
    format: CONVENTION_REFERENCE_FORMAT,
  };
  await engine.persist();
}

// A new-layout reference whose file is gone, or whose path now holds a note
// that is not this reference (the person deleted it and made their own note
// there): the pin is dropped and the reference is written again as a new
// one, at a free name. The person's note is left exactly as it is.
async function repinReference(engine, item, run, old, raw) {
  delete engine.state.references[item.id];
  // A file that is gone frees its name again; an occupied path stays taken.
  if (raw === null && run.taken) run.taken = run.taken.filter((p) => p !== old.path);
  await writeNewReference(engine, item, run);
}

// A file this plugin wrote for `item` that no pin in state points at,
// because the plugin's record was lost or replaced (a reinstall, or a vault
// copied from another computer). Without this, the next sync would write a
// second copy. It looks in the month folder the new layout would use, then in
// HCW/Site (the name for today's title first, then any name ending
// `--<id>.md`), and takes a file back only when its properties still carry
// that `hcw_id`, so a person's own note is never taken. Its hash is unknown,
// so the refresh below cannot tell a local edit from older site text, and
// keeps a recovery copy of any taken-back file whose text it replaces.
async function unpinnedCopy(engine, item, run) {
  const taken = takenPaths(engine, run);
  const holds = async (path) => {
    const raw = await engine.files.read(path);
    return raw !== null && holdsReference(raw, item.id);
  };
  if (run.convention && sourceLabelOf(item.source?.container)) {
    const folder = sameName(referencePath(item).replace(/[^/]*$/, ""));
    for (const path of taken) {
      const name = sameName(path);
      const inFolder = name.startsWith(folder) && !name.slice(folder.length).includes("/");
      if (inFolder && name.endsWith(".md") && (await holds(path)))
        return { path, hash: null, format: CONVENTION_REFERENCE_FORMAT };
    }
  }
  const prefix = sameName(`${LEGACY_REFERENCE_FOLDER}/`);
  const suffix = sameName(`--${item.id}.md`);
  const named = taken.filter((p) => sameName(p).startsWith(prefix) && sameName(p).endsWith(suffix));
  for (const path of [notePath(item, "Site"), ...named])
    if (await holds(path)) return { path, hash: null };
  return null;
}

// Write one site reference. A reference already written keeps its pinned
// path for good: a later title change on the site changes the title inside
// the note, never the file name. A local edit to the old copy is preserved as
// a recovery copy before it is replaced.
async function refreshReference(engine, item, run) {
  let old = engine.state.references[item.id];
  if (!old) {
    old = await unpinnedCopy(engine, item, run);
    if (!old && run.convention) return writeNewReference(engine, item, run);
  }
  // A note written in the new format by a newer site is left as it is while
  // the site answers in the old format (a site rolled back): rewriting it
  // without the date would put wrong facts in it. It is still kept.
  const isNew = old?.format === CONVENTION_REFERENCE_FORMAT;
  if (isNew && !run.convention) return;
  const path = old?.path || notePath(item, "Site");
  const raw = await engine.files.read(path);
  if (isNew && (raw === null || !holdsReference(raw, item.id)))
    return repinReference(engine, item, run, old, raw);
  const encoded = textOf(engine, item, old?.format);
  // A taken-back file (hash unknown) counts as edited when it differs from the new text.
  const edited = old && raw !== null && (old.hash === null ? raw !== encoded : hash(raw) !== old.hash);
  if (edited) await engine.preserve(item, raw, item.id);
  if (raw !== encoded) await engine.files.compareAndWrite(path, raw, encoded);
  engine.state.references[item.id] = { ...old, path, hash: hash(encoded) };
}

// Run one step for one reference. A failure (a clash, a note changed while
// the sync ran) is reported and the sync carries on with the next reference,
// so one stuck note never stops the rest or the clean-up.
async function contained(run, step) {
  try {
    await step();
  } catch (error) {
    run.problems.push(error?.message || "a reference could not be written");
  }
}

// Remove the references the site no longer lists, keeping a recovery copy of
// any that were edited locally. A new-layout path that now holds a note which
// is not this reference (the person deleted it and made their own note with
// the same name) is left exactly as it is: only the pin is forgotten.
async function dropMissingReferences(engine, seen, run) {
  for (const [id, entry] of Object.entries(engine.state.references)) {
    if (seen.has(id)) continue;
    await contained(run, async () => {
      const raw = await engine.files.read(entry.path);
      if (entry.format === CONVENTION_REFERENCE_FORMAT && raw !== null && !holdsReference(raw, id)) {
        delete engine.state.references[id];
        return;
      }
      if (raw !== null && hash(raw) !== entry.hash)
        await engine.preserve({ title: id }, raw, id);
      if (raw !== null) await engine.files.trashIfUnchanged(entry.path, raw);
      delete engine.state.references[id];
    });
  }
}
// Page through the site's references. Missing ones are removed only when
// the site says its index is complete. A reference that failed is still
// counted as seen, so it is never removed for failing. Answers the problems
// met, one plain sentence each, for the sync's status line.
export async function syncReferences(engine) {
  let cursor = null;
  const seen = new Set();
  let complete = true;
  const run = { taken: null, convention: false, problems: [] };
  do {
    const page = await engine.api.references(cursor);
    complete &&= page.indexComplete;
    run.convention = usesConvention(page);
    for (const item of page.items) {
      seen.add(item.id);
      await contained(run, () => refreshReference(engine, item, run));
    }
    await engine.persist();
    cursor = page.cursor;
  } while (cursor);
  if (complete) await dropMissingReferences(engine, seen, run);
  await engine.persist();
  for (const problem of run.problems) engine.report(`Reference skipped: ${problem}`);
  return run.problems;
}
