import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  fetchPublicPieces,
  PUBLIC_PIECES_OLD_SERVER_QUERIES,
  PUBLIC_PIECES_QUERY,
} from './publicPieces';
import { PUBLIC_STATUSES } from './livePages';

const getJSON = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: (...args) => getJSON(...args) }));

const refusedOrder = () =>
  Promise.reject(Object.assign(new Error('sort must be one of'), { status: 400 }));

describe('fetchPublicPieces (#1992)', () => {
  beforeEach(() => {
    getJSON.mockReset();
  });

  it('asks for the public set ordered by _ts, never narrowed to the Live flag', async () => {
    getJSON.mockResolvedValue({
      items: [
        { id: 'a', contentStatus: 'published', Live: false },
        { id: 'b', contentStatus: 'drafting', Live: true },
      ],
    });
    const items = await fetchPublicPieces();
    expect(getJSON).toHaveBeenCalledTimes(1);
    expect(getJSON).toHaveBeenCalledWith(PUBLIC_PIECES_QUERY);
    expect(PUBLIC_PIECES_QUERY).toContain('public=true');
    expect(PUBLIC_PIECES_QUERY).toContain('sort=_ts');
    expect(PUBLIC_PIECES_QUERY).not.toContain('live=true');
    // Each row is held to the browser's copy of the rule as well.
    expect(items.map((i) => i.id)).toEqual(['a']);
  });

  it('against an older server, merges the Live flag and the published statuses once each', async () => {
    getJSON.mockImplementation((path) => {
      if (path === PUBLIC_PIECES_QUERY) return refusedOrder();
      if (path.includes('live=true')) {
        return Promise.resolve({
          items: [
            { id: 'flag', Live: true },
            { id: 'both', Live: true },
          ],
        });
      }
      return Promise.resolve({
        items: [
          { id: 'both', Live: true, contentStatus: 'published' },
          { id: 'unmarked', Live: false, contentStatus: 'published' },
        ],
      });
    });
    const items = await fetchPublicPieces();
    expect(getJSON.mock.calls.map(([p]) => p)).toEqual([
      PUBLIC_PIECES_QUERY,
      ...PUBLIC_PIECES_OLD_SERVER_QUERIES,
    ]);
    expect(items.map((i) => i.id)).toEqual(['flag', 'both', 'unmarked']);
    // The status read names every status the rule calls public.
    for (const status of PUBLIC_STATUSES) {
      expect(PUBLIC_PIECES_OLD_SERVER_QUERIES[1]).toContain(status);
    }
  });

  it('passes any other failure on, and does not fall back', async () => {
    getJSON.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));
    await expect(fetchPublicPieces()).rejects.toThrow('boom');
    expect(getJSON).toHaveBeenCalledTimes(1);
  });
});
