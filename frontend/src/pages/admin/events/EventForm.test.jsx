/**
 * The Events form and its trip item form. Each box carries its own
 * `aria-label`, so the label wrapped around it does not read the hint out;
 * the box names the hint as its description instead.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { danglingDescriptions, unnamedLines } from '@/test-utils/hints';
import { emptyForm } from './eventsModel';
import EventForm from './EventForm';
import TripItems from './TripItems';

describe('the Events form', () => {
  it('has each box named the hint under it', () => {
    const { container } = render(
      <EventForm
        mode="new"
        form={emptyForm()}
        onChange={vi.fn()}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
        busy={false}
      />
    );
    expect(screen.getByRole('textbox', { name: 'Map position' })).toHaveAccessibleDescription(
      'Latitude and longitude with a comma between, such as 12.5, -45.25. Copy it from any map.'
    );
    expect(screen.getByRole('textbox', { name: 'Currency' })).toHaveAccessibleDescription(
      'Three letters, such as USD or EUR.'
    );
    // The colour pull-down sits beside its swatch, and is still tied.
    expect(
      screen.getByRole('combobox', { name: 'Colour on the Calendar' })
    ).toHaveAccessibleDescription('The event and its reminders show in this colour.');
    // The hint is the description, not part of the name; a box with none names nothing.
    expect(screen.getByRole('textbox', { name: 'Event name' })).not.toHaveAttribute(
      'aria-describedby'
    );
    expect(unnamedLines(container)).toEqual([]);
    expect(danglingDescriptions(container)).toEqual([]);
  });
});

describe('the trip item form', () => {
  it('has each box named the hint under it', () => {
    const { container } = render(
      <TripItems
        event={{ id: 'event-1', startDate: '2027-03-01', tripItems: [] }}
        data={{ busy: false }}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add a trip item' }));
    expect(screen.getByLabelText('Time')).toHaveAccessibleDescription(
      'Optional. Local time where the trip is.'
    );
    expect(screen.getByRole('textbox', { name: 'Link' })).toHaveAccessibleDescription(
      'Optional, such as your own booking page. Starts with https://'
    );
    expect(screen.getByRole('textbox', { name: 'What' })).not.toHaveAttribute('aria-describedby');
    expect(unnamedLines(container)).toEqual([]);
    expect(danglingDescriptions(container)).toEqual([]);
  });
});
