/**
 * The document a link names (`?document=<id>`, `vaultDocumentHref` in
 * lib/itemLinks.js): it is opened once the page may ask the server, the way a
 * press on its row opens it.
 *
 * The parameter is read from the router, and `forget` takes it out of the
 * address when the owner goes somewhere else in the vault, so a reload does
 * not open the document again. A link followed while the vault is already
 * open changes the parameter, and the new document opens.
 */
import { useCallback, useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { LINK_PARAMS } from '@/lib/itemLinks';

export function useLinkedDocument({ ready, open }) {
  const [params, setParams] = useSearchParams();
  const linked = params.get(LINK_PARAMS.document);

  useEffect(() => {
    if (ready && linked) open(linked);
  }, [ready, linked, open]);

  const forget = useCallback(() => {
    if (!linked) return;
    setParams(
      (before) => {
        const next = new URLSearchParams(before);
        next.delete(LINK_PARAMS.document);
        return next;
      },
      { replace: true }
    );
  }, [linked, setParams]);

  return { forget };
}
