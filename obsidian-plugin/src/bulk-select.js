// The selection rules behind "Choose existing notes": which notes can be
// enrolled, how a folder toggle selects them, and what the confirmation
// step says. Pure functions over paths, so they are tested without Obsidian.
//
// A folder toggle is only a quick way to tick many note toggles: the
// selection is always one set of note paths, and enrolling it goes through
// the same SyncEngine.enroll as a single note.

/** The vault's top level, shown as a folder so the owner can pick every
 * remaining candidate at once. */
export const ROOT = "";

/** The folder a vault path is in: ROOT for a note at the top level. */
export const folderOf = (path) => {
  const cut = path.lastIndexOf("/");
  return cut < 0 ? ROOT : path.slice(0, cut);
};

/** True when `path` is in `folder` or any folder below it. */
export const isUnder = (path, folder) =>
  folder === ROOT || path.startsWith(`${folder}/`);

/** The Markdown notes that may be enrolled: not enrolled already, not in
 * the HCW/ folders the plugin writes itself, and not a site reference the
 * plugin downloaded (Reference/<Source>/<month>, recorded in `references`):
 * enrolling a downloaded copy would send the site's own text back to it as a
 * new note. Sorted, so the list and the confirmation read in the same order
 * every time. */
export function enrollCandidates(paths, entries, references) {
  const known = new Set(
    [...Object.values(entries || {}), ...Object.values(references || {})].map(
      (e) => e.path,
    ),
  );
  return [...new Set(paths)]
    .filter((p) => !known.has(p) && !p.startsWith("HCW/"))
    .sort();
}

// The folder and every folder above it, the vault's top level first.
function foldersAbove(path) {
  const parts = folderOf(path).split("/").filter(Boolean);
  return [ROOT, ...parts.map((_, i) => parts.slice(0, i + 1).join("/"))];
}

// How many of `paths` each folder holds, subfolders included.
function countPerFolder(paths) {
  const counts = new Map([[ROOT, 0]]);
  for (const path of paths)
    for (const folder of foldersAbove(path))
      counts.set(folder, (counts.get(folder) || 0) + 1);
  return counts;
}

/** Every folder that holds a candidate, with its parents and the vault's
 * top level, each with how many candidates it holds (subfolders included).
 * Sorted so a parent comes straight before its subfolders. */
export function candidateFolders(candidates) {
  return [...countPerFolder(candidates)]
    .map(([folder, count]) => ({ folder, count }))
    .sort((a, b) => (a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : 0));
}

/** How many selected candidates each folder holds, subfolders included, in
 * one pass over the selection, so redrawing every folder row stays quick in
 * a large vault. A folder with none selected reads 0 or is absent. */
export function selectedPerFolder(selected, candidates) {
  return countPerFolder(candidates.filter((p) => selected.has(p)));
}

/** Select (on) or clear (off) every candidate in `folder`, subfolders
 * included. Only candidates are ever added, so a folder toggle cannot pick
 * an enrolled note or one under HCW/. Changes `selected` in place. */
export function setFolder(selected, candidates, folder, on) {
  for (const path of candidates)
    if (isUnder(path, folder)) {
      if (on) selected.add(path);
      else selected.delete(path);
    }
  return selected;
}

/** What the confirmation step names: each folder holding a selected note,
 * with how many of its own notes are selected out of how many it offers,
 * and the exact total. Only candidates count. */
export function selectionSummary(selected, candidates) {
  const groups = new Map();
  let total = 0;
  for (const path of candidates) {
    const folder = folderOf(path);
    const group = groups.get(folder) || { folder, selected: 0, offered: 0 };
    group.offered++;
    if (selected.has(path)) {
      group.selected++;
      total++;
    }
    groups.set(folder, group);
  }
  return {
    total,
    folders: [...groups.values()].filter((g) => g.selected),
  };
}

/** What a folder row says, and whether its toggle shows on, from how many
 * candidates it holds and how many of them are selected. "Partly selected"
 * is the partial state. */
export function folderRow(count, picked) {
  if (picked && picked < count)
    return { on: false, text: `Partly selected: ${picked} of ${count} notes` };
  return { on: picked > 0, text: `${picked} of ${count} notes selected` };
}

/** A folder's name as the owner reads it. */
export const folderLabel = (folder) =>
  folder === ROOT ? "Vault top level" : folder;
