/**
 * What the Doc Vault page does around a change to the owner's folders: add,
 * remove and rename (useVaultFolders.js and useFolderRename.js send the
 * requests). A folder's name is held in more places than the rail: the
 * list's filter, an open form's Category, and the open document. When a
 * folder is removed or renamed, each of those follows here, so the page
 * never shows a name that is gone and never needs a reload by hand.
 */
import { useCallback, useEffect, useRef } from 'react';
import { useVaultFolders } from './useVaultFolders';
import { useFolderRename } from './useFolderRename';

/**
 * @param {{
 *   reload: () => unknown,
 *   toast: (message: object) => void,
 *   filters: { category: string },
 *   setFilters: (update: (before: object) => object) => void,
 *   vault: { current: { document: { id: string, category: string } }|null, open: (id: string) => unknown },
 *   editor: { recategorize: (from: string, to: string) => void },
 * }} page
 * @returns {{
 *   add: (typed: string) => Promise<string|null>,
 *   remove: (name: string) => Promise<void>,
 *   removing: string|null,
 *   rename: (name: string, typed: string) => Promise<string|null>,
 *   renaming: { name: string, left: number|null }|null,
 * }}
 */
export function useFolderActions({ reload, toast, filters, setFilters, vault, editor }) {
  const own = useVaultFolders({ reload, toast });
  // A rename can take several requests; what is open when it ends is read then, not when it began.
  const now = useRef({ vault, editor });
  useEffect(() => {
    now.current = { vault, editor };
  });

  /**
   * The folder has a new name: the filter, an open form and the open
   * document follow it. `from` is every name documents were moved out of.
   */
  const onRenamed = useCallback(
    (from, to) => {
      const moved = (category) => from.includes(category);
      setFilters((before) => (moved(before.category) ? { ...before, category: to } : before));
      now.current.editor.recategorize(from, to);
      // The open document was written (its folder name), so the page's copy of it is out of date.
      const open = now.current.vault.current?.document;
      if (open && moved(open.category)) now.current.vault.open(open.id);
    },
    [setFilters]
  );
  const renames = useFolderRename({ reload, toast, onRenamed });

  /** Remove an empty folder; if the list was showing it, show all documents instead. */
  const remove = async (name) => {
    const gone = await own.remove(name);
    if (gone && filters.category === name) setFilters((before) => ({ ...before, category: '' }));
  };

  return {
    add: own.add,
    remove,
    removing: own.removing,
    rename: renames.rename,
    renaming: renames.renaming,
  };
}
