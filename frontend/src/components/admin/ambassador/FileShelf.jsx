/**
 * A record's papers, grouped by what they are, each with View, Download and
 * Remove, over the two ways to add one: Choose from the vault, and Upload
 * files. Drawn in the application window (Documents) and in the evidence
 * editor; what the buttons do is useFileShelf.js.
 *
 * Remove takes the file off this record only. The file stays in the vault.
 *
 * A vault file's name opens its document in the Doc vault, for a reader whose
 * role can open the vault. The name itself is read from the vault's list, which
 * is read each time the screen is opened (`shownEntry`), so a document renamed there is shown under its new
 * name; the name kept on the record is shown while the list cannot say.
 */
import React, { useMemo, useRef, useState } from 'react';
import { Download, Eye, FolderOpen, Loader2, ScanText, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import AdminLink from '@/components/admin/shared/AdminLink';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import FilePreviewDialog from '@/components/admin/shared/vault-files/FilePreviewDialog';
import VaultFilePicker from '@/components/admin/shared/vault-files/VaultFilePicker';
import {
  kindOf,
  refKey,
  shownEntry,
  vaultDocumentHref,
} from '@/components/admin/shared/vault-files/vaultFiles';
import {
  ATTACHMENT_ACCEPT,
  FILE_KINDS,
  formatFileSize,
} from '@/pages/admin/docVault/attachmentsModel';
import { DOC_VAULT_MIN_ROLE } from '@/pages/admin/docVault/docVaultModel';
import { satisfiesRole } from '@/config/adminNav';
import { useAdminRole } from '@/hooks/useAdminRole';
import { DOCUMENT_TYPES, documentTypeOf, fileKey, groupByType } from './applicationFiles';
import { storedFileHref } from './storedFileHref';
import { isGone, readEntry } from './useFileShelf';
import ModelIndicator from '@/components/admin/shared/ModelIndicator';

const GONE = {
  id: 'gone',
  label: 'Not in the vault',
  tone: 'warn',
  help: 'The file was moved to Trash or deleted in the Doc vault. Put it back there, or remove it here.',
};

const TYPE_SELECT =
  'h-8 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function IconButton({ label, icon: Icon, className = '', ...props }) {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      aria-label={label}
      title={label}
      className={className}
      {...props}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </Button>
  );
}

/**
 * May this reader open the Doc vault? It needs the publisher role. No role at
 * all (nothing above says who is signed in) hides nothing: the vault answers
 * for itself, as its own page does.
 */
function useCanOpenVault() {
  const role = useAdminRole();
  return role === null || satisfiesRole(role, DOC_VAULT_MIN_ROLE);
}

/**
 * A vault file's name: a link to its document in the Doc vault, in a new tab
 * so what is typed in this record stays. Plain text when the file is gone
 * from the vault, or when the reader's role cannot open the vault.
 */
function VaultFileName({ file, gone }) {
  const canOpen = useCanOpenVault();
  if (gone || !canOpen) return <span className="break-words font-medium">{file.name}</span>;
  return (
    <AdminLink
      to={vaultDocumentHref(file.vault.documentId)}
      target="_blank"
      rel="noreferrer"
      className="break-words font-medium underline decoration-dotted underline-offset-4"
      title="Open this document in the Doc vault (new tab)"
    >
      {file.name}
      <span className="sr-only"> (opens its document in the Doc vault, in a new tab)</span>
    </AdminLink>
  );
}

/** The file's name, as a link when it is one. */
function FileName({ file, gone }) {
  if (file.vault) return <VaultFileName file={file} gone={gone} />;
  const href = storedFileHref(file.url);
  if (!href) return <span className="break-words font-medium">{file.name}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="break-words font-medium underline">
      {file.name}
    </a>
  );
}

/** What reading the document found, or that it is being read (useDocumentScan.js). */
function ScanLine({ state }) {
  if (!state) return null;
  const reading = state.status === 'reading';
  return (
    <span
      role="status"
      className={`flex basis-full items-center gap-1 text-sm ${
        state.status === 'failed' ? 'text-warn' : 'text-muted-foreground'
      }`}
    >
      {reading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
      {reading ? 'Reading the document…' : state.words}
    </span>
  );
}

/** `file` is the entry as it is shown; `kept` is the entry as the record keeps it. */
function FileRow({ file, kept, gone, busy, scan, onType, onView, onDownload, onRemove }) {
  const scanState = scan?.states[refKey(file.vault)];
  const stored = Boolean(file.vault || file.path);
  const facts = [
    file.bytes ? formatFileSize(file.bytes) : null,
    file.uploadedAt ? file.uploadedAt.slice(0, 10) : null,
  ].filter(Boolean);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2 text-sm">
      <span className="min-w-0 flex-1 basis-48">
        <FileName file={file} gone={gone} />{' '}
        <span className="text-sm text-muted-foreground">{facts.join(' · ')}</span>{' '}
        {gone && <StatusBadge size="xs" status={GONE} />}
      </span>
      <span className="flex flex-wrap items-center gap-1">
        {onType && (
          <select
            aria-label={`What ${file.name} is`}
            className={TYPE_SELECT}
            value={documentTypeOf(file).id}
            disabled={busy}
            onChange={(event) => onType(fileKey(kept), event.target.value)}
          >
            {DOCUMENT_TYPES.map((type) => (
              <option key={type.id} value={type.id}>
                {type.label}
              </option>
            ))}
          </select>
        )}
        {scan?.available && file.vault && (
          <IconButton
            label={`Read ${file.name} again`}
            icon={ScanText}
            disabled={gone || busy || scanState?.status === 'reading'}
            onClick={() => scan.run([kept])}
          />
        )}
        {stored && FILE_KINDS[kindOf(file)]?.show && (
          <IconButton label={`View ${file.name}`} icon={Eye} disabled={gone} onClick={onView} />
        )}
        {stored && (
          <IconButton
            label={`Download file ${file.name}`}
            icon={Download}
            disabled={gone}
            onClick={onDownload}
          />
        )}
        <IconButton
          label={`Remove file ${file.name}`}
          icon={Trash2}
          className="text-destructive"
          disabled={busy}
          onClick={onRemove}
        />
      </span>
      <ScanLine state={scanState} />
    </li>
  );
}

