/**
 * The Unscheduled list on the Calendar: a piece's title is a link to the
 * piece, and the row is still what gets dragged onto a day.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import UnscheduledPanel from './UnscheduledPanel';
import { contentItemHref } from '@/lib/itemLinks';

const ITEM = { id: 'piece-1', Title: 'An example piece', contentStatus: 'approved' };

describe('an unscheduled piece', () => {
  it('opens from its title, and a drag that starts on the title still carries the row', () => {
    render(
      <MemoryRouter>
        <UnscheduledPanel items={[ITEM]} loading={false} error={null} onSchedule={vi.fn()} />
      </MemoryRouter>
    );
    const link = screen.getByRole('link', { name: 'An example piece' });
    expect(link).toHaveAttribute('href', contentItemHref(ITEM));
    // Not a drag source itself: the browser then drags the row, the nearest draggable ancestor.
    expect(link).toHaveAttribute('draggable', 'false');
    const setData = vi.fn();
    fireEvent.dragStart(link, { dataTransfer: { setData } });
    expect(setData).toHaveBeenCalledTimes(1);
    expect(JSON.parse(setData.mock.calls[0][1])).toMatchObject({
      source: 'unscheduled',
      contentId: 'piece-1',
    });
  });
});
