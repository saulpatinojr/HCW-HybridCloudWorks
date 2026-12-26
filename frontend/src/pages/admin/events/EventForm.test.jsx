/**
 * The Events form and the trip item form name each hint as its box's
 * description (`aria-describedby`), so a screen reader reads the hint with
 * the box. The box keeps its own short name: the hint is not part of it.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import { expectEveryHintNamed } from '@/components/admin/shared/describedByChecks';
import EventForm from './EventForm';
import TripItems from './TripItems';
import { emptyForm } from './eventsModel';

const noop = () => {};
const draw = () =>
  render(
    <EventForm
      mode="new"
      form={emptyForm()}
      onChange={noop}
      onSubmit={noop}
      onCancel={noop}
      choices={{ talks: [], sessions: [] }}
    />
  );

describe('the Events form and its hints', () => {
  it('describes a text box by the hint under it', () => {
    draw();
    expect(screen.getByRole('textbox', { name: 'Map position' })).toHaveAccessibleDescription(
      'Latitude and longitude with a comma between, such as 12.5, -45.25. Copy it from any map.'
    );
  });

  it('describes the colour pull-down by its hint', () => {
    draw();
    expect(
      screen.getByRole('combobox', { name: 'Colour on the Calendar' })
    ).toHaveAccessibleDescription('The event and its reminders show in this colour.');
  });

  it('describes the currency box and each "actual" cost box by its own hint', () => {
    draw();
    expect(screen.getByRole('textbox', { name: 'Currency' })).toHaveAccessibleDescription(
      'Three letters, such as USD or EUR.'
    );
    const actual = screen.getAllByRole('textbox', { name: /: actual$/ });
    expect(actual.length).toBeGreaterThan(1);
    for (const box of actual) expect(box).toHaveAccessibleDescription('Once booked');
    // Each box names its own line, not one shared line.
    expect(new Set(actual.map((box) => box.getAttribute('aria-describedby'))).size).toBe(
      actual.length
    );
  });

  it('leaves no hint under a box that the box does not name', () => {
    const { container } = draw();
    // A field's hint is the small grey line inside its label.
    expectEveryHintNamed(container, {
      selector: 'label > span.block.text-muted-foreground',
      atLeast: 8,
    });
  });

  it('describes the Reminders group by the line under its title', () => {
    draw();
    expect(screen.getByRole('group', { name: 'Reminders' })).toHaveAccessibleDescription(
      /^One line and a date each: .* Each shows on the Calendar on its date\.$/
    );
    // A group with no such line names nothing.
    expect(screen.getByRole('group', { name: 'The event' })).not.toHaveAttribute(
      'aria-describedby'
    );
  });

  it('describes the price windows group by the line under its title', () => {
    draw();
    expect(
      screen.getByRole('group', { name: 'Registration price windows' })
    ).toHaveAccessibleDescription(
      'For example early, standard and late prices, each with the last day it is offered.'
    );
  });

  it('describes the "I am speaking" tick box by what ticking it does', () => {
    draw();
    expect(
      screen.getByRole('checkbox', { name: 'I am speaking at this event' })
    ).toHaveAccessibleDescription(/^Also makes its talk on Speaking, hidden from the public site/);
  });

  it('names no line on a box that has no hint', () => {
    draw();
    expect(screen.getByRole('textbox', { name: 'Event name' })).not.toHaveAttribute(
      'aria-describedby'
    );
  });
});

describe('the trip item form and its hints', () => {
  it('describes the Time and Link boxes by their hints', () => {
    const event = { id: 'event-1', startDate: '2027-03-01', tripItems: [] };
    render(<TripItems event={event} data={{ busy: false }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add a trip item' }));
    expect(screen.getByLabelText('Time')).toHaveAccessibleDescription(
      'Optional. Local time where the trip is.'
    );
    expect(screen.getByRole('textbox', { name: 'Link' })).toHaveAccessibleDescription(
      'Optional, such as your own booking page. Starts with https://'
    );
    expect(screen.getByRole('textbox', { name: 'What' })).not.toHaveAttribute('aria-describedby');
  });
});