/** Choose from the vault, and Upload files. */
function AddFiles({ shelf, busy, onChoose }) {
  const picker = useRef(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" size="sm" onClick={onChoose} disabled={busy} className="gap-1">
        <FolderOpen className="h-4 w-4" aria-hidden="true" /> Choose from the vault
      </Button>
      <input
        ref={picker}
        type="file"
        multiple
        accept={ATTACHMENT_ACCEPT}
        className="hidden"
        aria-label="Upload files"
        onChange={(event) => {
          const chosen = Array.from(event.target.files ?? []);
          // Cleared at once, so choosing the same file again still counts as a choice.
          event.target.value = '';
          shelf.upload(chosen);
        }}
      />
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy || shelf.uploading}
        onClick={() => picker.current?.click()}
        className="gap-1"
      >
        {shelf.uploading ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <Upload className="h-4 w-4" aria-hidden="true" />
        )}
        {shelf.uploading ? 'Uploading…' : 'Upload files'}
      </Button>
    </div>
  );
}

/**
 * @param {object} props
 * @param {object[]} props.files the record's entries
 * @param {ReturnType<typeof import('./useFileShelf').default>} props.shelf
 * @param {boolean} [props.busy] a save of the record is out
 * @param {ReturnType<typeof import('@/components/admin/shared/vault-files/useDocumentScan').default>} [props.scan]
 *   when the form reads added documents to fill itself: each row then shows what its reading
 *   found and has a button to read it again
 * @param {(key: string, type: string) => void} [props.onType]
 * @param {(key: string) => void} props.onRemove
 * @param {string} props.empty what to say when there are none
 */
export default function FileShelf({
  files,
  shelf,
  busy = false,
  scan = null,
  onType,
  onRemove,
  empty,
}) {
  // The entry as kept; it is shown under the name the vault gives it now, so a
  // preview opened before the vault's list landed still gets the live name.
  const [viewing, setViewing] = useState(null);
  const { library } = shelf;
  const viewed = useMemo(() => (viewing ? shownEntry(viewing, library) : null), [viewing, library]);
  const [choosing, setChoosing] = useState(false);
  const groups = groupByType(files);
  return (
    <div className="space-y-3">
      <AddFiles
        shelf={shelf}
        busy={busy}
        onChoose={() => {
          shelf.openLibrary();
          setChoosing(true);
        }}
      />
      {shelf.waiting?.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-warn">
          <span className="min-w-0 break-words">
            Stored, but not added here yet: {shelf.waiting.map((file) => file.name).join(', ')}.
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy || shelf.uploading}
            onClick={shelf.addWaiting}
          >
            Add now
          </Button>
        </div>
      )}
      {/* Only where the form reads an added document to fill itself. */}
      {scan && <ModelIndicator task="documentScan" />}
      {groups.length === 0 && <p className="mb-0 text-sm text-muted-foreground">{empty}</p>}
      {groups.map(({ type, files: rows }) => (
        <div key={type.id} className="space-y-1">
          <h4 className="text-base font-semibold text-muted-foreground">
            {type.label} ({rows.length})
          </h4>
          <ul className="space-y-1" aria-label={type.label}>
            {rows.map((kept) => {
              const file = shownEntry(kept, shelf.library);
              return (
                <FileRow
                  key={fileKey(kept)}
                  file={file}
                  kept={kept}
                  gone={isGone(kept, shelf.library)}
                  busy={busy}
                  scan={scan}
                  onType={onType}
                  onView={() => setViewing(kept)}
                  onDownload={() => shelf.download(file)}
                  onRemove={() => onRemove(fileKey(kept))}
                />
              );
            })}
          </ul>
        </div>
      ))}
      <FilePreviewDialog
        key={fileKey(viewing)}
        file={viewed}
        read={readEntry}
        onDownload={shelf.download}
        onClose={() => setViewing(null)}
      />
      {choosing && (
        <VaultFilePicker
          library={shelf.library}
          heldKeys={new Set(files.map((file) => refKey(file.vault)).filter(Boolean))}
          onPick={shelf.pick}
          onDownload={shelf.downloadListed}
          onClose={() => setChoosing(false)}
        />
      )}
    </div>
  );
}
