/**
 * Events to attend on the admin Calendar (#2228): labelled "Attending", with
 * an icon of their own, never mistaken for a talk ("Speaking"), and their
 * statuses read in plain words. Every value is made up.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import CalendarItemChip, { colorEdge } from '@/components/admin/calendar/CalendarItemChip';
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
    expect(itemStatus({ status: 'interested' }).label).toBe('Considering');
    expect(itemStatus({ status: 'submitted' }).label).toBe('Talk submitted');
    expect(itemStatus({ status: 'accepted' }).label).toBe('Accepted');
    expect(itemStatus({ status: 'attended' }).label).toBe('Went');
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
      expect.arrayContaining([
        'interested',
        'submitted',
        'accepted',
        'registered',
        'attending',
        'attended',
        'declined',
      ])
    );
    expect(statusOptions(['newsletter', 'content'])).not.toContain('registered');
    const items = [
      { id: 'attend:1', kind: 'attend', status: 'registered', start: '2031-05-12T00:00:00.000Z' },
      { id: 'attend:2', kind: 'attend', status: 'interested', start: '2031-06-02T00:00:00.000Z' },
    ];
    expect(applyFilters(items, { status: 'registered' }).map((i) => i.id)).toEqual(['attend:1']);
  });
});

describe('an event colour on the Calendar', () => {
  const item = (color) => ({
    id: 'attend:1:date:0',
    kind: 'attend-deadline',
    title: 'Early-bird price ends: Example Cloud Summit',
    status: 'deadline',
    allDay: true,
    start: '2031-05-01T00:00:00.000Z',
    meta: { color },
  });

  it('labels a reminder line as an event reminder', () => {
    expect(kindMeta('attend-deadline').label).toBe('Event reminder');
  });

  it('draws the event colour as an edge, beside the event name, never alone', () => {
    render(React.createElement(CalendarItemChip, { item: item('teal') }));
    const chip = screen.getByRole('button', { name: /Example Cloud Summit/ });
    expect(chip.className).toContain('border-l-teal-500');
    expect(chip.dataset.color).toBe('teal');
  });

  it('draws nothing extra for no colour, or a colour it does not know', () => {
    expect(colorEdge(item(null))).toBe('');
    expect(colorEdge(item('constructor'))).toBe('');
    expect(colorEdge(item('chartreuse'))).toBe('');
    expect(colorEdge(item('purple'))).toContain('border-l-violet-500');
  });
});

describe('the status filter with events shown', () => {
  it('offers each status once, even one both lists hold', () => {
    const options = statusOptions(['speaking', 'attend']);
    expect(new Set(options).size).toBe(options.length);
    expect(options.filter((status) => status === 'accepted')).toHaveLength(1);
  });
});
