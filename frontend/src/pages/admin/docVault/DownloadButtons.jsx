/**
 * "Download .docx" and "Download .pdf" on an open document (owner decision
 * 2026-12-05). The file is made in this browser from the text on the screen
 * and saved by the browser's own download: nothing is sent anywhere.
 *
 * The code that makes the files, and the two libraries it uses, are loaded
 * only when a button is pressed (`import()`), so an admin page that never
 * downloads a document never downloads them either.
 */
import React, { useId, useState } from 'react';
import { FileDown, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export const DOWNLOAD_FAILED =
  'The file could not be made in this browser. Nothing was sent anywhere; copy the text instead, or try again.';

/** The default maker: the export module, loaded on first use. */
const loadMaker = async () => (await import('./docExport')).downloadDocument;

/**
 * @param {{
 *   title: string,
 *   body: string,
 *   version?: number|null,
 *   makeFile?: () => Promise<(kind: 'docx'|'pdf', doc: { title: string, body: string }) => Promise<void>>,
 * }} props `version` names an earlier version in the file's name; `makeFile` is for tests.
 */
export default function DownloadButtons({ title, body, version = null, makeFile = loadMaker }) {
  const [busy, setBusy] = useState(null);
  const [failed, setFailed] = useState(false);
  // Both buttons name the line under them, so a screen reader reads it with each.
  const hintId = `${useId()}-hint`;
  const fileTitle = version ? `${title} (version ${version})` : title;

  const download = async (kind) => {
    setBusy(kind);
    setFailed(false);
    try {
      const make = await makeFile();
      await make(kind, { title: fileTitle, body });
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  const button = (kind, label) => (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={Boolean(busy)}
      aria-busy={busy === kind}
      aria-describedby={hintId}
      onClick={() => download(kind)}
      className="gap-1"
    >
      {busy === kind ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : (
        <FileDown className="h-4 w-4" aria-hidden="true" />
      )}
      {label}
    </Button>
  );

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        {button('docx', 'Download .docx')}
        {button('pdf', 'Download .pdf')}
      </div>
      <p id={hintId} className="text-xs text-muted-foreground">
        Makes a Word or PDF file of the text shown, in this browser. Headings, bold, italic, lists
        and links are kept.
      </p>
      <p role="status" aria-live="polite" className="text-xs text-destructive">
        {failed ? DOWNLOAD_FAILED : ''}
      </p>
    </div>
  );
}
