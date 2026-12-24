/**
 * Renaming a folder of the owner's own from the rail (owner request
 * 2026-12-24). The rules and the request loop are in folderRenameModel.js;
 * this is the state around them.
 *
 * The website goes live when it merges and the server only when the owner
 * runs its deploy. A server from before the rename route answers 404 or 405
 * with no code of its own; the name box then says renaming arrives with the
 * next server deploy, and the rail stays usable.
 */
import { useCallback, useRef, useState } from 'react';
import { postJSON } from '@/lib/api';
import { tidyFolderName } from './foldersModel';
import {
  PART_WAY,
  STILL_RENAMING,
  leftBehindWords,
  renameFailure,
  renameUntilDone,
} from './folderRenameModel';

/**
 * @param {{
 *   reload: () => unknown,
 *   toast?: (message: object) => void,
 *   onRenamed?: (from: string[], to: string) => void,
 * }} deps `reload` reads the list again, which is where the rail's folders
 *   come from. `onRenamed` is told every name documents were moved out of
 *   (the one typed, and any the server says a rename carried on from an
 *   earlier try also moved) and the new name before that, so the page can
 *   move what it holds under an old name (the list's filter, an open form,
 *   the open document) to the new one.
 * @returns {{
 *   rename: (name: string, typed: string) => Promise<string|null>,
 *   renaming: { name: string, left: number|null }|null,
 * }} `rename` resolves to null when the folder was renamed, or to the
 *   sentence that says why not. `renaming` is the folder being renamed and
 *   how many of its documents are still to move, when the server has said.
 */
export function useFolderRename({ reload, toast, onRenamed }) {
  const [renaming, setRenaming] = useState(null);
  // A second press before the first has drawn its busy state changes nothing.
  const busy = useRef(false);

  const rename = useCallback(
    async (name, typed) => {
      if (busy.current) return STILL_RENAMING;
      busy.current = true;
      setRenaming({ name, left: null });
      const newName = tidyFolderName(typed);
      try {
        const answer = await renameUntilDone(postJSON, {
          name,
          newName,
          onProgress: (left) => setRenaming({ name, left }),
        });
        const movedFrom = Array.isArray(answer?.movedFrom) ? answer.movedFrom : [];
        onRenamed?.([...new Set([name, ...movedFrom])], answer?.folder?.name ?? newName);
        const left = leftBehindWords(answer?.left);
        toast?.({ title: 'Folder renamed', ...(left ? { description: left } : {}) });
        await reload();
        return null;
      } catch (error) {
        const words = renameFailure(error);
        if (!error?.partWay) return words;
        // The server may have begun: show the folders as it has them now.
        await reload();
        return `${words} ${PART_WAY}`;
      } finally {
        busy.current = false;
        setRenaming(null);
      }
    },
    [reload, toast, onRenamed]
  );

  return { rename, renaming };
}
