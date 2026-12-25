/**
 * "Choose from the vault": a dialog that lists what the Doc Vault keeps, its
 * stored files and the documents written in it as text, to search, look at
 * and tick, and hands the ticked ones to the form. It copies nothing: the
 * form keeps a reference to each (vaultFiles.js). A server that does not list
 * text documents yet gets the stored files and a line that says so.
 *
 * It holds no <form>, so it may be opened from inside one.
 */
import React, { useMemo, useState } from 'react';
import { Eye, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatFileSize, kindLabel } from '@/pages/admin/docVault/attachmentsModel';
import { TYPE_GROUPS, formatWhen } from '@/pages/admin/docVault/docVaultModel';
import FilePreview from './FilePreview';
import {
  FILES_NOT_AVAILABLE_YET,
  filterVaultFiles,
  readVaultFile,
  refKey,
  refOf,
} from './vaultFiles';

const SELECT_CLASS =
  'h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const readListed = (file) => readVaultFile(refOf(file));

function PickRow({ file, checked, held, looking, onToggle, onLook }) {
  const key = refKey(refOf(file));
  const facts = [
    file.title !== file.name ? file.title : null,
    file.category,
    file.textDocument ? 'Text document' : kindLabel(file.kind),
    formatFileSize(file.bytes),
    formatWhen(file.addedAt),
    held ? 'already added' : null,
  ].filter(Boolean);
  return (
    <li
      className={`flex items-start gap-2 rounded-md border p-2 text-sm ${looking ? 'border-primary bg-primary/5' : ''}`}
    >
      <input
        id={`vault-file-${key}`}
        type="checkbox"
        className="mt-1"
        checked={checked || held}
        disabled={held}
        onChange={() => onToggle(key)}
      />
      <label htmlFor={`vault-file-${key}`} className="min-w-0 flex-1">
        <span className="block break-words font-medium">{file.name}</span>
        <span className="block break-words text-xs text-muted-foreground">{facts.join(' · ')}</span>
      </label>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-label={`Preview ${file.name}`}
        aria-pressed={looking}
        onClick={() => onLook(file)}
      >
        <Eye className="h-4 w-4" aria-hidden="true" />
      </Button>
    </li>
  );
}

/** The two reasons there is nothing to try again. */
const NO_ACCESS = {
  unavailable: `${FILES_NOT_AVAILABLE_YET} It can after its next deploy.`,
  denied: 'Opening the Doc Vault needs the publisher role. Upload files still works here.',
};

/**
 * The picker's two sentences that name the form's own Upload files button.
 * A form without that button gives its own (`words`), so nobody is sent to
 * a button that is not there.
 */
const DEFAULT_WORDS = Object.freeze({
  denied: NO_ACCESS.denied,
  empty: 'The vault holds nothing to choose yet. Close this and press Upload files.',
});

/** What stands in for the list while there is none. */
function NoList({ library, words }) {
  if (library.status === 'loading') {
    return (
      <p role="status" className="mb-0 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Reading the vault…
      </p>
    );
  }
  if (NO_ACCESS[library.status]) {
    return (
      <p role="note" className="mb-0 rounded-md border border-dashed p-4 text-sm">
        {library.status === 'denied' ? words.denied : NO_ACCESS[library.status]}
      </p>
    );
  }
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
      <span>{library.error || 'The vault could not be read.'}</span>
      <Button type="button" size="sm" variant="outline" onClick={library.reload} className="gap-1">
        <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
      </Button>
    </div>
  );
}

