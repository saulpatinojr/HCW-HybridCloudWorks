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

/** The Markdown notes that may be enrolled: not enrolled already, and not
 * in the HCW/ folders the plugin writes itself. Sorted, so the list and the
 * confirmation read in the same order every time. */
export function enrollCandidates(paths, entries) {
  const known = new Set(Object.values(entries || {}).map((e) => e.path));
  return [...new Set(paths)]
    .filter((p) => !known.has(p) && !p.startsWith("HCW/"))
    .sort();
}

/** Every folder that holds a candidate, with its parents and the vault's
 * top level, each with how many candidates it holds (subfolders included).
 * Sorted so a parent comes straight before its subfolders. */
export function candidateFolders(candidates) {
  const counts = new Map([[ROOT, candidates.length]]);
  for (const path of candidates) {
    const parts = folderOf(path).split("/").filter(Boolean);
    for (let i = 1; i <= parts.length; i++) {
      const folder = parts.slice(0, i).join("/");
      counts.set(folder, (counts.get(folder) || 0) + 1);
    }
  }
  return [...counts]
    .map(([folder, count]) => ({ folder, count }))
    .sort((a, b) => (a.folder < b.folder ? -1 : a.folder > b.folder ? 1 : 0));
}

/** "none", "some" or "all": how much of a folder's candidates is selected.
 * "some" is the partial state the folder row shows. */
export function folderState(selected, candidates, folder) {
  let inside = 0,
    picked = 0;
  for (const path of candidates)
    if (isUnder(path, folder)) {
      inside++;
      if (selected.has(path)) picked++;
    }
  if (!picked) return "none";
  return picked === inside ? "all" : "some";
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

/** A folder's name as the owner reads it. */
export const folderLabel = (folder) =>
  folder === ROOT ? "Vault top level" : folder;
