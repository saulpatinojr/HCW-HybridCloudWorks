/**
 * The Session Catalog form names each hint as its box's description
 * (`aria-describedby`), so a screen reader reads the hint with the box.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { expectEveryHintNamed } from '@/components/admin/shared/describedByChecks';
import EntryForm from './EntryForm';
import { emptyForm } from './catalogModel';

const noop = () => {};
const draw = (mode = 'new') =>
  render(
    <EntryForm mode={mode} form={emptyForm()} onChange={noop} onSubmit={noop} onCancel={noop} />
  );

describe('the Session Catalog form and its hints', () => {
  it('describes a text row by the hint under it', () => {
    draw();
    expect(screen.getByLabelText('Solution areas')).toHaveAccessibleDescription('One per line.');
  });

  it('describes the catalog id box by its hint, which changes with the mode', () => {
    const { unmount } = draw('new');
    expect(screen.getByLabelText('Catalog id')).toHaveAccessibleDescription(
      'Lower-case letters, digits and hyphens. Cannot be changed later.'
    );
    unmount();
    draw('edit');
    expect(screen.getByLabelText('Catalog id')).toHaveAccessibleDescription(
      'Set when the entry was made.'
    );
  });

  it('names no line on a row that has no hint', () => {
    draw();
    expect(screen.getByLabelText('Prerequisites')).not.toHaveAttribute('aria-describedby');
  });

  it('leaves no hint on the form that no box names', () => {
    const { container } = draw();
    // Every small grey line under a box, whether or not it was given an id.
    expectEveryHintNamed(container, { selector: 'p.text-muted-foreground', atLeast: 6 });
  });
});
