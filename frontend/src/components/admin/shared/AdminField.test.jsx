/**
 * AdminField: the control names every line drawn under it, and no line that
 * is not drawn, so a screen reader reads the hint or the error with the box.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { expectDescriptionsResolve, expectEveryHintNamed } from './describedByChecks';
import { joinIds } from '@/lib/ariaIds';
import AdminField, { fieldDescribedBy } from './AdminField';

describe('AdminField', () => {
  it('draws what is beside the label outside it, so the box keeps its name', () => {
    render(
      <AdminField id="made-up" label="Title" beside={<button type="button">AI</button>}>
        <input id="made-up" />
      </AdminField>
    );
    expect(screen.getByRole('textbox')).toHaveAccessibleName('Title');
    expect(screen.getByRole('button', { name: 'AI' }).closest('label')).toBeNull();
  });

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
    expectEveryHintNamed(container);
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
    expectDescriptionsResolve(container);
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
    expectEveryHintNamed(container);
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
    expectEveryHintNamed(container);
  });

  it('draws a bare label with only the classes the form gives', () => {
    render(
      <AdminField id="made-up" label="Status" plainLabel labelClassName="text-xs">
        <select id="made-up" />
      </AdminField>
    );
    const label = screen.getByText('Status');
    expect(label.tagName).toBe('LABEL');
    expect(label).toHaveAttribute('class', 'text-xs');
    expect(screen.getByLabelText('Status')).not.toHaveAttribute('aria-describedby');
  });

  it('draws more than one child as given', () => {
    render(
      <AdminField id="made-up" label="Body">
        <button type="button">Add a block</button>
        <textarea id="made-up" />
      </AdminField>
    );
    expect(screen.getByRole('button', { name: 'Add a block' })).toBeInTheDocument();
    expect(screen.getByLabelText('Body')).not.toHaveAttribute('aria-describedby');
  });

  it('draws a fragment as given, and gives a box written with no id the made-up one', () => {
    render(
      <>
        <AdminField id="made-up" label="Track" hint="how-to or build-log">
          <>
            <input id="made-up" />
            <datalist id="options" />
          </>
        </AdminField>
        <AdminField label="Title" hint="A claim or a number.">
          <input />
        </AdminField>
      </>
    );
    expect(screen.getByLabelText('Track')).not.toHaveAttribute('aria-describedby');
    expect(screen.getByLabelText('Title')).toHaveAccessibleDescription('A claim or a number.');
  });

  it('works out the description and joins lists of ids', () => {
    expect(fieldDescribedBy('x', { hint: 'h' })).toBe('x-hint');
    expect(fieldDescribedBy('x', { hint: 'h', error: 'e' })).toBe('x-error');
    expect(fieldDescribedBy('x', {})).toBeUndefined();
    expect(joinIds('a b', undefined, 'b c')).toBe('a b c');
    expect(joinIds('', undefined)).toBeUndefined();
  });
});
