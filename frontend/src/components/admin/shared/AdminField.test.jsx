/**
 * AdminField: the control names every line drawn under it, and no line that
 * is not drawn, so a screen reader reads the hint or the error with the box.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { danglingDescriptions, unnamedLines } from '@/test-utils/hints';
import { joinIds } from '@/lib/ariaIds';
import AdminField, { fieldDescribedBy } from './AdminField';

describe('AdminField', () => {
  it('ties the hint to a box given as one element', () => {
    const { container } = render(
      <AdminField id="made-up" label="Title" hint="A claim or a number.">
        <input id="made-up" />
      </AdminField>
    );
    const box = screen.getByLabelText('Title');
    expect(box).toHaveAttribute('aria-describedby', 'made-up-hint');
    expect(box).toHaveAccessibleDescription('A claim or a number.');
    expect(box).not.toHaveAttribute('aria-invalid');
    expect(unnamedLines(container)).toEqual([]);
    expect(danglingDescriptions(container)).toEqual([]);
  });

  it('names nothing when no line is drawn', () => {
    render(
      <AdminField id="made-up" label="Title">
        <input id="made-up" />
      </AdminField>
    );
    expect(screen.getByLabelText('Title')).not.toHaveAttribute('aria-describedby');
  });

  it('lets an error take the place of the hint, and marks the box invalid', () => {
    const { container } = render(
      <AdminField id="made-up" label="Title" hint="A claim or a number." error="Give a title.">
        <input id="made-up" />
      </AdminField>
    );
    const box = screen.getByLabelText('Title');
    expect(screen.queryByText('A claim or a number.')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Give a title.');
    expect(box).toHaveAccessibleDescription('Give a title.');
    expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(danglingDescriptions(container)).toEqual([]);
  });

  it('keeps what the box already names, and adds its own line after it', () => {
    render(
      <>
        <AdminField id="made-up" label="Link" hint="Starts with https://">
          <input id="made-up" aria-describedby="pick-note" />
        </AdminField>
        <p id="pick-note">Filled from a live piece.</p>
      </>
    );
    const box = screen.getByLabelText('Link');
    expect(box).toHaveAttribute('aria-describedby', 'pick-note made-up-hint');
    expect(box).toHaveAccessibleDescription('Filled from a live piece. Starts with https://');
  });

  it('hands a function the id and the description, for a box inside a row', () => {
    const { container } = render(
      <AdminField id="made-up" label="Link" hint="Starts with https://">
        {({ id, describedBy, invalid }) => (
          <div>
            <input id={id} aria-describedby={describedBy} aria-invalid={invalid} />
            <button type="button">Pick</button>
          </div>
        )}
      </AdminField>
    );
    expect(screen.getByLabelText('Link')).toHaveAccessibleDescription('Starts with https://');
    expect(screen.getByRole('button', { name: 'Pick' })).not.toHaveAttribute('aria-describedby');
    expect(unnamedLines(container)).toEqual([]);
  });

  it('draws an action outside the hint, so its label is not read as the description', () => {
    render(
      <AdminField
        id="made-up"
        label="Deadline"
        hint="The day it closes."
        action={<button type="button">Use the suggested day</button>}
      >
        <input id="made-up" />
      </AdminField>
    );
    const hint = screen.getByText('The day it closes.');
    const button = screen.getByRole('button', { name: 'Use the suggested day' });
    expect(hint).not.toContainElement(button);
    expect(screen.getByLabelText('Deadline')).toHaveAccessibleDescription('The day it closes.');
  });

  it('makes up an id when none is given', () => {
    render(
      <AdminField label="Title" hint="A claim or a number.">
        {({ id, describedBy }) => <input id={id} aria-describedby={describedBy} />}
      </AdminField>
    );
    expect(screen.getByLabelText('Title')).toHaveAccessibleDescription('A claim or a number.');
  });

  it('wraps the label around a box that has its own aria-label, and ties the hint as its description', () => {
    const { container } = render(
      <AdminField wrap label="Time" hint="Local time where the trip is.">
        <input aria-label="Time" />
      </AdminField>
    );
    const box = screen.getByRole('textbox', { name: 'Time' });
    expect(box).toHaveAccessibleDescription('Local time where the trip is.');
    const hint = screen.getByText('Local time where the trip is.');
    // A paragraph may not sit inside a label, so the line is a span there.
    expect(hint.tagName).toBe('SPAN');
    expect(hint.closest('label')).toContainElement(box);
    expect(unnamedLines(container)).toEqual([]);
  });

  it('works out the description and joins lists of ids', () => {
    expect(fieldDescribedBy('x', { hint: 'h' })).toBe('x-hint');
    expect(fieldDescribedBy('x', { hint: 'h', error: 'e' })).toBe('x-error');
    expect(fieldDescribedBy('x', {})).toBeUndefined();
    expect(joinIds('a b', undefined, 'b c')).toBe('a b c');
    expect(joinIds('', undefined)).toBeUndefined();
  });
});

describe('the test helpers a form uses', () => {
  it('report a hint no control names, and a named id that is not on the page', () => {
    const { container } = render(
      <div>
        <p id="lost-hint">Never read.</p>
        <input aria-label="Box" aria-describedby="gone" />
      </div>
    );
    expect(unnamedLines(container)).toEqual(['Never read.']);
    expect(danglingDescriptions(container)).toEqual(['gone']);
  });
});
