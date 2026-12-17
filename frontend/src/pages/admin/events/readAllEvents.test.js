/**
 * The Events page reads the list a page at a time (#2228): it follows the
 * server's continuation token to the last page, works against a server that
 * answers everything at once, and says when the list was cut short. Every
 * value is made up.
 */
import { describe, expect, it, vi } from 'vitest';
import { MAX_LIST_PAGES, readAllEvents } from './useEvents';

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
    expect(answer.complete).toBe(true);
    expect(answer.events.map((e) => e.name)).toEqual([
      'Example Event 1',
      'Example Event 2',
      'Example Event 3',
    ]);
  });

  it('reads once from a server that answers everything with no token', async () => {
    const read = vi.fn(async () => ({ events: [event(1)], total: 1 }));
    const answer = await readAllEvents(read);
    expect(read).toHaveBeenCalledTimes(1);
    expect(answer).toEqual({ events: [event(1)], complete: true });
  });

  it('stops after MAX_LIST_PAGES and says the list is incomplete', async () => {
    let n = 0;
    const read = vi.fn(async () => ({ events: [event(1)], continuationToken: `t${(n += 1)}` }));
    const answer = await readAllEvents(read);
    expect(read).toHaveBeenCalledTimes(MAX_LIST_PAGES);
    expect(answer.complete).toBe(false);
  });
});
