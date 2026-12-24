/**
 * One place on the Doc Vault's left rail (CategoryRail.jsx): "All
 * documents", a folder, or Trash. A folder of the owner's own gets two small
 * buttons beside it: a pencil that renames it, and a cross that removes it
 * while it is empty.
 *
 * RENAMING. The pencil turns the row into a name box with Save and Cancel.
 * Enter saves and Escape cancels. While the server moves the folder's
 * documents the box says "Renaming…" and how many are left, and nothing in
 * it can be pressed. A name the page can already see is wrong is said under
 * the box before anything is sent; the server's own refusal is said there
 * too, and the box stays open. Saving the name as it is does send a
 * request: that is how a rename that stopped part-way is finished.
 */
import React, { useId, useState } from 'react';
import { Loader2, Pencil, X } from 'lucide-react';
import { MAX_FOLDER_CHARS } from './foldersModel';
import { RENAME_NOT_FINISHED, renameProblem, renamingWords } from './folderRenameModel';

/** What a screen reader hears: "Letter, 3 documents". The count beside it is for the eye. */
const spoken = (label, count) =>
  Number.isFinite(count) ? `${label}, ${count} ${count === 1 ? 'document' : 'documents'}` : label;

export const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
export const SMALL_BUTTON = `rounded-md border px-2 py-1 text-xs ${FOCUS} disabled:opacity-50`;
const ICON_BUTTON = `shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-muted/60 hover:text-foreground ${FOCUS} disabled:opacity-50`;

/**
 * A place on the rail: a button with an icon, a name and a count. `folder`
 * is the folder's name when the place is a folder, so the rail can find its
 * button again after a rename. `children` are the small buttons beside it.
 * `unfinished` adds one plain line under a folder whose rename the server
 * says has not finished, read out as the button's description.
 */
export function RailButton({
  icon: Icon,
  label,
  count,
  current,
  onClick,
  folder,
  unfinished = false,
  children,
}) {
  const noteId = useId();
  return (
    <li className="shrink-0">
      <div className="flex items-center gap-0.5">
        <RailPlace
          icon={Icon}
          label={label}
          count={count}
          current={current}
          onClick={onClick}
          folder={folder}
          describedBy={unfinished ? noteId : undefined}
        />
        {children}
      </div>
      {unfinished && (
        <p
          id={noteId}
          className="max-w-52 whitespace-normal px-3 pb-1 text-xs text-muted-foreground lg:max-w-none"
        >
          {RENAME_NOT_FINISHED}
        </p>
      )}
    </li>
  );
}

/** The button of a place on the rail. */
function RailPlace({ icon: Icon, label, count, current, onClick, folder, describedBy }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-rail-place=""
      data-rail-folder={folder}
      aria-label={spoken(label, count)}
      aria-describedby={describedBy}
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
  );
}

/** The small pencil beside a folder of the owner's own. */
export function RenameFolderButton({ name, busy, onPress }) {
  return (
    <button
      type="button"
      onClick={() => onPress(name)}
      disabled={busy}
      aria-label={`Rename the folder ${name}`}
      title="Rename this folder"
      className={ICON_BUTTON}
    >
      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
}

/** The small cross beside an empty folder of the owner's own. */
export function RemoveFolderButton({ name, busy, onRemove }) {
  return (
    <button
      type="button"
      onClick={() => onRemove(name)}
      disabled={busy}
      data-rail-remove={name}
      aria-label={`Remove the folder ${name}`}
      title="Remove this empty folder"
      className={ICON_BUTTON}
    >
      <X className="h-3.5 w-3.5" aria-hidden="true" />
    </button>
  );
}

/**
 * The name box a folder's row becomes while it is renamed.
 *
 * @param {{
 *   name: string,
 *   folders: { name: string, builtIn: boolean }[],
 *   left: number|null|undefined,
 *   onSave: (name: string, typed: string) => Promise<string|null>,
 *   onClose: (name: string) => void,
 * }} props `onSave` resolves to null when the folder was renamed, or to the
 *   sentence that says why not. `left` is how many documents are still to
 *   move, once the server has said. `onClose` is told the name the folder
 *   has when the box closes, so the rail can put the keyboard on its row.
 */
export function RenameFolderForm({ name, folders, left, onSave, onClose }) {
  const [typed, setTyped] = useState(name);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState(null);
  const inputId = useId();
  const noteId = `${inputId}-note`;
  const problem = typed.trim() ? renameProblem(typed, folders) : null;
  const words = problem || refusal;

  const submit = async (event) => {
    event.preventDefault();
    if (busy || renameProblem(typed, folders)) return;
    setBusy(true);
    setRefusal(null);
    const failed = await onSave(name, typed);
    setBusy(false);
    if (failed) setRefusal(failed);
    else onClose(typed);
  };

  return (
    <li className="w-52 shrink-0 lg:w-auto">
      <form onSubmit={submit} className="space-y-2 rounded-md border bg-background p-2">
        <label htmlFor={inputId} className="block whitespace-normal text-xs font-medium">
          New name for the folder {name}
        </label>
        <input
          id={inputId}
          // The box opens because the owner pressed the pencil: typing is the next step.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          onFocus={(event) => event.target.select()}
          value={typed}
          onChange={(event) => {
            setTyped(event.target.value);
            setRefusal(null);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !busy) onClose(name);
          }}
          readOnly={busy}
          maxLength={MAX_FOLDER_CHARS}
          autoComplete="off"
          aria-invalid={words ? 'true' : undefined}
          aria-describedby={words || busy ? noteId : undefined}
          className={`h-8 w-full rounded-md border border-input bg-background px-2 text-sm ${FOCUS}`}
        />
        {busy ? (
          <p id={noteId} role="status" className="whitespace-normal text-xs text-muted-foreground">
            {renamingWords(left)}
          </p>
        ) : (
          words && (
            <p id={noteId} role="alert" className="whitespace-normal text-xs text-destructive">
              {words}
            </p>
          )
        )}
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={busy || !typed.trim() || Boolean(problem)}
            className={`${SMALL_BUTTON} inline-flex items-center gap-1 bg-primary text-primary-foreground`}
          >
            {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
            Save
          </button>
          <button
            type="button"
            onClick={() => onClose(name)}
            disabled={busy}
            className={SMALL_BUTTON}
          >
            Cancel
          </button>
        </div>
      </form>
    </li>
  );
}
