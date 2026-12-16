// Finding the files the plugin already holds for site references: the
// paths in use, a folder spelt the way the vault spells it, whether a file is
// still a given reference, and a copy whose record in the plugin was lost.
import { hash, notePath } from "./notes.js";
import { LEGACY_REFERENCE_FOLDER } from "./vault-convention-data.js";
import { referencePath, sourceLabelOf } from "./vault-convention.js";

// The oldest reference format the site must answer with before a NEW
// reference is filed under Reference/<Source>/<YYYY-MM or Undated>/. Format 2
// is the first that sends `datedAt` (the date a thing was made or published)
// and `bodyFormat`. An older site sends neither, and filing by a missing date
// would pin every new reference in Undated for good, so against an older site
// new references keep the old HCW/Site path (docs/standards/vault-convention.md,
// "Known differences", item 2).
export const CONVENTION_REFERENCE_FORMAT = 2;

// Every path already in use, for choosing a new reference's path: each file
// and folder in the vault, and every path pinned in plugin state (a pinned
// file the person has deleted still owns its path). Read once per sync and
// added to as new references are written. referencePath compares them
// without regard to case.
export function takenPaths(engine, run) {
  run.taken ||= [
    ...engine.files.paths(),
    ...Object.values(engine.state.references).map((e) => e.path),
    ...Object.values(engine.state.entries).map((e) => e.path),
  ];
  return run.taken;
}

export const sameName = (path) => path.normalize("NFC").toLowerCase();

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

// A file this plugin wrote for `item` that no pin in state points at,
// because the plugin's record was lost or replaced (a reinstall, or a vault
// copied from another computer). Without this, the next sync would write a
// second copy. It looks in the month folder the new layout would use, then in
// HCW/Site (the name for today's title first, then any name ending
// `--<id>.md`), and takes a file back only when its properties still carry
// that `hcw_id`, so a person's own note is never taken. Its hash is unknown,
// so the refresh below cannot tell a local edit from older site text, and
// keeps a recovery copy of any taken-back file whose text it replaces.
export async function unpinnedCopy(engine, item, run) {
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

