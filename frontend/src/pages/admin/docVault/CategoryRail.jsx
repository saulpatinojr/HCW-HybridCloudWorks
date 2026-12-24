/**
 * The left rail of /admin/doc-vault: the vault's folders shown the way a
 * file manager shows them. "All documents" first, then each folder with how
 * many documents it holds, then "New folder", then Trash. One of them is
 * always the place the list on the right is showing.
 *
 * A folder is a label a document carries (its category). The built-in ones
 * are always there. Since 2026-12-24 the owner can add folders of their own
 * here, rename one (FolderRow.jsx has the name box), and remove one while it
 * is empty. A server from before that
 * sends no folder list; the rail then shows the built-in folders and says
 * that new folders arrive with the next server deploy.
 *
 * On a phone the rail is one row that scrolls sideways.
 *
 * WHERE THE KEYBOARD GOES. A button that leaves the page takes the keyboard's
 * place (the focus) with it, and a screen reader is then back at the top of
 * the page. So when the name box closes (Escape, Cancel or a folder added)
 * the focus returns to "New folder", and when a folder's cross removes its
 * own row the focus moves to the folder that took its place, or the one
 * before it, or "All documents". When a folder's rename box closes (saved,
 * Cancel or Escape) the focus goes to that folder's row, under the name it
 * has then.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Files, Folder, FolderOpen, Trash2 } from 'lucide-react';
import { tidyFolderName } from './foldersModel';
import { RailButton, RemoveFolderButton, RenameFolderButton, RenameFolderForm } from './FolderRow';
import NewFolder from './NewFolder';

/**
 * Keep the keyboard's place when a folder's cross is pressed. Once the
 * removal has been answered: if the folder is gone, the focus moves to the
 * folder now in its place, else the one before it, else "All documents"; if
 * it is still there (the removal was refused), the focus goes back to its
 * cross. Returns the function to call with the folder's name as the cross is
 * pressed.
 */
function useFocusAfterRemoval({ list, folders, removing }) {
  // { name, at }: the folder whose cross was pressed and its place among the folders.
  const pressed = useRef(null);
  useEffect(() => {
    const was = pressed.current;
    const rail = list.current;
    if (!was || removing !== null || !rail) return;
    // The owner has moved on to another part of the page: leave the focus there.
    const active = document.activeElement;
    if (active && active !== document.body && !rail.contains(active)) {
      pressed.current = null;
      return;
    }
    if (folders.some((folder) => folder.name === was.name)) {
      // Still listed: refused, or the list has not been read again yet.
      [...rail.querySelectorAll('[data-rail-remove]')]
        .find((button) => button.dataset.railRemove === was.name)
        ?.focus();
      return;
    }
    pressed.current = null;
    // Place 0 is "All documents" and folder n is place n + 1. Trash, the last, is never chosen.
    const places = [...rail.querySelectorAll('[data-rail-place]')].slice(0, -1);
    (places[was.at + 1] ?? places.at(-1))?.focus();
  }, [list, folders, removing]);
  return (name) => {
    pressed.current = { name, at: folders.findIndex((folder) => folder.name === name) };
  };
}

/**
 * Which folder's row is a name box, and where the keyboard goes when it
 * closes: to that folder's row, under the name it has then. After a rename
 * the row is drawn again from the list the page reads next, so the focus
 * waits for a row of that name to be on the rail.
 */
function useRenameBox({ list, folders }) {
  const [editing, setEditing] = useState(null);
  // The name of the folder whose row gets the focus once its box has closed.
  const goTo = useRef(null);
  useEffect(() => {
    if (editing !== null || goTo.current === null) return;
    const wanted = tidyFolderName(goTo.current).toLowerCase();
    const row = [...(list.current?.querySelectorAll('[data-rail-folder]') ?? [])].find(
      (button) => button.dataset.railFolder.toLowerCase() === wanted
    );
    if (!row) return;
    goTo.current = null;
    row.focus();
  }, [list, folders, editing]);
  const close = (name) => {
    goTo.current = name;
    setEditing(null);
  };
  return { editing, open: setEditing, close };
}

/**
 * @param {{
 *   view: 'active'|'trash',
 *   category: string,
 *   folders: { name: string, builtIn: boolean, count: number|null }[],
 *   total: number|null,
 *   onAll: () => void,
 *   onCategory: (category: string) => void,
 *   onTrash: () => void,
 *   newFolders?: 'yes'|'later'|'unknown',
 *   onAddFolder?: (name: string) => Promise<string|null>,
 *   onRemoveFolder?: (name: string) => void,
 *   removing?: string|null,
 *   onRenameFolder?: (name: string, typed: string) => Promise<string|null>,
 *   renaming?: { name: string, left: number|null }|null,
 * }} props `folders` and `total` are the vault's, not Trash's. `newFolders`
 *   is `yes` when this server can keep a folder of the owner's own, `later`
 *   when it answered without a folder list (an older server), and `unknown`
 *   before any answer. `removing` is the folder whose removal is awaited.
 *   `onRenameFolder` resolves to null when the folder was renamed, or to the
 *   sentence that says why not; `renaming` is the folder being renamed and
 *   how many of its documents are still to move.
 */
export default function CategoryRail({
  view,
  category,
  folders,
  total,
  onAll,
  onCategory,
  onTrash,
  newFolders = 'unknown',
  onAddFolder,
  onRemoveFolder,
  removing = null,
  onRenameFolder,
  renaming = null,
}) {
  const inTrash = view === 'trash';
  const list = useRef(null);
  const leaving = useFocusAfterRemoval({ list, folders, removing });
  const box = useRenameBox({ list, folders });
  const remove = (name) => {
    leaving(name);
    onRemoveFolder(name);
  };
  const own = newFolders === 'yes';
  // One change to the folders at a time: nothing else is offered while one is awaited.
  const busy = removing !== null || renaming !== null;
  return (
    <nav aria-label="Categories" className="min-w-0 rounded-xl border bg-card p-2">
      <ul ref={list} className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
        <RailButton
          icon={Files}
          label="All documents"
          count={total}
          current={!inTrash && !category}
          onClick={onAll}
        />
        {folders.map(({ name, builtIn, count, renaming: unfinished }) => {
          if (box.editing === name) {
            return (
              <RenameFolderForm
                key={name}
                name={name}
                folders={folders}
                left={renaming?.left}
                onSave={onRenameFolder}
                onClose={box.close}
              />
            );
          }
          const current = !inTrash && category === name;
          const mine = !builtIn && own;
          return (
            <RailButton
              key={name}
              icon={current ? FolderOpen : Folder}
              label={name}
              count={count}
              current={current}
              folder={name}
              unfinished={unfinished === true}
              onClick={() => onCategory(name)}
            >
              {mine && onRenameFolder && (
                <RenameFolderButton name={name} busy={busy} onPress={box.open} />
              )}
              {mine && count === 0 && onRemoveFolder && (
                <RemoveFolderButton name={name} busy={busy} onRemove={remove} />
              )}
            </RailButton>
          );
        })}
        {newFolders === 'yes' && onAddFolder && <NewFolder folders={folders} onAdd={onAddFolder} />}
        {newFolders === 'later' && (
          <li className="shrink-0 px-3 py-2 text-xs text-muted-foreground lg:whitespace-normal">
            New folders arrive with the next server deploy.
          </li>
        )}
        <li aria-hidden="true" className="hidden border-t lg:my-1 lg:block" />
        <RailButton icon={Trash2} label="Trash" current={inTrash} onClick={onTrash} />
      </ul>
    </nav>
  );
}
