/**
 * The left rail of /admin/doc-vault: the vault's folders shown the way a
 * file manager shows them. "All documents" first, then each folder with how
 * many documents it holds, then "New folder", then Trash. One of them is
 * always the place the list on the right is showing.
 *
 * A folder is a label a document carries (its category). The built-in ones
 * are always there. Since 2026-12-24 the owner can add folders of their own
 * here and remove one of those while it is empty. A server from before that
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
 * before it, or "All documents".
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import { Files, Folder, FolderOpen, FolderPlus, Loader2, Trash2, X } from 'lucide-react';
import { MAX_FOLDER_CHARS, folderNameProblem } from './foldersModel';

/** What a screen reader hears: "Letter, 3 documents". The count beside it is for the eye. */
const spoken = (label, count) =>
  Number.isFinite(count) ? `${label}, ${count} ${count === 1 ? 'document' : 'documents'}` : label;

const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const SMALL_BUTTON = `rounded-md border px-2 py-1 text-xs ${FOCUS} disabled:opacity-50`;

function RailButton({ icon: Icon, label, count, current, onClick, children }) {
  return (
    <li className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        onClick={onClick}
        data-rail-place=""
        aria-label={spoken(label, count)}
        aria-current={current ? 'true' : undefined}
        className={`flex min-w-0 flex-1 items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-left text-sm ${FOCUS} ${
          current ? 'bg-primary/10 font-medium text-foreground' : 'hover:bg-muted/60'
        }`}
      >
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {Number.isFinite(count) && (
          <span className="rounded-full border px-2 text-xs text-muted-foreground">{count}</span>
        )}
      </button>
      {children}
    </li>
  );
}

/** The small cross beside an empty folder of the owner's own. */
function RemoveFolderButton({ name, busy, onRemove }) {
  return (
    <button
      type="button"
      onClick={() => onRemove(name)}
      disabled={busy}
      data-rail-remove={name}
      aria-label={`Remove the folder ${name}`}
      title="Remove this empty folder"
      className={`shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-muted/60 hover:text-foreground ${FOCUS} disabled:opacity-50`}
    >
      <X className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
}

/**
 * "New folder": a button that opens a name box in its place, with Add and
 * Cancel. A name the page can already see is wrong is said under the box
 * before anything is sent; the server's own refusal is said there too.
 */
function NewFolder({ folders, onAdd }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState(null);
  const inputId = useId();
  const problemId = `${inputId}-problem`;
  const problem = name.trim() ? folderNameProblem(name, folders) : null;
  const words = problem || refusal;
  const opener = useRef(null);
  const wasOpen = useRef(false);

  // The box has just closed: the button that opened it is back, and gets the focus.
  useEffect(() => {
    if (wasOpen.current && !open) opener.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const close = () => {
    setOpen(false);
    setName('');
    setRefusal(null);
  };

  const submit = async (event) => {
    event.preventDefault();
    if (busy || folderNameProblem(name, folders)) return;
    setBusy(true);
    setRefusal(null);
    // Resolves to a sentence when the folder was not added, and to nothing when it was.
    const failed = await onAdd(name);
    setBusy(false);
    if (failed) setRefusal(failed);
    else close();
  };

  if (!open) {
    return (
      <li className="shrink-0">
        <button
          ref={opener}
          type="button"
          onClick={() => setOpen(true)}
          className={`flex w-full items-center gap-2 whitespace-nowrap rounded-md px-3 py-2 text-left text-sm text-muted-foreground hover:bg-muted/60 hover:text-foreground ${FOCUS}`}
        >
          <FolderPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
          New folder
        </button>
      </li>
    );
  }
  return (
    <li className="w-52 shrink-0 lg:w-auto">
      <form onSubmit={submit} className="space-y-2 rounded-md border bg-background p-2">
        <label htmlFor={inputId} className="block text-xs font-medium">
          Name of the new folder
        </label>
        <input
          id={inputId}
          // The box opens because the owner pressed "New folder": typing is the next step.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setRefusal(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') close();
          }}
          maxLength={MAX_FOLDER_CHARS}
          autoComplete="off"
          aria-invalid={words ? 'true' : undefined}
          aria-describedby={words ? problemId : undefined}
          className={`h-8 w-full rounded-md border border-input bg-background px-2 text-sm ${FOCUS}`}
        />
        {words && (
          <p id={problemId} role="alert" className="whitespace-normal text-xs text-destructive">
            {words}
          </p>
        )}
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={busy || !name.trim() || Boolean(problem)}
            className={`${SMALL_BUTTON} inline-flex items-center gap-1 bg-primary text-primary-foreground`}
          >
            {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
            Add
          </button>
          <button type="button" onClick={close} disabled={busy} className={SMALL_BUTTON}>
            Cancel
          </button>
        </div>
      </form>
    </li>
  );
}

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
 * }} props `folders` and `total` are the vault's, not Trash's. `newFolders`
 *   is `yes` when this server can keep a folder of the owner's own, `later`
 *   when it answered without a folder list (an older server), and `unknown`
 *   before any answer. `removing` is the folder whose removal is awaited.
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
}) {
  const inTrash = view === 'trash';
  const list = useRef(null);
  const leaving = useFocusAfterRemoval({ list, folders, removing });
  const remove = (name) => {
    leaving(name);
    onRemoveFolder(name);
  };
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
        {folders.map(({ name, builtIn, count }) => {
          const current = !inTrash && category === name;
          const removable = !builtIn && count === 0 && newFolders === 'yes' && onRemoveFolder;
          return (
            <RailButton
              key={name}
              icon={current ? FolderOpen : Folder}
              label={name}
              count={count}
              current={current}
              onClick={() => onCategory(name)}
            >
              {removable && (
                <RemoveFolderButton name={name} busy={removing !== null} onRemove={remove} />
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
