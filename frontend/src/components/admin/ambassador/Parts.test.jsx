/**
 * The shared form fields name the lines under them as their description
 * (`aria-describedby`), so a screen reader reads a hint with its box whether
 * or not the box can be typed in.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import {
  LinkList,
  NEEDED_WORDS,
  ProgramsFieldset,
  SelectField,
  TextAreaField,
  TextField,
} from './Parts';

const noop = () => {};

describe('a field and the lines under it', () => {
  it('describes a box that can be typed in by its hint', () => {
    render(
      <TextField id="example" label="Example" value="x" onChange={noop} hint="Where it is from." />
    );
    expect(screen.getByLabelText('Example')).toHaveAccessibleDescription('Where it is from.');
  });

  it('still describes a read-only box by its hint', () => {
    render(
      <TextField id="example" label="Example" value="x" onChange={noop} hint="Kept." readOnly />
    );
    expect(screen.getByLabelText('Example')).toHaveAccessibleDescription('Kept.');
  });

  it('names the "Still needed" line and the hint together on an empty marked box', () => {
    render(
      <TextField id="example" label="Example" value="" onChange={noop} hint="A hint." needed />
    );
    const box = screen.getByLabelText('Example');
    expect(box).toHaveAttribute('aria-describedby', 'example-needed example-hint');
    expect(box).toHaveAccessibleDescription(`${NEEDED_WORDS} A hint.`);
  });

  it('describes a box by its error alone, which takes the place of the hint', () => {
    render(
      <TextField
        id="example"
        label="Example"
        value=""
        onChange={noop}
        hint="A hint."
        needed
        error="Not a date."
      />
    );
    const box = screen.getByLabelText('Example');
    expect(box).toHaveAttribute('aria-describedby', 'example-error');
    expect(screen.queryByText('A hint.')).toBeNull();
  });

  it('names no line when none is drawn', () => {
    render(<TextField id="example" label="Example" value="x" onChange={noop} />);
    expect(screen.getByLabelText('Example')).not.toHaveAttribute('aria-describedby');
  });

  it('keeps a button given as the action out of the description', () => {
    render(
      <TextField
        id="example"
        label="Example"
        value="x"
        onChange={noop}
        hint="A hint."
        action={<button type="button">Do it</button>}
      />
    );
    expect(screen.getByLabelText('Example')).toHaveAccessibleDescription('A hint.');
    expect(screen.getByRole('button', { name: 'Do it' }).closest('#example-hint')).toBeNull();
  });

  it('describes a larger text box by its hint, and by its count when it has a limit', () => {
    render(
      <>
        <TextAreaField id="plain" label="Plain" value="abc" onChange={noop} hint="A hint." />
        <TextAreaField id="counted" label="Counted" value="abc" onChange={noop} maxLength={10} />
      </>
    );
    expect(screen.getByLabelText('Plain')).toHaveAccessibleDescription('A hint.');
    expect(screen.getByLabelText('Counted')).toHaveAccessibleDescription('3 / 10 characters');
  });

  it('describes a pull-down by its hint', () => {
    render(
      <SelectField
        id="choice"
        label="Choice"
        value="a"
        onChange={noop}
        options={[{ value: 'a', label: 'A' }]}
        hint="A hint."
      />
    );
    expect(screen.getByLabelText('Choice')).toHaveAccessibleDescription('A hint.');
  });

  it('describes the group of program tick boxes by the line under its name', () => {
    render(
      <ProgramsFieldset
        programs={[{ id: 'program-example', name: 'Example Program' }]}
        value={[]}
        onChange={noop}
      />
    );
    expect(screen.getByRole('group', { name: 'Counts for' })).toHaveAccessibleDescription(
      'Leave clear to count for every program.'
    );
  });

  it('describes a list of links by the line under its name, and names none when there is no line', () => {
    const { rerender } = render(
      <LinkList
        idPrefix="links"
        title="Links"
        hint="Where it can be read."
        rows={[]}
        onChange={noop}
      />
    );
    expect(screen.getByRole('group', { name: 'Links' })).toHaveAccessibleDescription(
      'Where it can be read.'
    );
    rerender(<LinkList idPrefix="links" title="Links" rows={[]} onChange={noop} />);
    expect(screen.getByRole('group', { name: 'Links' })).not.toHaveAttribute('aria-describedby');
  });
});
