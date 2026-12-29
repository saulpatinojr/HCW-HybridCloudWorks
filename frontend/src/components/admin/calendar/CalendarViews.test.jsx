/**
 * The Month and Week views as a screen reader meets them (#2041). Until then
 * both were marked up as grids whose header and day cells sat straight in
 * the grid, with no row around them: a screen reader could not say which
 * week a day was in, and the contrast scan's checker (axe) reported every
 * cell, 43 times a theme on the Calendar Page. What must hold: each day is a
 * cell inside a row inside the table, the weekday names are column headers
 * in a row of their own, and axe finds nothing on either view.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { runAxe } from '@/test-utils/axe';
import { MonthGrid, WeekView } from './CalendarViews';
import { dayKeyOf } from './calendarModel';

const item = (over) => ({
  id: 'item-1',
  kind: 'content',
  title: 'Example piece',
  status: 'scheduled',
  start: '2026-11-18T15:00:00.000Z',
  allDay: false,
  ...over,
});

// November 2026 starts on a Sunday and needs five weeks; noon keeps the day
// the same in any time zone the tests run in.
const cursor = new Date(2026, 10, 18, 12);
const busyDay = new Date(2026, 10, 18, 12);
const days = new Map([[dayKeyOf(busyDay), [item({ start: busyDay.toISOString() })]]]);

const views = [
  [
    'month',
    () => (
      <MonthGrid
        cursor={cursor}
        days={days}
        conflicts={new Set()}
        today={cursor}
        onAdd={() => {}}
        onDrop={() => {}}
      />
    ),
  ],
  [
    'week',
    () => (
      <WeekView
        cursor={cursor}
        days={days}
        conflicts={new Set()}
        today={cursor}
        onAdd={() => {}}
        onDrop={() => {}}
      />
    ),
  ],
];

describe('on a phone', () => {
  it('shows a number and marks a day, and lists the day that is pressed', async () => {
    window.matchMedia = vi.fn(() => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }));
    const onSelect = vi.fn();
    const { container } = render(
      <MonthGrid
        cursor={cursor}
        days={days}
        conflicts={new Set()}
        today={cursor}
        onSelect={onSelect}
        onDrop={() => {}}
      />
    );
    // Today is picked to begin with.
    fireEvent.click(screen.getByRole('button', { name: /Content: Example piece/ }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Thursday, November 19, 0 items' }));
    expect(screen.getByText('Nothing on this day.')).toBeInTheDocument();
    expect(await runAxe(container)).toHaveNoViolations();
    delete window.matchMedia;
  });
});

describe('the calendar views have rows', () => {
  // Fails if: a day cell or a weekday name is put straight into the table
  // again, with no row around it.
  it.each(views)('puts every %s cell inside a row inside the table', (_name, view) => {
    render(view());
    const table = screen.getByRole('table');
    const cells = [
      ...within(table).queryAllByRole('cell'),
      ...within(table).queryAllByRole('columnheader'),
    ];
    expect(cells.length).toBeGreaterThan(0);
    for (const cell of cells) {
      expect(cell.parentElement).toHaveAttribute('role', 'row');
      expect(cell.parentElement.parentElement).toBe(table);
    }
  });

  it('draws the month as a row of weekday names, then one row of seven days a week', () => {
    render(views[0][1]());
    const rows = within(screen.getByRole('table', { name: 'Month' })).getAllByRole('row');
    expect(rows).toHaveLength(6); // the weekday names, then November's five weeks
    expect(
      within(rows[0])
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
    ).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
    for (const week of rows.slice(1)) expect(within(week).getAllByRole('cell')).toHaveLength(7);
    // The day with an item is found by its name, in the week it belongs to.
    const [, , , thirdWeek] = rows;
    expect(within(thirdWeek).getByRole('cell', { name: 'November 18: 1 item' })).toBeTruthy();
  });

  it('draws the week as one row of seven days', () => {
    render(views[1][1]());
    const rows = within(screen.getByRole('table', { name: 'Week' })).getAllByRole('row');
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getAllByRole('cell')).toHaveLength(7);
  });

  it('draws a thing over several days as one bar: a button on each day, its words where it starts', () => {
    const long = item({
      id: 'long',
      kind: 'attend',
      title: 'Three days',
      status: 'attending',
      allDay: true,
      start: '2026-11-17T00:00:00.000Z',
      end: '2026-11-19T00:00:00.000Z',
    });
    const over = new Map(['17', '18', '19'].map((day) => [`2026-11-${day}`, [long]]));
    render(
      <MonthGrid
        cursor={cursor}
        days={over}
        conflicts={new Set()}
        today={cursor}
        onDrop={() => {}}
      />
    );
    const bars = screen.getAllByRole('button', { name: /Attending: Three days/ });
    expect(bars.map((bar) => bar.textContent)).toEqual(['Three days', '', '']);
    expect(
      bars.map((bar) => [bar.parentElement.dataset.from, bar.parentElement.dataset.to])
    ).toEqual([
      [undefined, 'after'],
      ['before', 'after'],
      ['before', undefined],
    ]);
  });

  it('puts what has hours at its hours, and the rest on the line above', () => {
    const at = (hour) => new Date(2026, 10, 18, hour).toISOString();
    const talk = item({ id: 't', kind: 'speaking', title: 'A talk', start: at(10), end: at(12) });
    const other = item({ id: 'u', kind: 'exam', title: 'An exam', start: at(11), end: at(12) });
    const only = new Map([[dayKeyOf(busyDay), [item({ start: at(8) }), talk, other]]]);
    render(
      <WeekView
        cursor={cursor}
        days={only}
        conflicts={new Set()}
        today={cursor}
        onDrop={() => {}}
      />
    );
    const block = (name) => screen.getByRole('button', { name }).closest('.cal-block');
    expect(block(/Example piece/)).toBeNull();
    const style = (name) =>
      ['--at', '--long', '--lane', '--lanes'].map((key) => block(name).style.getPropertyValue(key));
    expect(style(/A talk/)).toEqual(['3', '2', '0', '2']);
    expect(style(/An exam/)).toEqual(['4', '1', '1', '2']);
  });

  // Fails if: axe finds anything on either view, the check the contrast
  // scan lists under "Other" (contrast itself cannot be judged here).
  it.each(views)('gives axe nothing to report on the %s view', async (_name, view) => {
    const { container } = render(view());
    expect(await runAxe(container)).toHaveNoViolations();
  });
});
