/**
 * What the Doc Vault's left rail shows: the folders with their counts, the
 * total, the names a Category pull-down offers, and whether a folder can be
 * added on this server. Read from the list answers the page already gets;
 * this hook asks the server nothing itself.
 */
import { useMemo, useState } from 'react';
import { canAddFolders, folderNamesOf, foldersOf, foldersWhileInTrash } from './foldersModel';

const NOTHING_KEPT = { counts: null, folders: null, total: null };

/**
 * The vault's own counts, kept while Trash is on screen (its list answers
 * Trash's). Set while rendering, not in an effect: the rail then never shows
 * a count one paint behind the list beside it. The counts are the vault's as
 * last read, so after a Put back in Trash they are one behind until the vault
 * is opened again. `folders` is the server's folder list, kept the same way;
 * null from a server that sends none.
 *
 * The folder NAMES are not kept behind: a fresh answer for Trash names every
 * folder too, so a folder added or removed while Trash is shown appears on,
 * or leaves, the rail at once (foldersWhileInTrash).
 */
function useVaultCounts({ list, view, loading, listError }) {
  const [kept, setKept] = useState(NOTHING_KEPT);
  if (loading || listError) return kept;
  if (view === 'active') {
    if (kept.counts !== list.counts) {
      setKept({ counts: list.counts, folders: list.folders, total: list.total });
    }
    return kept;
  }
  const folders = foldersWhileInTrash(kept.folders, list.folders);
  if (folders !== kept.folders) setKept({ ...kept, folders });
  return kept;
}

/** Can a folder be added here: yes, not until the next server deploy, or not known yet. */
function newFoldersState(vaultCounts) {
  if (vaultCounts.counts === null) return 'unknown';
  return canAddFolders(vaultCounts) ? 'yes' : 'later';
}

/**
 * @param {{ list: object, view: 'active'|'trash', loading: boolean, listError: unknown }} vault
 *   The page's vault hook (useDocVault).
 * @returns {{
 *   vaultCounts: { counts: object|null, folders: object[]|null, total: number|null },
 *   folders: { name: string, builtIn: boolean, count: number|null }[],
 *   folderNames: string[],
 *   newFolders: 'yes'|'later'|'unknown',
 * }} `folders` is the server's list when it sent one, the built-in
 *   categories from a server that does not yet.
 */
export function useVaultRail(vault) {
  const vaultCounts = useVaultCounts(vault);
  const folders = useMemo(() => foldersOf(vaultCounts), [vaultCounts]);
  const folderNames = useMemo(() => folderNamesOf(vaultCounts), [vaultCounts]);
  return { vaultCounts, folders, folderNames, newFolders: newFoldersState(vaultCounts) };
}
