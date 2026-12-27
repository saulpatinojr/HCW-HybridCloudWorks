/**
 * What is in a stored file, drawn on the page: a picture, a PDF or text.
 * Anything else (Word, Excel, PowerPoint, a HEIC picture) says so and offers
 * the download.
 *
 * HOW EACH IS DRAWN, AND WHY IT IS SAFE. The bytes are fetched with the
 * admin's sign-in and never leave this browser tab. A picture is drawn from a
 * `data:` address, and a PDF in a frame from a `blob:` address, the one
 * source `frame-src` gained for it (staticwebapp.config.json, csp.test.js).
 * The type is always the one its KIND has, never the one the answer claims,
 * so no stored file can be drawn as a web page. Text goes in a read-only box.
 *
 * A browser with no PDF viewer of its own (many phones) is given the link
 * that opens the file instead of an empty frame.
 */
import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FILE_KINDS, kindLabel } from '@/pages/admin/docVault/attachmentsModel';
import { kindOf } from './vaultFiles';

/** The most text drawn on the page; the whole file is in the download. */
const MAX_TEXT_CHARS = 200000;

const dataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/** The bytes as the page can draw them, typed by their kind and nothing else. */
async function drawable(blob, { show, contentType }) {
  if (show === 'text') return { text: (await blob.text()).slice(0, MAX_TEXT_CHARS) };
  const typed = new Blob([blob], { type: contentType });
  if (show === 'image') return { url: await dataUrl(typed) };
  return { url: URL.createObjectURL(typed) };
}

const letGo = (made) => {
  if (made?.url?.startsWith('blob:')) URL.revokeObjectURL(made.url);
};

/** Reads and prepares one file; the address it made is let go when the file changes. */
function useDrawable(file, read, format) {
  const [state, setState] = useState({ status: 'loading' });
  useEffect(() => {
    if (!format?.show) return undefined;
    let gone = false;
    let made = null;
    (async () => {
      try {
        made = await drawable(await read(file), format);
        if (gone) letGo(made);
        else setState({ status: 'ready', ...made });
      } catch (error) {
        if (!gone) setState({ status: 'error', error: error?.message });
      }
    })();
    return () => {
      gone = true;
      letGo(made);
    };
  }, [file, read, format]);
  return state;
}

function PdfFrame({ url, name }) {
  const canDraw = typeof navigator === 'undefined' || navigator.pdfViewerEnabled !== false;
  return (
    <div className="space-y-2">
      {canDraw ? (
        <iframe
          src={url}
          title={`Preview of ${name}`}
          className="h-[60vh] w-full rounded-md border bg-muted"
        />
      ) : (
        <p className="mb-0 text-sm text-muted-foreground">
          This browser does not draw PDFs inside a page. Open it on its own instead.
        </p>
      )}
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 text-sm underline"
      >
        Open in a new tab <ExternalLink className="h-3 w-3" aria-hidden="true" />
      </a>
    </div>
  );
}

function Drawn({ file, show, state }) {
  if (state.status === 'loading') {
    return (
      <p role="status" className="mb-0 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Opening the file…
      </p>
    );
  }
  if (state.status === 'error') {
    return (
      <p role="alert" className="mb-0 text-sm text-destructive">
        {state.error || 'The file could not be opened.'}
      </p>
    );
  }
  if (show === 'pdf') return <PdfFrame url={state.url} name={file.name} />;
  if (show === 'image') {
    return (
      <img
        src={state.url}
        alt={`Preview of ${file.name}`}
        className="mx-auto max-h-[60vh] max-w-full rounded-md border object-contain"
      />
    );
  }
  return (
    <textarea
      readOnly
      aria-label={`Text of ${file.name}`}
      value={state.text}
      rows={16}
      className="w-full rounded-md border border-input bg-muted/30 p-2 font-mono text-xs"
    />
  );
}

/**
 * Give it a `key` that names the file, so another file starts it afresh.
 * @param {object} props
 * @param {{ name: string, kind?: string }} props.file
 * @param {(file: object) => Promise<Blob>} props.read a stable function that fetches its bytes
 * @param {(file: object) => void} props.onDownload
 */
export default function FilePreview({ file, read, onDownload }) {
  const format = FILE_KINDS[kindOf(file)] ?? null;
  const state = useDrawable(file, read, format);
  return (
    <div className="space-y-3" data-testid="file-preview">
      {format?.show ? (
        <Drawn file={file} show={format.show} state={state} />
      ) : (
        <p className="mb-0 rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          {format ? `${kindLabel(kindOf(file))} files` : 'Files of this kind'} cannot be shown on
          the page. Download it to open it in its own program.
        </p>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => onDownload(file)}
        className="gap-1"
      >
        <Download className="h-4 w-4" aria-hidden="true" /> Download
      </Button>
    </div>
  );
}
