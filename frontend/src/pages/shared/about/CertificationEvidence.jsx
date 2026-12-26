/**
 * The Evidence view of a certification's window: the items the owner made
 * public, and the viewer that shows a chosen document in place.
 *
 * A document opens inside the window (a PDF in a frame, a picture as a
 * picture, text as text) with a Back control to the list. There is no
 * download control. A link item goes to another site, which usually refuses
 * to be shown inside a page, so it opens in a new tab and is marked as a
 * link.
 */
import React, { useEffect, useRef, useState } from 'react';
import { evidenceFileUrl } from './certificationLinks';
import { useEvidenceFile } from './useEvidenceFile';

export const NO_EVIDENCE = 'No evidence documents are available for this certification.';

const KIND_ICONS = { pdf: 'picture_as_pdf', txt: 'article' };
const iconFor = (item) => (item.type === 'link' ? 'link' : KIND_ICONS[item.kind] || 'image');

const ROW =
  'flex w-full items-center gap-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/60 dark:bg-slate-800/50 px-3 py-2.5 text-left text-sm text-slate-900 dark:text-slate-100 hover:border-accent-blue focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-blue transition-colors';

function Note({ children, role = 'status' }) {
  return (
    <p role={role} className="py-8 text-center text-sm text-slate-600 dark:text-slate-300">
      {children}
    </p>
  );
}

function PdfFrame({ url, name }) {
  const canDraw = typeof navigator === 'undefined' || navigator.pdfViewerEnabled !== false;
  return (
    <div className="space-y-2">
      {canDraw && (
        <iframe
          // `toolbar=0` asks the built-in viewer to leave its own toolbar out.
          src={`${url}#toolbar=0&navpanes=0`}
          title={name}
          className="h-[65vh] w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white"
        />
      )}
      <p className="text-xs text-slate-600 dark:text-slate-300">
        {canDraw
          ? 'If the document does not appear, '
          : 'This browser does not show a PDF inside a page. '}
        <a href={url} className="underline text-accent-blue">
          open it on its own page
        </a>
        , then use Back to return.
      </p>
    </div>
  );
}

/**
 * A picture is drawn straight from its address, with no read of its own: the
 * site's content policy lets a picture come from the site's API and not from
 * an address made in the page. One the server does not show says so.
 */
function Picture({ certId, file }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <Note role="alert">This document is not available right now.</Note>;
  return (
    <img
      src={evidenceFileUrl(certId, file)}
      alt={file.name}
      onError={() => setFailed(true)}
      className="mx-auto max-h-[65vh] max-w-full rounded-lg border border-slate-200 dark:border-slate-700 object-contain"
    />
  );
}

/** A PDF or a text document, read first and then shown. */
function ReadDocument({ certId, file }) {
  const state = useEvidenceFile(certId, file);
  return (
    <>
      {state.status === 'loading' && <Note>Opening the document…</Note>}
      {state.status === 'missing' && (
        <Note role="alert">This document is not available right now.</Note>
      )}
      {state.status === 'error' && (
        <Note role="alert">The document could not be opened. Try again in a moment.</Note>
      )}
      {state.status === 'ready' && file.kind === 'pdf' && (
        <PdfFrame url={state.url} name={file.name} />
      )}
      {state.status === 'ready' && state.text !== undefined && (
        <>
          <textarea
            readOnly
            aria-label={`Text of ${file.name}`}
            value={state.text}
            className="h-[65vh] w-full resize-none rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 font-mono text-xs text-slate-900 dark:text-slate-100"
          />
          {state.cut && (
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Only the start of this document is shown.
            </p>
          )}
        </>
      )}
    </>
  );
}

const PICTURES = ['png', 'jpg', 'gif', 'webp'];

function Viewer({ certId, file, onBack }) {
  const back = useRef(null);
  useEffect(() => {
    back.current?.focus();
  }, []);
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <button
          ref={back}
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-sm font-medium text-accent-blue hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-blue"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            arrow_back
          </span>
          Back to the list
        </button>
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 dark:text-white">
          {file.name}
        </h3>
      </div>
      {PICTURES.includes(file.kind) ? (
        <Picture certId={certId} file={file} />
      ) : (
        <ReadDocument certId={certId} file={file} />
      )}
    </div>
  );
}

/**
 * @param {object} props
 * @param {object} props.cert the certification the window shows. The window gives this
 *   view a `key` of the certification's id, so another certification starts at its own list.
 */
export default function CertificationEvidence({ cert }) {
  const [open, setOpen] = useState(null);

  if (open) return <Viewer certId={cert.id} file={open} onBack={() => setOpen(null)} />;
  if (cert.evidence.length === 0) return <Note>{NO_EVIDENCE}</Note>;
  return (
    <ul aria-label="Evidence" className="space-y-2">
      {cert.evidence.map((item) => (
        <li
          key={
            item.type === 'link' ? `link:${item.url}` : `${item.documentId}:${item.attachmentId}`
          }
        >
          {item.type === 'link' ? (
            <a href={item.url} target="_blank" rel="noopener noreferrer" className={ROW}>
              <span
                className="material-symbols-outlined text-[20px] text-slate-500"
                aria-hidden="true"
              >
                {iconFor(item)}
              </span>
              <span className="min-w-0 flex-1 break-words">{item.label}</span>
              <span className="flex shrink-0 items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                Link
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  open_in_new
                </span>
                <span className="sr-only">, opens in a new tab</span>
              </span>
            </a>
          ) : (
            <button type="button" className={ROW} onClick={() => setOpen(item)}>
              <span
                className="material-symbols-outlined text-[20px] text-slate-500"
                aria-hidden="true"
              >
                {iconFor(item)}
              </span>
              <span className="min-w-0 flex-1 break-words">{item.name}</span>
              <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">View</span>
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
