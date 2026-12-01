/**
 * The rows of a write's OWN re-read (#1951).
 *
 * A list on this page is read through `useGuardedLoad`, whose `refresh()`
 * says only whether its read landed (true or false), not what it fetched.
 * "Attach from Pages" needs the rows themselves: the evidence list as it
 * stood right after its import, to tell a row that is there from one that
 * has been removed.
 *
 * Those rows must come from the read that this very refresh started. A list
 * can be read more than once at a time, and the answers can come back in any
 * order; an older read answering late must never stand in for a newer one.
 * So nothing here keeps "the latest rows". What is kept is the request each
 * read starts:
 *
 *   load     the loader to give `useGuardedLoad` in place of the plain one.
 *            It notes the request it has just started and hands it on.
 *   rowsOf   runs a `refresh` and answers the rows its own read fetched, or
 *            null when that read did not land (it failed, a newer read
 *            replaced it, or the list is not being read yet).
 *
 * `refresh()` starts its read before it returns, so the request noted right
 * after the call is the one that call started; no other code runs between
 * the two lines. Answers arriving later, in whatever order, change nothing
 * that `rowsOf` has already taken hold of.
 */
import { useCallback, useRef } from 'react';

export default function useOwnRead(loader) {
  const started = useRef(null);
  const load = useCallback(() => {
    const request = loader();
    started.current = request;
    return request;
  }, [loader]);
  const rowsOf = useCallback(async (refresh) => {
    const before = started.current;
    const landed = refresh();
    const mine = started.current;
    // No new request means the refresh read nothing; a read that did not land has no rows to give.
    const own = mine !== before && (await landed);
    return own ? mine : null;
  }, []);
  return { load, rowsOf };
}
