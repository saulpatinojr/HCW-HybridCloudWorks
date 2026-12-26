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

export function useEvidenceFile(certId, file) {
  const [state, setState] = useState({ status: 'loading' });

  useEffect(() => {
    if (!file) return undefined;
    let gone = false;
    let made = null;
    (async () => {
      try {
        const response = await fetch(evidenceFileUrl(certId, file));
        if (gone) return;
        if (response.status === 404) return setState({ status: 'missing' });
        if (!response.ok) return setState({ status: 'error' });
        const type = KIND_TYPES[file.kind];
        const blob = new Blob([await response.arrayBuffer()], { type });
        if (gone) return;
        if (file.kind === 'txt') {
          const text = await blob.text();
          if (gone) return;
          return setState({
            status: 'ready',
            text: text.slice(0, TEXT_MAX),
            cut: text.length > TEXT_MAX,
          });
        }
        made = URL.createObjectURL(blob);
        setState({ status: 'ready', url: made });
      } catch {
        if (!gone) setState({ status: 'error' });
      }
      return undefined;
    })();
    return () => {
      gone = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [certId, file]);

  return state;
}
