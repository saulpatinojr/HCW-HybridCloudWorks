/**
 * The document a link names (`?document=<id>`, `vaultDocumentHref` in
 * vault-files/vaultFiles.js): it is opened once the page may ask the server, the way a
 * press on its row opens it. A link followed while the vault is already open
 * changes the parameter, and the new document opens.
 *
 * The parameter is read from the router, and it is taken out of the address
 * as soon as the document it names is no longer the open one: the owner went
 * back to the list or opened another, the document was moved to Trash or
 * deleted, or it could not be opened at all. A reload then does not open it
 * again. While the document stays open (behind the upload panel, say) the
 * address keeps naming it.
 *
 * `open` is the page's own way to open a document, which also closes a form
 * that is up, so a form is never left aimed at another document. Only its
 * newest version is called, so it need not keep one identity.
 */
import { useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';
import { LINK_PARAMS } from '@/lib/itemLinks';

/**
 * @param {object} p
 * @param {boolean} p.ready the page may ask the server
 * @param {(id: string) => void} p.open open a document the way the page does
 * @param {string|null} p.openId the document that is open now, if any
 * @param {boolean} p.opening a document is being fetched
 * @param {boolean} p.failed the last open did not work
 */
export function useLinkedDocument({ ready, open, openId, opening, failed }) {
  const [params, setParams] = useSearchParams();
  const linked = params.get(LINK_PARAMS.document);
  const openNow = useRef(open);
  // Kept current by an effect that runs before the one below, in the same pass.
  useEffect(() => {
    openNow.current = open;
  });
  // How far the linked document got: its fetch was seen, and it was on screen.
  const fetched = useRef(null);
  const shown = useRef(null);

  useEffect(() => {
    if (ready && linked) openNow.current(linked);
  }, [ready, linked]);

  const forget = useCallback(() => {
    setParams(
      (before) => {
        const next = new URLSearchParams(before);
        next.delete(LINK_PARAMS.document);
        return next;
      },
      { replace: true }
    );
  }, [setParams]);

  useEffect(() => {
    if (!linked) return;
    if (opening) {
      fetched.current = linked;
      return;
    }
    if (openId === linked) {
      shown.current = linked;
      return;
    }
    const closed = shown.current === linked;
    const neverOpened = fetched.current === linked && failed;
    if (closed || neverOpened) forget();
  }, [linked, opening, openId, failed, forget]);
}
