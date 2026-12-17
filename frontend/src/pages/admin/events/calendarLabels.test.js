/**
 * Events to attend on the admin Calendar (#2228): labelled "Attending", with
 * an icon of their own, never mistaken for a talk ("Speaking"), and their
 * statuses read in plain words. Every value is made up.
 */
import { describe, expect, it } from 'vitest';
import {
  KINDS,
  applyFilters,
  itemStatus,
  kindMeta,
  statusOptions,
} from '@/components/admin/calendar/calendarModel';

describe('attend items on the Calendar', () => {
  it('are their own kinds, labelled apart from talks', () => {
    expect(KINDS).toEqual(expect.arrayContaining(['attend', 'attend-deadline', 'speaking']));
    expect(kindMeta('attend').label).toBe('Attending');
    expect(kindMeta('speaking').label).toBe('Speaking');
    expect(kindMeta('attend').Icon).not.toBe(kindMeta('speaking').Icon);
  });

  it('read the event statuses in plain words', () => {
    expect(itemStatus({ status: 'interested' }).label).toBe('Interested');
    expect(itemStatus({ status: 'registered' }).label).toBe('Registered');
    expect(itemStatus({ status: 'attending' }).label).toBe('Going');
    expect(itemStatus({ status: 'declined' }).label).toBe('Declined');
  });

  it('can be shown or hidden apart from talks with the kind filter', () => {
    const items = [
      { id: 'attend:1', kind: 'attend', status: 'registered', start: '2031-05-12T00:00:00.000Z' },
      { id: 'speaking:1', kind: 'speaking', status: 'approved', start: '2031-05-12T00:00:00.000Z' },
    ];
    expect(applyFilters(items, { kinds: ['attend'] }).map((i) => i.id)).toEqual(['attend:1']);
    expect(applyFilters(items, { kinds: ['speaking'] }).map((i) => i.id)).toEqual(['speaking:1']);
  });

  it('can be filtered by their own statuses where events can be shown', () => {
    expect(statusOptions(KINDS)).toEqual(
      expect.arrayContaining(['interested', 'registered', 'attending', 'declined'])
    );
    expect(statusOptions(['newsletter', 'content'])).not.toContain('registered');
    const items = [
      { id: 'attend:1', kind: 'attend', status: 'registered', start: '2031-05-12T00:00:00.000Z' },
      { id: 'attend:2', kind: 'attend', status: 'interested', start: '2031-06-02T00:00:00.000Z' },
    ];
    expect(applyFilters(items, { status: 'registered' }).map((i) => i.id)).toEqual(['attend:1']);
  });
});
