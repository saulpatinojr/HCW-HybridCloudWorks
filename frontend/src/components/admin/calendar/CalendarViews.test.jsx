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
import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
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
    expect(within(thirdWeek).getByRole('cell', { name: 'November 18: 1 item(s)' })).toBeTruthy();
  });

  it('draws the week as one row of seven days', () => {
    render(views[1][1]());
    const rows = within(screen.getByRole('table', { name: 'Week' })).getAllByRole('row');
    expect(rows).toHaveLength(1);
    expect(within(rows[0]).getAllByRole('cell')).toHaveLength(7);
  });

  // Fails if: axe finds anything on either view, the check the contrast
  // scan lists under "Other" (contrast itself cannot be judged here).
  it.each(views)('gives axe nothing to report on the %s view', async (_name, view) => {
    const { container } = render(view());
    expect(await runAxe(container)).toHaveNoViolations();
  });
});
