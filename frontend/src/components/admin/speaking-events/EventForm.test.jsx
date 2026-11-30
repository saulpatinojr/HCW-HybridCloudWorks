/**
 * The Technologies field of the talk form. What must hold: it offers the
 * portal's provider list as tick boxes, any number of them; ticking and
 * unticking hand back the new list in the list's own order; its label is
 * short and its explanation is one press away, not a line on the form.
 */
import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

import { TechnologiesField } from './EventForm';
import { TECHNOLOGY_OPTIONS } from './eventModel';

/** The field with the state a form would hold; `onChange` also reports each new list. */
function Field({ initial = [], onChange = () => {} }) {
  const [value, setValue] = useState(initial);
  return (
    <TechnologiesField
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

const group = () => within(screen.getByRole('group', { name: 'Technologies' }));
const ticked = () =>
  group()
    .getAllByRole('checkbox')
    .filter((box) => box.checked)
    .map((box) => box.closest('label').textContent);

describe('the Technologies field', () => {
  it('offers one tick box for each provider on the list, named as the portal names it', () => {
    render(<Field />);
    expect(
      group()
        .getAllByRole('checkbox')
        .map((box) => box.closest('label').textContent)
    ).toEqual(TECHNOLOGY_OPTIONS.map((option) => option.label));
    // Named by its label alone, so a screen reader does not read the card button into it.
    expect(screen.getByRole('group', { name: 'Technologies' })).toBeInTheDocument();
  });

  it('starts with none ticked for a talk that names none', () => {
    render(<Field />);
    expect(ticked()).toEqual([]);
  });

  it('shows the stored technologies ticked', () => {
    render(<Field initial={['Azure', 'Terraform']} />);
    expect(ticked()).toEqual(['Azure', 'Terraform']);
  });

  it('hands back the stored value of each one ticked, in the list’s order whatever order they were ticked in', () => {
    const onChange = vi.fn();
    render(<Field onChange={onChange} />);
    fireEvent.click(group().getByRole('checkbox', { name: 'Terraform' }));
    expect(onChange).toHaveBeenLastCalledWith(['Terraform']);
    fireEvent.click(group().getByRole('checkbox', { name: 'AWS' }));
    // 'Aws' is what is stored; 'AWS' is the label.
    expect(onChange).toHaveBeenLastCalledWith(['Aws', 'Terraform']);
    fireEvent.click(group().getByRole('checkbox', { name: 'Terraform' }));
    expect(onChange).toHaveBeenLastCalledWith(['Aws']);
    fireEvent.click(group().getByRole('checkbox', { name: 'AWS' }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('reads a value that is not a list as none ticked', () => {
    render(<TechnologiesField value={undefined} onChange={() => {}} />);
    expect(ticked()).toEqual([]);
  });

  it('keeps its label to three words and its explanation in the question-mark card', () => {
    render(<Field />);
    const field = screen.getByRole('group', { name: 'Technologies' });
    const label = document.getElementById(field.getAttribute('aria-labelledby')).textContent;
    expect(label.trim().split(/\s+/).length).toBeLessThanOrEqual(3);
    // Nothing explains the field on the form itself.
    expect(screen.queryByText(/not shown on the public site/)).toBeNull();
    const about = screen.getByRole('button', { name: 'About technologies' });
    expect(about).toHaveAttribute('aria-expanded', 'false');
    // A plain button, so pressing it never sends the form it sits in.
    expect(about).toHaveAttribute('type', 'button');
    fireEvent.click(about);
    expect(about).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/not shown on the public site/)).toBeInTheDocument();
  });
});
