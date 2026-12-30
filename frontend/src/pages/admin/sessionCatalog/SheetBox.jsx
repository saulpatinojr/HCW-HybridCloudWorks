/**
 * The sheet PDF of a session profile (#2451): one private file. `SheetLine`
 * says which file is stored and downloads it; `SheetEditor` also stores,
 * replaces and removes it. Each press is sent at once, on its own, not with
 * the profile form's Save. The buttons are off while a request is out, so a
 * double press cannot send twice.
 */
import React, { useRef, useState } from 'react';
import { Download, FileText, Trash2, Upload } from 'lucide-react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import { Button } from '@/components/ui/button';
import { PROFILE_LIMITS } from './catalogModel';
import { formatFileSize } from './sheetFile';

export const NO_SHEET = 'No sheet PDF stored yet.';

export function SheetLine({ sheet, busy, onDownload }) {
  if (!sheet) return <p className="text-sm text-muted-foreground">{NO_SHEET}</p>;
  const added = sheet.addedAt ? `added ${new Date(sheet.addedAt).toLocaleDateString()}` : '';
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <span className="min-w-0 text-sm">
        <span className="flex items-center gap-1 break-all font-medium">
          <FileText className="h-4 w-4 shrink-0" aria-hidden="true" /> {sheet.name}
        </span>
        <span className="block text-muted-foreground">
          {[formatFileSize(sheet.bytes), added].filter(Boolean).join(' · ')}
        </span>
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={onDownload}
        className="gap-1"
      >
        <Download className="h-4 w-4" aria-hidden="true" /> Download sheet
      </Button>
    </div>
  );
}

export default function SheetEditor({ sheet, busy, onDownload, onUpload, onRemove }) {
  const picker = useRef(null);
  const [asking, setAsking] = useState(false);
  const choose = async (event) => {
    const [file] = event.target.files ?? [];
    // Cleared at once, so choosing the same file again still counts as a choice.
    event.target.value = '';
    if (file) await onUpload(file);
  };
  const confirmRemove = async () => {
    setAsking(false);
    await onRemove();
  };
  return (
    <section
      aria-label="Sheet PDF"
      className="space-y-3 rounded-xl border border-border bg-card p-4 md:p-6"
    >
      <h3 className="type-card-title text-foreground">Sheet PDF</h3>
      <p className="text-sm text-muted-foreground">
        One private PDF of at most {PROFILE_LIMITS.sheetBytes / (1024 * 1024)} MB. It is stored,
        replaced or removed as soon as you press, without Save.
      </p>
      <SheetLine sheet={sheet} busy={busy} onDownload={onDownload} />
      <div className="flex flex-wrap gap-2">
        <input
          ref={picker}
          type="file"
          accept=".pdf,application/pdf"
          className="sr-only"
          tabIndex={-1}
          aria-label="Choose the sheet PDF"
          onChange={choose}
        />
        <Button
          type="button"
          size="sm"
          disabled={busy}
          onClick={() => picker.current?.click()}
          className="gap-1"
        >
          <Upload className="h-4 w-4" aria-hidden="true" />{' '}
          {sheet ? 'Replace the PDF' : 'Upload the PDF'}
        </Button>
        {sheet && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => setAsking(true)}
            className="gap-1"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove the PDF
          </Button>
        )}
      </div>
      <ConfirmModal
        open={asking}
        title="Remove the sheet PDF?"
        description="The PDF is removed from this session. The rest of the profile stays. It cannot be put back from this page."
        confirmLabel="Remove the PDF"
        destructive
        onConfirm={confirmRemove}
        onCancel={() => setAsking(false)}
      />
    </section>
  );
}
