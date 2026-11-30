/**
 * The rows of a write's own re-read (#1951). What must hold: `rowsOf` answers
 * what the read its refresh started fetched, whatever other reads of the
 * same list answer and in whatever order; and it answers null, never another
 * read's rows, when its own read did not land or was never started.
 */
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import useOwnRead from './useOwnRead';

/** A loader whose requests the test answers one by one, in any order. */
function heldLoader() {
  const requests = [];
  const loader = () =>
    new Promise((resolve) => {
      requests.push(resolve);
    });
  return { loader, requests };
}

/** A stand-in for a guarded list's `refresh`: it reads through `load` and says whether that read landed. */
const refreshThrough =
  (load, landed = true) =>
  async () => {
    await load();
    return landed;
  };

describe('useOwnRead', () => {
  it('answers the rows its own read fetched, though an older read answers after it', async () => {
    const { loader, requests } = heldLoader();
    const { result } = renderHook(() => useOwnRead(loader));
    const { load, rowsOf } = result.current;

    load(); // an older read of the list, still out
    const own = rowsOf(refreshThrough(load));
    expect(requests).toHaveLength(2);
    requests[1](['the newer rows']);
    requests[0](['the older rows']);
    await expect(own).resolves.toEqual(['the newer rows']);
  });

  it('answers its own rows when a newer read starts and answers first, as long as its own landed', async () => {
    const { loader, requests } = heldLoader();
    const { result } = renderHook(() => useOwnRead(loader));
    const { load, rowsOf } = result.current;

    const own = rowsOf(refreshThrough(load));
    load(); // a read started after it
    requests[1](['a later read']);
    requests[0](['its own rows']);
    await expect(own).resolves.toEqual(['its own rows']);
  });

  it('answers null when its read did not land', async () => {
    const { loader, requests } = heldLoader();
    const { result } = renderHook(() => useOwnRead(loader));
    const { load, rowsOf } = result.current;

    const own = rowsOf(refreshThrough(load, false));
    requests[0](['rows that were set aside']);
    await expect(own).resolves.toBeNull();
  });

  it('answers null, not an earlier read’s rows, when the refresh started no read', async () => {
    const { loader, requests } = heldLoader();
    const { result } = renderHook(() => useOwnRead(loader));
    const { load, rowsOf } = result.current;

    load();
    requests[0](['an earlier read']);
    await expect(rowsOf(async () => true)).resolves.toBeNull();
  });

  it('keeps the same two functions from one draw to the next', () => {
    const { loader } = heldLoader();
    const { result, rerender } = renderHook(() => useOwnRead(loader));
    const first = result.current;
    rerender();
    expect(result.current.load).toBe(first.load);
    expect(result.current.rowsOf).toBe(first.rowsOf);
  });
});
