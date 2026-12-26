/**
 * A program's checklist on its card, in the Settings form and in a save. What
 * must hold: a program without the field draws nothing; each step says in
 * words whether it is done; and a save names `checklist` only when it was
 * changed, because a server from before the field refuses one that does.
 */
import React, { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import ProgramChecklist, { ChecklistEditor } from './ProgramChecklist';
import { programForm, programPayload } from './programFormModel';

const ITEMS = [
  { id: 'one', label: 'First step', done: true },
  { id: 'two', label: 'Second step', done: false },
];
const stored = (extra = {}) => ({ id: 'program-example', name: 'Example Program', ...extra });
const saved = (program, checklist) =>
  programPayload({ ...programForm(program), ...(checklist ? { checklist } : {}) }, program);

describe('the checklist on a card', () => {
  it('counts the steps and says in words which are done', () => {
    render(<ProgramChecklist program={stored({ checklist: ITEMS })} />);
    expect(screen.getByText('Checklist: 1 of 2 done')).toBeInTheDocument();
    const rows = within(screen.getByRole('list', { name: 'Checklist' })).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual(['Done: First step', 'To do: Second step']);
  });

  it('draws nothing for a program with none, or from a server without the field', () => {
    for (const checklist of [undefined, null, [], 'x']) {
      const { container, unmount } = render(<ProgramChecklist program={stored({ checklist })} />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });
});

describe('what a save sends about the checklist', () => {
  it('leaves it out when nothing changed', () => {
    for (const program of [stored(), stored({ checklist: [] }), stored({ checklist: ITEMS })]) {
      expect(saved(program).value).not.toHaveProperty('checklist');
    }
  });

  it('sends the whole list when a step was ticked, and an empty one when all were removed', () => {
    const program = stored({ checklist: ITEMS });
    const ticked = ITEMS.map((item) => ({ ...item, done: true }));
    expect(saved(program, ticked).value.checklist).toEqual(ticked);
    expect(saved(program, []).value.checklist).toEqual([]);
  });

  it('names the item that has no label', () => {
    const added = [...ITEMS, { id: '', label: '  ', done: false }];
    expect(saved(stored({ checklist: ITEMS }), added)).toEqual({
      error: 'Checklist item 3 needs a label.',
    });
  });
});

describe('the checklist editor', () => {
  it('ticks, renames, adds and removes', () => {
    let latest;
    function Form() {
      const [rows, setRows] = useState(ITEMS);
      latest = rows;
      return <ChecklistEditor rows={rows} onChange={setRows} />;
    }
    render(<Form />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Checklist item 2 done' }));
    fireEvent.change(screen.getByLabelText('Item 2'), { target: { value: 'Renamed step' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove checklist item 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
    expect(latest).toEqual([
      { id: 'two', label: 'Renamed step', done: true },
      { id: '', label: '', done: false },
    ]);
  });
});