function PickerBody({ library, heldKeys, picked, onToggle, onDownload, words }) {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [type, setType] = useState('');
  const [looking, setLooking] = useState(null);
  const { rows } = library;
  const categories = useMemo(() => [...new Set(rows.map((file) => file.category))].sort(), [rows]);
  const shown = useMemo(
    () => filterVaultFiles(rows, { q, category, type }),
    [rows, q, category, type]
  );
  return (
    <div className={`grid gap-4 ${looking ? 'md:grid-cols-2' : ''} [&>*]:min-w-0`}>
      <div className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-[1fr_10rem_10rem]">
          <div className="space-y-1">
            <Label htmlFor="vault-picker-search">Search the vault</Label>
            <Input
              id="vault-picker-search"
              type="search"
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder="Name, title or tag"
              autoComplete="off"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="vault-picker-category">Category</Label>
            <select
              id="vault-picker-category"
              className={SELECT_CLASS}
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              <option value="">All categories</option>
              {categories.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="vault-picker-type">Type</Label>
            <select
              id="vault-picker-type"
              className={SELECT_CLASS}
              value={type}
              onChange={(event) => setType(event.target.value)}
            >
              <option value="">All types</option>
              {TYPE_GROUPS.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        {shown.length === 0 ? (
          <p className="mb-0 rounded-md border border-dashed p-4 text-sm text-muted-foreground">
            {rows.length === 0 ? words.empty : 'Nothing matches that search.'}
          </p>
        ) : (
          <ul
            aria-label="Documents and files in the vault"
            className="max-h-[45vh] space-y-2 overflow-y-auto"
          >
            {shown.map((file) => {
              const key = refKey(refOf(file));
              return (
                <PickRow
                  key={key}
                  file={file}
                  checked={picked.has(key)}
                  held={heldKeys.has(key)}
                  looking={looking === file}
                  onToggle={onToggle}
                  onLook={(next) => setLooking((now) => (now === next ? null : next))}
                />
              );
            })}
          </ul>
        )}
        {library.documents === null && (
          <p role="note" className="mb-0 text-xs text-muted-foreground">
            Only stored files are listed. Documents written in the vault as text are listed here
            after the next server deploy.
          </p>
        )}
        {library.truncated && (
          <p className="mb-0 text-xs text-muted-foreground">
            The vault holds more files than one list can show; only the newest are here.
          </p>
        )}
      </div>
      {looking && (
        <FilePreview
          key={refKey(refOf(looking))}
          file={looking}
          read={readListed}
          onDownload={onDownload}
        />
      )}
    </div>
  );
}

/**
 * @param {object} props
 * @param {ReturnType<typeof import('./useVaultFiles').default>} props.library
 * @param {Set<string>} props.heldKeys the references the form has already (`refKey`)
 * @param {(files: object[]) => Promise<unknown>|void} props.onPick given the files ticked
 * @param {(file: object) => void} props.onDownload
 * @param {() => void} props.onClose
 * @param {{ denied?: string, empty?: string }} [props.words] what to say when the caller may not open
 *   the vault, and when it is empty, on a form that has no Upload files button
 */
export default function VaultFilePicker({
  library,
  heldKeys,
  onPick,
  onDownload,
  onClose,
  words: given,
}) {
  const words = { ...DEFAULT_WORDS, ...given };
  const [picked, setPicked] = useState(() => new Set());
  const toggle = (key) =>
    setPicked((before) => {
      const next = new Set(before);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  // Counted from the list, so a file that left it while ticked is not added.
  const chosen = library.rows.filter((file) => {
    const key = refKey(refOf(file));
    return picked.has(key) && !heldKeys.has(key);
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="w-[calc(100%-2rem)] min-w-0 [&>*]:min-w-0 max-h-[90vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Choose from the vault</DialogTitle>
          <DialogDescription>
            Everything kept in the Doc Vault: stored files and documents written as text. Press the
            eye to look at one, tick the ones you want, then add them. They stay in the vault.
          </DialogDescription>
        </DialogHeader>
        {library.status === 'ready' ? (
          <PickerBody
            library={library}
            heldKeys={heldKeys}
            picked={picked}
            onToggle={toggle}
            onDownload={onDownload}
            words={words}
          />
        ) : (
          <NoList library={library} words={words} />
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={chosen.length === 0}
            onClick={() => {
              onPick(chosen);
              onClose();
            }}
          >
            {chosen.length === 0
              ? 'Add files'
              : `Add ${chosen.length} ${chosen.length === 1 ? 'file' : 'files'}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
