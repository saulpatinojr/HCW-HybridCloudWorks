/**
 * "Attached files" under an open document (owner decision 2026-12-05; more
 * kinds since 2026-12-23): PDFs, Office files, pictures and text kept privately with the document, the way its text
 * is. A file can be attached, downloaded and removed; in Trash it can only be
 * downloaded. The rules are the API's (functions/src/lib/doc-vault/
 * attachment-file.js); this panel checks the same ones first, so a wrong file
 * is refused before it is sent.
 *
 * Until the server half is deployed the list answers 404, and the panel says
 * attached files are not available yet; the rest of the page is unaffected.
 */
import React, { useId, useRef, useState } from 'react';
import { Download, Eye, FileText, Loader2, Paperclip, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import ConfirmModal from '@/components/admin/ConfirmModal';
import { formatWhen } from './docVaultModel';
import FilePreviewDialog from '@/components/admin/shared/vault-files/FilePreviewDialog';
import { ATTACHMENT_ACCEPT, FILE_KINDS, formatFileSize, kindLabel } from './attachmentsModel';
import { useDocAttachments } from './useDocAttachments';

export const NOT_AVAILABLE_YET =
  'Attached files are not available yet: the server has not been updated for them. Everything else on this page works as before.';

function AttachmentRow({ item, busy, canRemove, onView, onDownload, onRemove }) {
  const working = busy === item.id;
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2">
      <span className="min-w-0">
        <span className="flex items-center gap-1 break-all font-medium">
          <FileText className="h-4 w-4 shrink-0" aria-hidden="true" /> {item.name}
        </span>
        <span className="block text-sm text-muted-foreground">
          {[kindLabel(item.kind), formatFileSize(item.bytes), formatWhen(item.addedAt)]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
      <span className="flex flex-wrap gap-2">
        {FILE_KINDS[item.kind]?.show && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onView(item)}
            aria-label={`View ${item.name}`}
            className="gap-1"
          >
            <Eye className="h-4 w-4" aria-hidden="true" /> View
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={Boolean(busy)}
          onClick={() => onDownload(item)}
          aria-label={`Download ${item.name}`}
          className="gap-1"
        >
          {working ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Download className="h-4 w-4" aria-hidden="true" />
          )}
          Download
        </Button>
        {canRemove && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={Boolean(busy)}
            onClick={() => onRemove(item)}
            aria-label={`Remove ${item.name}`}
            className="gap-1"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove
          </Button>
        )}
      </span>
    </li>
  );
}

function PanelBody({ files, inTrash, onView, onAsk }) {
  const picker = useRef(null);
  // The Attach button names the line that says why it is switched off.
  const fullId = `${useId()}-hint`;
  if (files.status === 'idle' || files.status === 'loading') {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Reading the attached files…
      </p>
    );
  }
  if (files.status === 'unavailable') {
    return (
      <p role="note" className="text-sm text-muted-foreground">
        {NOT_AVAILABLE_YET}
      </p>
    );
  }
  if (files.status === 'error') {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
        <span>{files.error}</span>
        <Button type="button" size="sm" variant="outline" onClick={files.reload} className="gap-1">
          <RefreshCw className="h-4 w-4" aria-hidden="true" /> Try again
        </Button>
      </div>
    );
  }
  const full = files.attachments.length >= files.limit;
  const choose = async (event) => {
    const [file] = event.target.files ?? [];
    // Cleared at once, so choosing the same file again still counts as a choice.
    event.target.value = '';
    if (file) await files.attach(file);
  };
  return (
    <div className="space-y-3">
      {files.attachments.length > 0 ? (
        <ul aria-label="Attached files" className="space-y-2 text-sm">
          {files.attachments.map((item) => (
            <AttachmentRow
              key={item.id}
              item={item}
              busy={files.busy}
              canRemove={!inTrash}
              onView={onView}
              onDownload={files.download}
              onRemove={onAsk}
            />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No files attached yet.</p>
      )}
      {!inTrash && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={picker}
            type="file"
            accept={ATTACHMENT_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-label="Choose a file to attach"
            onChange={choose}
          />
          <Button
            type="button"
            size="sm"
            disabled={Boolean(files.busy) || full}
            aria-describedby={full ? fullId : undefined}
            onClick={() => picker.current?.click()}
            className="gap-1"
          >
            {files.busy === 'upload' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Paperclip className="h-4 w-4" aria-hidden="true" />
            )}
            {files.busy === 'upload' ? 'Attaching…' : 'Attach a file'}
          </Button>
          {full && (
            <span id={fullId} className="text-sm text-muted-foreground">
              This document holds {files.limit} files, the most it can. Remove one to attach
              another.
            </span>
          )}
        </div>
      )}
      {inTrash && (
        <p className="text-sm text-muted-foreground">
          This document is in Trash: its files can be downloaded, not changed. Put it back to attach
          or remove files.
        </p>
      )}
    </div>
  );
}

/**
 * @param {{ documentId: string, inTrash: boolean, isFile?: boolean, toast?: (message: object) => void }} props
 */
export default function AttachmentsPanel({ documentId, inTrash, isFile = false, toast }) {
  const files = useDocAttachments(documentId, { toast });
  const [asked, setAsked] = useState(null);
  const [removing, setRemoving] = useState(false);
  const [viewing, setViewing] = useState(null);

  const confirmRemove = async () => {
    setRemoving(true);
    await files.remove(asked);
    setRemoving(false);
    setAsked(null);
  };

  return (
    <Card aria-labelledby="doc-files-heading" role="region">
      <CardHeader className="pb-2">
        <CardTitle id="doc-files-heading" className="type-card-title flex items-center gap-2">
          <Paperclip className="h-4 w-4" aria-hidden="true" />{' '}
          {isFile ? 'The file' : 'Attached files'}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Files kept with this document, as private as its text
          {/* The limits come from the server; while it cannot answer, they are not shown. */}
          {files.status === 'unavailable'
            ? '.'
            : `: up to ${files.limit} files of up to ${formatFileSize(files.maxBytes)} each.`}{' '}
          They are not versions of the text and are not searched.
        </p>
      </CardHeader>
      <CardContent className="space-y-2">
        <PanelBody files={files} inTrash={inTrash} onView={setViewing} onAsk={setAsked} />
        <p role="status" aria-live="polite" className="text-sm text-destructive">
          {files.problem ?? ''}
        </p>
      </CardContent>
      <FilePreviewDialog
        key={viewing?.id}
        file={viewing}
        read={files.read}
        onDownload={files.download}
        onClose={() => setViewing(null)}
      />
      <ConfirmModal
        open={Boolean(asked)}
        title="Remove this file?"
        description="The file is removed from this document now, and an Ambassador application or evidence item that points at it can no longer open it. A copy stays in the storage account's own recovery for up to about 37 days, then is deleted automatically; the document and its text are not changed."
        confirmLabel="Remove the file"
        destructive
        busy={removing}
        busyLabel="Removing…"
        onConfirm={confirmRemove}
        onCancel={() => setAsked(null)}
      />
    </Card>
  );
}
