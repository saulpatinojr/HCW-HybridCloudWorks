/**
 * Adding and removing a folder of the owner's own (2026-12-24).
 *
 *   POST cms/doc-vault/folders         { name }   adds one
 *   POST cms/doc-vault/folders/remove  { name }   removes an empty one
 *
 * The name travels in the body, never in the address: a folder name is the
 * owner's private text, and an address is what request logs keep.
 *
 * The website goes live when it merges and the server only when the owner
 * runs its deploy. A server from before these routes answers 404 or 405 with
 * no code of its own; `folderRouteMissing` is that, and the page then says
 * folders arrive with the next deploy. The rail does not offer "New folder"
 * to such a server in the first place (its list answer has no folder list),
 * so this is the second line of defence.
 */
import { useCallback, useState } from 'react';
import { postJSON } from '@/lib/api';
import { FOLDERS_ROUTE, FOLDER_REMOVE_ROUTE, tidyFolderName } from './docVaultModel';

/** Did a server with no folder routes answer? Its 404 or 405 carries no code; the routes' own always do. */
export const folderRouteMissing = (error) =>
  (error?.status === 404 || error?.status === 405) && !error?.code;

export const FOLDERS_NOT_AVAILABLE_YET =
  'Folders of your own arrive with the next server deploy. Nothing was changed.';

/** What the page says for each way the server refuses, by its code. */
const REFUSALS = {
  FOLDER_EXISTS: 'There is already a folder with that name.',
  FOLDER_LIMIT:
    'The vault already holds the most folders of your own it can. Remove an empty one first.',
  FOLDER_NOT_EMPTY:
    'That folder still holds documents (the ones in Trash count too). Move or delete them first.',
  FOLDER_BUILT_IN: 'A built-in folder cannot be removed.',
  FOLDER_NOT_FOUND:
    'That folder is no longer there. Press Refresh to see the folders as they are now.',
  CONFLICT:
    'The folders were changed somewhere else at the same moment. Nothing was changed; try again.',
};
const FAILED = 'The folders could not be changed this time. Nothing was changed; try again.';

/** One plain sentence for a failed folder write. */
export function folderFailure(error) {
  if (folderRouteMissing(error)) return FOLDERS_NOT_AVAILABLE_YET;
  if (error?.status === 403) return 'Changing folders needs the publisher role.';
  // INVALID is the server's check of the name: its sentence says which rule, and never repeats the name.
  if (error?.code === 'INVALID' && error?.message) return error.message;
  return REFUSALS[error?.code] || FAILED;
}

/**
 * @param {{ reload: () => unknown, toast?: (message: object) => void }} deps
 *   `reload` reads the list again, which is where the rail's folders come from.
 */
export function useVaultFolders({ reload, toast }) {
  const [removing, setRemoving] = useState(null);

  /** Add a folder. Resolves to null when it was added, or to the sentence that says why not. */
  const add = useCallback(
    async (typed) => {
      try {
        await postJSON(FOLDERS_ROUTE, { name: tidyFolderName(typed) });
      } catch (error) {
        return folderFailure(error);
      }
      toast?.({ title: 'Folder added', description: 'It is in the list on the left.' });
      await reload();
      return null;
    },
    [reload, toast]
  );

  /** Remove an empty folder. Resolves to true when it is gone. */
  const remove = useCallback(
    async (name) => {
      setRemoving(name);
      try {
        await postJSON(FOLDER_REMOVE_ROUTE, { name });
      } catch (error) {
        toast?.({
          title: 'Folder not removed',
          description: folderFailure(error),
          variant: 'destructive',
        });
        return false;
      } finally {
        setRemoving(null);
      }
      toast?.({ title: 'Folder removed' });
      await reload();
      return true;
    },
    [reload, toast]
  );

  return { add, remove, removing };
}
