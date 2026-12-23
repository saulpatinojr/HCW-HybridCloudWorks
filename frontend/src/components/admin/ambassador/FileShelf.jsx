/**
 * A record's papers, grouped by what they are, each with View, Download and
 * Remove, over the two ways to add one: Choose from the vault, and Upload
 * files. Drawn in the application window (Documents) and in the evidence
 * editor; what the buttons do is useFileShelf.js.
 *
 * Remove takes the file off this record only. The file stays in the vault.
 */
import React, { useRef, useState } from 'react';
import { Download, Eye, FolderOpen, Loader2, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import FilePreviewDialog from '@/components/admin/shared/vault-files/FilePreviewDialog';
import VaultFilePicker from '@/components/admin/shared/vault-files/VaultFilePicker';
import { refKey } from '@/components/admin/shared/vault-files/vaultFiles';
import {
  ATTACHMENT_ACCEPT,
  FILE_KINDS,
  formatFileSize,
  kindFromName,
} from '@/pages/admin/docVault/attachmentsModel';
import { DOCUMENT_TYPES, documentTypeOf, fileKey, groupByType } from './applicationFiles';
import { storedFileHref } from './storedFileHref';
import { isGone, readEntry } from './useFileShelf';

const GONE = {
  id: 'gone',
  label: 'Not in the vault',
  tone: 'warn',
  help: 'The file was moved to Trash or deleted in the Doc Vault. Put it back there, or remove it here.',
};

const TYPE_SELECT =
  'h-8 rounded-md border border-input bg-background px-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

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

/** The file's name, as a link when it is one. */
function FileName({ file }) {
  const href = file.vault ? undefined : storedFileHref(file.url);
  if (!href) return <span className="break-words font-medium">{file.name}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer" className="break-words font-medium underline">
      {file.name}
    </a>
  );
}

function FileRow({ file, gone, busy, onType, onView, onDownload, onRemove }) {
  const stored = Boolean(file.vault || file.path);
  const facts = [
    file.bytes ? formatFileSize(file.bytes) : null,
    file.uploadedAt ? file.uploadedAt.slice(0, 10) : null,
  ].filter(Boolean);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2 text-sm">
      <span className="min-w-0 flex-1 basis-48">
        <FileName file={file} />{' '}
        <span className="text-xs text-muted-foreground">{facts.join(' · ')}</span>{' '}
        {gone && <StatusBadge size="xs" status={GONE} />}
      </span>
      <span className="flex flex-wrap items-center gap-1">
        {onType && (
          <select
            aria-label={`What ${file.name} is`}
            className={TYPE_SELECT}
            value={documentTypeOf(file).id}
            disabled={busy}
            onChange={(event) => onType(fileKey(file), event.target.value)}
          >
            {DOCUMENT_TYPES.map((type) => (
              <option key={type.id} value={type.id}>
                {type.label}
              </option>
            ))}
          </select>
        )}
        {stored && FILE_KINDS[kindFromName(file.name)]?.show && (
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
 * @param {(key: string, type: string) => void} [props.onType]
 * @param {(key: string) => void} props.onRemove
 * @param {string} props.empty what to say when there are none
 */
export default function FileShelf({ files, shelf, busy = false, onType, onRemove, empty }) {
  const [viewing, setViewing] = useState(null);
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
      {groups.length === 0 && <p className="mb-0 text-sm text-muted-foreground">{empty}</p>}
      {groups.map(({ type, files: rows }) => (
        <div key={type.id} className="space-y-1">
          <h4 className="text-xs font-semibold text-muted-foreground">
            {type.label} ({rows.length})
          </h4>
          <ul className="space-y-1" aria-label={type.label}>
            {rows.map((file) => (
              <FileRow
                key={fileKey(file)}
                file={file}
                gone={isGone(file, shelf.library)}
                busy={busy}
                onType={onType}
                onView={() => setViewing(file)}
                onDownload={() => shelf.download(file)}
                onRemove={() => onRemove(fileKey(file))}
              />
            ))}
          </ul>
        </div>
      ))}
      <FilePreviewDialog
        key={fileKey(viewing)}
        file={viewing}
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
