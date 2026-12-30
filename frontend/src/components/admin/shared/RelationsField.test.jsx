/**
 * RelationsField, the one form field for what a piece covers. What must
 * hold:
 *
 *   - each entry shows its source and the record's name, as a link when the
 *     record has a page;
 *   - an entry whose record is gone, and one the server did not name, say so
 *     in words;
 *   - an entry is removed with a button named after the record, reachable
 *     and pressable from the keyboard;
 *   - a pick adds the record from the source it was picked in;
 *   - a record already on the list, and the piece itself, cannot be picked;
 *   - a full list switches the Add button off and says why.
 */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

const loadRecords = vi.fn();
vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn() }));
vi.mock('@/lib/recordSources', async (importOriginal) => ({
  ...(await importOriginal()),
  loadRecords: (...args) => loadRecords(...args),
}));

const { RELATIONS_MAX, RELATION_SOURCE_IDS } = await import('@/lib/relations');
const {
  default: RelationsField,
  ADD_LABEL,
  EMPTY_TEXT,
  FULL_TEXT,
  NOT_LISTED,
  NOT_NAMED,
  RELATIONS_LABEL,
} = await import('./RelationsField');

const LAB = {
  source: 'labs',
  id: 'example-lab',
  title: 'Example lab',
  url: 'https://example.com/labs/example-lab',
  found: true,
};
const GONE = { source: 'certifications', id: 'example-cert', found: false };
const UNNAMED = { source: 'content', id: 'example-piece' };

const ROWS = [
  {
    id: 'piece-1',
    title: 'This very piece',
    date: '2026-03-01',
    url: 'https://example.com/1',
    technology: '',
  },
  {
    id: 'example-piece',
    title: 'Example piece',
    date: '2026-03-02',
    url: 'https://example.com/2',
    technology: '',
  },
  { id: 'piece-3', title: 'Another piece', date: '2026-03-03', url: null, technology: '' },
];

const answer = (rows = ROWS) => ({ rows, total: rows.length, technologies: [] });
const list = () => screen.getByRole('list', { name: RELATIONS_LABEL });
const addButton = () => screen.getByRole('button', { name: ADD_LABEL });

function draw(value, props = {}) {
  const onChange = vi.fn();
  render(<RelationsField value={value} onChange={onChange} {...props} />);
  return onChange;
}

beforeEach(() => {
  loadRecords.mockReset().mockResolvedValue(answer());
});

describe('the list', () => {
  it('shows each record’s source and name, as a link when the record has a page', () => {
    draw([LAB]);
    const row = within(list()).getByRole('listitem');
    expect(row).toHaveTextContent('Labs');
    const link = within(row).getByRole('link', { name: 'Example lab' });
    expect(link).toHaveAttribute('href', LAB.url);
  });

  it('says in words when a record is no longer listed, and shows no link for it', () => {
    draw([GONE]);
    const row = within(list()).getByRole('listitem');
    expect(row).toHaveTextContent('Certifications');
    expect(row).toHaveTextContent(NOT_LISTED);
    expect(row).toHaveTextContent('example-cert');
    expect(within(row).queryByRole('link')).toBeNull();
  });

  it('says when the server did not name a record, and shows its id', () => {
    draw([UNNAMED]);
    const row = within(list()).getByRole('listitem');
    expect(row).toHaveTextContent('Live pieces');
    expect(row).toHaveTextContent('example-piece');
    expect(row).toHaveTextContent(NOT_NAMED);
  });

  it('says so when nothing has been added, and draws no list', () => {
    draw(undefined);
    expect(screen.getByText(EMPTY_TEXT)).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('is one named group, so a screen reader hears what the buttons belong to', () => {
    draw([LAB]);
    expect(screen.getByRole('group', { name: RELATIONS_LABEL })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: RELATIONS_LABEL })).toBeInTheDocument();
  });
});

