/**
 * "New folder" on the Doc Vault's left rail (CategoryRail.jsx): a button
 * that opens a name box in its place, with Add and Cancel. When the box
 * closes (Escape, Cancel or a folder added) the keyboard's place goes back
 * to the button, so a screen reader is not left at the top of the page.
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import { FolderPlus, Loader2 } from 'lucide-react';
import { MAX_FOLDER_CHARS, folderNameProblem } from './foldersModel';
import { FOCUS, SMALL_BUTTON } from './FolderRow';

/**
 * "New folder": a button that opens a name box in its place, with Add and
 * Cancel. A name the page can already see is wrong is said under the box
 * before anything is sent; the server's own refusal is said there too.
 */
export default function NewFolder({ folders, onAdd }) {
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
