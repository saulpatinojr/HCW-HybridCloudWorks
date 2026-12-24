/**
 * The Doc Vault rail's folders while Trash is on screen. A pure function, no
 * React; foldersModel.js has the other folder rules.
 */

/**
 * The rail's folders while Trash is shown. Trash's list answer names every
 * folder too, but its counts are Trash's, so only the names are taken from
 * it: a folder added while Trash is shown appears (empty, as a new folder
 * is), one removed goes, one renamed shows its new name with the count it
 * had, and every other folder keeps the count the vault last answered. A
 * folder's "rename not finished" mark is taken from Trash's answer too.
 * Answers `kept` itself when the names are the same, so the page has nothing
 * to draw again.
 * @param {{ name: string, builtIn: boolean, count: number|null }[]|null} kept
 *   The folders as the vault last answered them.
 * @param {{ name: string, builtIn: boolean }[]|null} inTrash The folders
 *   Trash's answer names; null from a server that sends none.
 */
export function foldersWhileInTrash(kept, inTrash) {
  if (!Array.isArray(inTrash) || !Array.isArray(kept)) return kept;
  const unfinished = (row) => row.renaming === true;
  const same =
    inTrash.length === kept.length &&
    inTrash.every(
      (row, at) => row.name === kept[at].name && unfinished(row) === unfinished(kept[at])
    );
  if (same) return kept;
  const counts = new Map(kept.map((row) => [row.name, row.count]));
  // The same folders but for one name in one place: that folder was renamed, and keeps its count.
  const renamed =
    inTrash.length === kept.length &&
    inTrash.filter((row, at) => row.name !== kept[at].name).length === 1;
  return inTrash.map((row, at) => ({
    name: row.name,
    builtIn: row.builtIn,
    count: counts.get(row.name) ?? (renamed ? kept[at].count : 0),
    // Whether its rename is finished is the server's to say, in every answer.
    ...(unfinished(row) ? { renaming: true } : {}),
  }));
}
