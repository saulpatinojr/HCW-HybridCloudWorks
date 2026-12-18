/**
 * The Events page reads the list a page at a time (#2228): it follows the
 * server's continuation token to the last page, works against a server that
 * answers everything at once, and never shows a list with events missing. Every
 * value is made up.
 */
import { describe, expect, it, vi } from 'vitest';
import { readAllEvents } from './useEvents';

const event = (n, startDate = `2031-05-${String(10 + n).padStart(2, '0')}`) => ({
  id: `attend_event_00000000-0000-4000-8000-00000000000${n}`,
  name: `Example Event ${n}`,
  startDate,
});

describe('readAllEvents', () => {
  it('follows the token to the last page and sorts the whole list', async () => {
    const pages = {
      'cms/attend-events': { events: [event(3)], continuationToken: 'tok+1/=' },
      'cms/attend-events?continuationToken=tok%2B1%2F%3D': {
        events: [event(1)],
        continuationToken: 'tok2',
      },
      'cms/attend-events?continuationToken=tok2': { events: [event(2)], continuationToken: null },
    };
    const read = vi.fn(async (route) => pages[route]);
    const answer = await readAllEvents(read);
    expect(read).toHaveBeenCalledTimes(3);
    expect(answer.map((e) => e.name)).toEqual([
      'Example Event 1',
      'Example Event 2',
      'Example Event 3',
    ]);
  });

  it('reads once from a server that answers everything with no token', async () => {
    const read = vi.fn(async () => ({ events: [event(1)], total: 1 }));
    const answer = await readAllEvents(read);
    expect(read).toHaveBeenCalledTimes(1);
    expect(answer).toEqual([event(1)]);
  });

  it('keeps following the token well past the old 50-page stop', async () => {
    // 60 pages of 100 events is 6,000 events: more than the old cap of
    // 50 pages (5,000 events at the default page size) left on screen.
    const PAGES = 60;
    const PER_PAGE = 100;
    const read = vi.fn(async (route) => {
      const match = /continuationToken=p(\d+)$/.exec(route);
      const page = match ? Number(match[1]) : 0;
      const events = Array.from({ length: PER_PAGE }, (_, i) => ({
        id: `attend_event_${page}_${i}`,
        name: `Example Event ${page}-${i}`,
        startDate: '2031-05-10',
      }));
      return { events, continuationToken: page + 1 < PAGES ? `p${page + 1}` : null };
    });
    const answer = await readAllEvents(read);
    expect(read).toHaveBeenCalledTimes(PAGES);
    expect(answer).toHaveLength(PAGES * PER_PAGE);
    expect(new Set(answer.map((e) => e.id)).size).toBe(PAGES * PER_PAGE);
  });

  it('refuses a token the server already gave rather than loop or cut the list short', async () => {
    const read = vi.fn(async () => ({ events: [event(1)], continuationToken: 'same' }));
    await expect(readAllEvents(read)).rejects.toThrow(/same page of events twice/);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
