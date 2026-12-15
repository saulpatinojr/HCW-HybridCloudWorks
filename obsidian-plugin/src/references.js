import { hash, notePath } from "./notes.js";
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

// A reference the plugin has never written, from a site that sends dates:
// its path is worked out once by the convention and pinned in state. It is
// written only where nothing exists yet (expected text null), so a note a
// person made is never overwritten or taken over, even one that appeared
// after the vault was listed.
async function writeNewReference(engine, item, run) {
  // A source this plugin has no folder for yet is left for a newer plugin
  // rather than guessed at; it is not written or pinned.
  if (!sourceLabelOf(item.source?.container)) return;
  const taken = takenPaths(engine, run);
  const path = referencePath(item, taken);
  const encoded = conventionText(item);
  await engine.files.compareAndWrite(path, null, encoded);
  taken.push(path);
  engine.state.references[item.id] = {
    path,
    hash: hash(encoded),
    format: CONVENTION_REFERENCE_FORMAT,
  };
}

// Write one site reference. A reference already written keeps its pinned
// path for good: a later title change on the site changes the title inside
// the note, never the file name. A local edit to the old copy is preserved as
// a recovery copy before it is replaced.
async function refreshReference(engine, item, run) {
  const old = engine.state.references[item.id];
  if (!old && run.convention) return writeNewReference(engine, item, run);
  // A note written in the new format by a newer site is left as it is while
  // the site answers in the old format (a site rolled back): rewriting it
  // without the date would put wrong facts in it. It is still kept.
  if (old?.format === CONVENTION_REFERENCE_FORMAT && !run.convention) return;
  const path = old?.path || notePath(item, "Site");
  const raw = await engine.files.read(path);
  if (old && raw !== null && hash(raw) !== old.hash)
    await engine.preserve(item, raw, item.id);
  const encoded = textOf(engine, item, old?.format);
  if (raw !== encoded) await engine.files.compareAndWrite(path, raw, encoded);
  engine.state.references[item.id] = { ...old, path, hash: hash(encoded) };
}
// Remove the references the site no longer lists, keeping a recovery copy of
// any that were edited locally.
async function dropMissingReferences(engine, seen) {
  for (const [id, entry] of Object.entries(engine.state.references)) {
    if (seen.has(id)) continue;
    const raw = await engine.files.read(entry.path);
    if (raw !== null && hash(raw) !== entry.hash)
      await engine.preserve({ title: id }, raw, id);
    if (raw !== null) await engine.files.trashIfUnchanged(entry.path, raw);
    delete engine.state.references[id];
  }
}
// Page through the site's references. Missing ones are removed only when
// the site says its index is complete.
export async function syncReferences(engine) {
  let cursor = null;
  const seen = new Set();
  let complete = true;
  const run = { taken: null, convention: false };
  do {
    const page = await engine.api.references(cursor);
    complete &&= page.indexComplete;
    run.convention = usesConvention(page);
    for (const item of page.items) {
      seen.add(item.id);
      await refreshReference(engine, item, run);
    }
    await engine.persist();
    cursor = page.cursor;
  } while (cursor);
  if (complete) await dropMissingReferences(engine, seen);
  await engine.persist();
}
