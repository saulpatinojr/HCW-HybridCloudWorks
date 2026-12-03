/**
 * TechnologiesField, the tick boxes a talk's form and a program's settings
 * both draw (#1985). What must hold: one box for each entry of the portal's
 * provider list, shown by its label; the boxes reflect the list given; a
 * tick or an untick hands back the whole new list in the list's own order;
 * and the group is named "Technologies", with a hint read as its
 * description.
 *
 * The talk form's own wording around the boxes is tested in
 * speaking-events/EventForm.test.jsx.
 */
import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { PROVIDER_OPTIONS } from '@/config/admin';
import TechnologiesField from './TechnologiesField';

const [FIRST, SECOND, THIRD] = PROVIDER_OPTIONS;
const group = () => screen.getByRole('group', { name: 'Technologies' });
const box = (option) => within(group()).getByRole('checkbox', { name: option.label });
const ticked = () =>
  within(group())
    .getAllByRole('checkbox')
    .filter((input) => input.checked)
    .map((input) => input.closest('label').textContent);

/** The field with a form's state behind it, as a form holds it. */
function Held({ start, onChange, ...rest }) {
  const [value, setValue] = useState(start);
  return (
    <TechnologiesField
      value={value}
      onChange={(next) => {
        onChange?.(next);
        setValue(next);
      }}
      {...rest}
    />
  );
}

describe('TechnologiesField', () => {
  it('offers one tick box for each entry of the provider list, shown by its label, in the list’s order', () => {
    render(<TechnologiesField value={[]} onChange={() => {}} />);
    expect(
      within(group())
        .getAllByRole('checkbox')
        .map((input) => input.closest('label').textContent)
    ).toEqual(PROVIDER_OPTIONS.map((option) => option.label));
    expect(ticked()).toEqual([]);
  });

  it('ticks the boxes of the names it is given, and no others', () => {
    render(<TechnologiesField value={[THIRD.value, FIRST.value]} onChange={() => {}} />);
    expect(ticked()).toEqual([FIRST.label, THIRD.label]);
  });

  it('reads a value that is not a list as none', () => {
    for (const value of [undefined, null, 'Azure', 7]) {
      const view = render(<TechnologiesField value={value} onChange={() => {}} />);
      expect(ticked(), String(value)).toEqual([]);
      view.unmount();
    }
  });

  it('hands back the whole new list on a tick, as the names are stored, in the list’s own order', () => {
    const onChange = vi.fn();
    render(<Held start={[THIRD.value]} onChange={onChange} />);
    fireEvent.click(box(FIRST));
    expect(onChange).toHaveBeenLastCalledWith([FIRST.value, THIRD.value]);
    expect(ticked()).toEqual([FIRST.label, THIRD.label]);
  });

  it('hands back the list without a name on an untick, and an empty list after the last one', () => {
    const onChange = vi.fn();
    render(<Held start={[FIRST.value, SECOND.value]} onChange={onChange} />);
    fireEvent.click(box(SECOND));
    expect(onChange).toHaveBeenLastCalledWith([FIRST.value]);
    fireEvent.click(box(FIRST));
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(ticked()).toEqual([]);
  });

  it('is a group named by its label alone, with no description when there is no hint', () => {
    render(<TechnologiesField value={[]} onChange={() => {}} />);
    expect(group()).not.toHaveAttribute('aria-describedby');
  });

  it('shows a hint under the boxes and gives it to the group as its description', () => {
    render(<TechnologiesField value={[]} onChange={() => {}} hint="A line about the boxes." />);
    const hint = screen.getByText('A line about the boxes.');
    expect(group()).toHaveAccessibleDescription('A line about the boxes.');
    // Under the boxes: the hint comes after the last box in the page.
    const lastBox = within(group()).getAllByRole('checkbox').at(-1);
    expect(lastBox.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('draws what a form puts beside the label, and takes the form’s own classes', () => {
    render(
      <TechnologiesField
        value={[]}
        onChange={() => {}}
        about={<button type="button">About technologies</button>}
        className="space-y-2 md:col-span-2"
        labelClassName="text-xs font-medium"
      />
    );
    // The group's name is still its label, not the button beside it.
    expect(group()).toHaveClass('space-y-2', 'md:col-span-2');
    expect(within(group()).getByRole('button', { name: 'About technologies' })).toBeInTheDocument();
    expect(within(group()).getByText('Technologies')).toHaveClass('text-xs', 'font-medium');
  });
});
