/** The list on the Calendar's Waiting for a date tab: open a piece, or give it a date. */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import UnscheduledPanel from './UnscheduledPanel';
import { contentItemHref } from '@/lib/itemLinks';

const ITEM = { id: 'piece-1', Title: 'An example piece', contentStatus: 'approved' };

describe('a piece waiting for a date', () => {
  it('opens from its title, and is scheduled from its button', () => {
    const onSchedule = vi.fn();
    render(
      <MemoryRouter>
        <UnscheduledPanel items={[ITEM]} loading={false} error={null} onSchedule={onSchedule} />
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: 'An example piece' })).toHaveAttribute(
      'href',
      contentItemHref(ITEM)
    );
    fireEvent.click(screen.getByRole('button', { name: /Schedule/ }));
    expect(onSchedule).toHaveBeenCalledWith(ITEM);
  });
});
