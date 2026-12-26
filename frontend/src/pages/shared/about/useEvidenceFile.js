/**
 * Reads one public evidence document, a PDF or plain text, so the window can
 * show it in place. (A picture needs no read: CertificationEvidence.jsx draws
 * it from its address.)
 *
 * The bytes are fetched, given the type their kind fixes (certificationLinks
 * KIND_TYPES) and held as an object address that is let go when the viewer
 * closes or another document is chosen. Plain text is read as text. Nothing
 * is kept after that.
 *
 * The viewer is mounted once per chosen document, so the state starts at
 * `loading` and is never reset here.
 *
 * States: `loading`, `ready` (`url` or `text`), `missing` (the server does
 * not show this document: it was taken off the public site, or the server
 * has not been updated yet) and `error`.
 */
import { useEffect, useState } from 'react';
import { evidenceFileUrl, KIND_TYPES } from './certificationLinks';

/** The largest plain-text document shown; a longer one is cut and says so. */
const TEXT_MAX = 200_000;

/**
 * One read of a document, as the state the viewer shows. A PDF comes back as
 * an object address the caller must let go; plain text as text.
 */
async function readEvidence(certId, file) {
  const response = await fetch(evidenceFileUrl(certId, file));
  if (!response.ok) return { status: response.status === 404 ? 'missing' : 'error' };
  const blob = new Blob([await response.arrayBuffer()], { type: KIND_TYPES[file.kind] });
  if (file.kind !== 'txt') return { status: 'ready', url: URL.createObjectURL(blob) };
  const text = await blob.text();
  return { status: 'ready', text: text.slice(0, TEXT_MAX), cut: text.length > TEXT_MAX };
}

export function useEvidenceFile(certId, file) {
  const [state, setState] = useState({ status: 'loading' });

  useEffect(() => {
    let gone = false;
    let made = null;
    readEvidence(certId, file)
      .then((next) => {
        made = next.url || null;
        // The viewer closed while the document was being read: keep nothing.
        if (gone && made) URL.revokeObjectURL(made);
        if (!gone) setState(next);
      })
      .catch(() => {
        if (!gone) setState({ status: 'error' });
      });
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [certId, file]);

  return state;
}