describe('removing', () => {
  it('takes one record off the list with a button named after it', () => {
    const onChange = draw([LAB, GONE]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Example lab' }));
    expect(onChange).toHaveBeenCalledWith([GONE]);
  });

  it('is a real button in the tab order, so the keyboard reaches and presses it', () => {
    draw([LAB]);
    const button = screen.getByRole('button', { name: 'Remove Example lab' });
    // A <button type="button"> that is not disabled and not taken out of the
    // tab order is reached with Tab and pressed with Enter or Space by the
    // browser itself; nothing here listens for a mouse only.
    expect(button.tagName).toBe('BUTTON');
    expect(button).toHaveAttribute('type', 'button');
    expect(button).not.toHaveAttribute('tabindex', '-1');
    expect(button).toBeEnabled();
    button.focus();
    expect(button).toHaveFocus();
    // The record's link and the Add button are in the tab order too.
    for (const control of [screen.getByRole('link', { name: 'Example lab' }), addButton()]) {
      control.focus();
      expect(control).toHaveFocus();
    }
  });

  it('names an unnamed record’s button by its id', () => {
    draw([UNNAMED]);
    expect(screen.getByRole('button', { name: 'Remove example-piece' })).toBeInTheDocument();
  });

  it('is switched off while the form is saving', () => {
    draw([LAB], { disabled: true });
    expect(screen.getByRole('button', { name: 'Remove Example lab' })).toBeDisabled();
    expect(addButton()).toBeDisabled();
  });
});

describe('adding', () => {
  const openPicker = async () => {
    fireEvent.click(addButton());
    return within(await screen.findByRole('dialog', { name: ADD_LABEL }));
  };

  it('offers every relation source, the live pieces first', async () => {
    draw([]);
    const dialog = await openPicker();
    const from = dialog.getByLabelText('From');
    expect([...from.options].map((option) => option.value)).toEqual(RELATION_SOURCE_IDS);
    expect(loadRecords.mock.calls[0][0]).toBe('content');
  });

  it('adds the picked record, with the source it was picked in', async () => {
    const onChange = draw([LAB]);
    const dialog = await openPicker();
    fireEvent.click(await dialog.findByRole('button', { name: /^Another piece/ }));
    expect(onChange).toHaveBeenCalledWith([
      LAB,
      { source: 'content', id: 'piece-3', title: 'Another piece', url: null, found: true },
    ]);
  });

  it('adds from the source chosen in the pull-down', async () => {
    const onChange = draw([]);
    const dialog = await openPicker();
    loadRecords.mockResolvedValue(
      answer([
        {
          id: 'lab-9',
          title: 'Example open lab',
          date: null,
          url: 'https://example.com/lab-9',
          technology: 'azure',
        },
      ])
    );
    fireEvent.change(dialog.getByLabelText('From'), { target: { value: 'labs' } });
    fireEvent.click(await dialog.findByRole('button', { name: /^Example open lab/ }));
    expect(onChange).toHaveBeenCalledWith([
      {
        source: 'labs',
        id: 'lab-9',
        title: 'Example open lab',
        url: 'https://example.com/lab-9',
        found: true,
      },
    ]);
  });

  it('will not add a record that is already on the list, or the piece itself', async () => {
    const onChange = draw([UNNAMED], { ownId: 'piece-1' });
    const dialog = await openPicker();
    const taken = await dialog.findByRole('button', { name: /^Example piece/ });
    expect(taken).toHaveTextContent('already added');
    fireEvent.click(taken);
    const self = dialog.getByRole('button', { name: /^This very piece/ });
    expect(self).toHaveTextContent('this piece');
    fireEvent.click(self);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('tells the same id in two sources apart', async () => {
    // A lab with the id a live piece has is another record, and can be added.
    const onChange = draw([{ source: 'labs', id: 'example-piece', found: true, title: 'A lab' }]);
    const dialog = await openPicker();
    fireEvent.click(await dialog.findByRole('button', { name: /^Example piece/ }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('is switched off when the list is full, and a line says why', () => {
    const full = Array.from({ length: RELATIONS_MAX }, (_, index) => ({
      source: 'labs',
      id: `example-lab-${index}`,
      title: `Example lab ${index}`,
      found: true,
    }));
    draw(full);
    expect(addButton()).toBeDisabled();
    expect(screen.getByText(FULL_TEXT)).toBeInTheDocument();
    expect(addButton()).toHaveAccessibleDescription(FULL_TEXT);
  });
});
