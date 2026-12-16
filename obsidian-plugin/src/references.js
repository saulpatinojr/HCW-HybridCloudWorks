import { hash, notePath } from "./notes.js";
import {
  CONVENTION_REFERENCE_FORMAT,
  holdsReference,
  inExistingFolders,
  takenPaths,
  unpinnedCopy,
} from "./reference-lookup.js";
import {
  encodeReference,
  frontMatterOf,
  referencePath,
  sourceLabelOf,
} from "./vault-convention.js";

export { CONVENTION_REFERENCE_FORMAT };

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
  // A taken-back file that changed into something else since it was found
  // (deleted, or replaced by a person's own note) is not written over.
  const stillHeld = raw !== null && holdsReference(raw, item.id);
  if (old?.hash === null && !stillHeld)
    return run.convention ? writeNewReference(engine, item, run) : undefined;
  // With no record and an older site, the old-layout path may already hold a
  // note that is not this reference: it is left alone, never written over.
  if (!old && raw !== null && !stillHeld) {
    run.problems.push("a reference was left out because a note of yours already has its file name");
    return;
  }
  if (isNew && !stillHeld)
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
