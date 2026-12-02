/**
 * The gallery's guarded write of a page (propagate.js): which refusals count
 * as "the page changed since it was read", and that the write is tried again
 * from a fresh read when one of them comes back.
 *
 * The shared test (lib/cosmos-precondition.js) reads the number 412 under the
 * names `code` and `statusCode`. The gallery's own check, isChangedSinceRead,
 * has also accepted it under `status` since it was written; that is kept, and
 * held here (#2051).
 */
import { describe, expect, it, vi } from 'vitest';
import { isChangedSinceRead, patchContentWithEtag } from './propagate.js';

const refusal = (fields) => Object.assign(new Error('the write was refused'), fields);

describe('isChangedSinceRead', () => {
  it('accepts 412 under each of the three names', () => {
    for (const name of ['code', 'statusCode', 'status']) {
      expect(isChangedSinceRead(refusal({ [name]: 412 })), name).toBe(true);
    }
  });

  it('does not accept another number, or no number at all', () => {
    for (const name of ['code', 'statusCode', 'status']) {
      expect(isChangedSinceRead(refusal({ [name]: 409 })), name).toBe(false);
    }
    expect(isChangedSinceRead(new Error('412 precondition failed'))).toBe(false);
    expect(isChangedSinceRead(null)).toBe(false);
  });
});

describe('patchContentWithEtag', () => {
  /** A store whose first guarded write is refused with `fields`, and whose second goes through. */
  const storeRefusingOnce = (fields) => {
    let reads = 0;
    return {
      readDoc: vi.fn(async () => ({ id: 'page-1', _etag: `"read-${++reads}"`, title: 'old' })),
      patchDoc: vi
        .fn()
        .mockRejectedValueOnce(refusal(fields))
        .mockResolvedValueOnce({}),
    };
  };

  it.each([['code'], ['statusCode'], ['status']])(
    'reads the page again and writes under the new ETag when the refusal carries 412 as %s',
    async (name) => {
      const store = storeRefusingOnce({ [name]: 412 });
      const written = await patchContentWithEtag(store, 'page-1', () => ({ title: 'new' }));
      expect(written).toBe(true);
      expect(store.patchDoc).toHaveBeenCalledTimes(2);
      expect(store.patchDoc.mock.calls[0][3]).toEqual({ ifMatch: '"read-1"' });
      expect(store.patchDoc.mock.calls[1][3]).toEqual({ ifMatch: '"read-2"' });
    }
  );

  it('throws any other failure as it came, without a second write', async () => {
    const store = storeRefusingOnce({ code: 500 });
    await expect(patchContentWithEtag(store, 'page-1', () => ({ title: 'new' }))).rejects.toMatchObject({
      code: 500,
    });
    expect(store.patchDoc).toHaveBeenCalledTimes(1);
  });
});
