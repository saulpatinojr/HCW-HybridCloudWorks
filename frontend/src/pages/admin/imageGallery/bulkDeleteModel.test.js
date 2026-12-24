import { describe, it, expect, vi, beforeEach } from 'vitest';
import { bulkDeleteImages, DELETE_BATCH } from '@/lib/bulkDeleteImages';
import { bulkDeleteMessage, sortDeleteResults, usesInWords } from './bulkDeleteModel';

const postJSON = vi.fn();
vi.mock('@/lib/api', () => ({
  postJSON: (...args) => postJSON(...args),
  getJSON: vi.fn(),
  sendJSON: vi.fn(),
}));

const items = Array.from({ length: 12 }, (_, i) => ({ id: `i${i}`, galleryCollection: 'c' }));
const allOk = (_route, body) =>
  Promise.resolve({ results: body.items.map(({ id }) => ({ id, ok: true })) });

describe('bulkDeleteImages', () => {
  beforeEach(() => {
    postJSON.mockReset();
  });

  it('sends a few pictures at a time, and confirms only when told to', async () => {
    postJSON.mockImplementation(allOk);
    const { results, stopped } = await bulkDeleteImages(items);
    expect(results.map((r) => r.id)).toEqual(items.map((i) => i.id));
    expect(stopped).toBeNull();
    expect(postJSON.mock.calls.every(([, body]) => body.items.length <= DELETE_BATCH)).toBe(true);
    expect(postJSON.mock.calls.some(([, body]) => 'force' in body)).toBe(false);
    await bulkDeleteImages(items.slice(0, 1), { force: true });
    expect(postJSON.mock.lastCall[1].force).toBe(true);
  });

  it('stops at a request that fails, and keeps the answers it had', async () => {
    postJSON.mockImplementationOnce(allOk).mockRejectedValueOnce(new Error('timed out'));
    const { results, stopped } = await bulkDeleteImages(items);
    expect(results).toHaveLength(DELETE_BATCH);
    expect(postJSON).toHaveBeenCalledTimes(2);
    expect(bulkDeleteMessage(sortDeleteResults(items, results), stopped)).toBe(
      'At least 5 images deleted permanently. The server did not answer in time, so up to 5 more may still be deleted. Wait a minute, press Refresh, then try again.'
    );
  });
});

describe('sortDeleteResults', () => {
  it('counts a picture on too many pages as failed, because confirming cannot delete it', () => {
    const sorted = sortDeleteResults(items, [{ id: 'i0', ok: false, inUse: true, moreThan: 500 }]);
    expect(sorted.inUse).toEqual([]);
    expect(bulkDeleteMessage(sorted, null)).toBe(
      '0 images deleted permanently. 1 failed: shown on more than 500 pages, too many to change in one go.'
    );
  });
});

describe('bulkDeleteMessage', () => {
  it('gives the reason when the server answered with one', () => {
    const refused = Object.assign(new Error('Publisher role needed.'), { status: 403 });
    expect(bulkDeleteMessage(sortDeleteResults(items, []), refused)).toBe(
      '0 images deleted permanently. The delete stopped early: Publisher role needed.'
    );
  });
});

describe('usesInWords', () => {
  it('names every page once, and a kind of record without a status', () => {
    const page = (n) => ({ id: `p${n}`, title: `Page ${n}`, status: 'draft' });
    expect(usesInWords([page(1), page(1)])).toBe('Page 1 (draft)');
    expect(usesInWords([page(1), page(2), page(3), page(4)])).toBe(
      'Page 1 (draft), Page 2 (draft), Page 3 (draft), Page 4 (draft)'
    );
    expect(usesInWords([{ id: 'x', title: 'A newsletter', status: '', otherRecord: true }])).toBe(
      'A newsletter'
    );
    expect(usesInWords([{ id: 'y' }])).toBe('Untitled page');
  });
});
