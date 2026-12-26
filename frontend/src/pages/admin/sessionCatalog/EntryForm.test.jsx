/**
 * The Session Catalog's form: each box names the hint drawn under it, so a
 * screen reader reads the hint with the box.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { danglingDescriptions, unnamedLines } from '@/test-utils/hints';
import { emptyForm } from './catalogModel';
import EntryForm from './EntryForm';

const form = (props) => (
  <EntryForm
    mode="new"
    form={emptyForm()}
    onChange={vi.fn()}
    onSubmit={vi.fn()}
    onCancel={vi.fn()}
    busy={false}
    {...props}
  />
);

describe('the Session Catalog form', () => {
  it('has each box named the hint under it', () => {
    const { container } = render(form());
    expect(screen.getByLabelText('Catalog id')).toHaveAccessibleDescription(
      'Lower-case letters, digits and hyphens. Cannot be changed later.'
    );
    expect(screen.getByLabelText('Solution areas')).toHaveAccessibleDescription('One per line.');
    // A box with no hint names nothing.
    expect(screen.getByLabelText('Title')).not.toHaveAttribute('aria-describedby');
    expect(unnamedLines(container)).toEqual([]);
    expect(danglingDescriptions(container)).toEqual([]);
  });

  it('reads the hint as it changes: the count of characters typed', () => {
    render(form({ form: { ...emptyForm(), shortDescription: 'Made up.' } }));
    expect(screen.getByText('8 characters')).toBeInTheDocument();
    expect(
      screen
        .getAllByRole('textbox')
        .filter(
          (box) => box.getAttribute('aria-describedby') === screen.getByText('8 characters').id
        )
    ).toHaveLength(1);
  });

  it('says the id cannot be changed on an entry that exists', () => {
    render(form({ mode: 'edit' }));
    expect(screen.getByLabelText('Catalog id')).toHaveAccessibleDescription(
      'Set when the entry was made.'
    );
  });
});
