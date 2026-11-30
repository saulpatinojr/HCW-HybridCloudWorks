/**
 * RecordPicker, the one component an admin Page uses to offer another Page's
 * records (#1951). What must hold: the search waits for a pause in typing
 * and is then sent to the server; the technology pull-down is built from the
 * server's answer and filters there too; one choice calls `onSelect` with the
 * row and many choices toggle ids; a row that is already used cannot be
 * chosen and says why in words; and the loading, empty and failed states
 * each have their own notice.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';

const loadRecords = vi.fn();
// The real module's list and limits, with only the request replaced.
vi.mock('@/lib/api', () => ({ getJSON: vi.fn() }));
vi.mock('@/lib/recordSources', async (importOriginal) => ({
  ...(await importOriginal()),
  loadRecords: (...args) => loadRecords(...args),
}));

const { default: RecordPicker, SEARCH_DELAY_MS } = await import('./RecordPicker');

const TALKS = [
  { id: 'event-102', title: 'Another Example Talk', date: '2026-09-01', url: null, technology: '' },
  {
    id: 'event-101',
    title: 'Example Talk',
    date: '2026-08-14',
    url: 'https://example.com/talk',
    technology: 'Example Cloud',
  },
  { id: 'event-100', title: 'Undated Example Talk', date: null, url: null, technology: '' },
];

const answer = (rows = TALKS, over = {}) => ({
  rows,
  total: rows.length,
  technologies: ['Another Vendor', 'Example Cloud'],
  ...over,
});

/** Let the timers run for `ms` and every promise they start settle. */
const settle = (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

/** Render a picker and wait for its first read. */
async function renderPicker(props = {}) {
  const view = render(<RecordPicker source="speaking" title="Talks to pick" {...props} />);
  await settle();
  return view;
}

const group = () => within(screen.getByRole('group', { name: 'Talks to pick' }));
const searchBox = () => screen.getByRole('searchbox', { name: 'Search titles' });

beforeEach(() => {
  vi.useFakeTimers();
  loadRecords.mockReset().mockResolvedValue(answer());
});

afterEach(() => {
  vi.useRealTimers();
});

describe('RecordPicker', () => {
  it('reads the source once on opening and lists each row with its date and technology', async () => {
    await renderPicker();
    expect(loadRecords).toHaveBeenCalledTimes(1);
    expect(loadRecords).toHaveBeenCalledWith('speaking', { q: '', technology: '', limit: 50 });
    const rows = group().getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      'Another Example Talk2026-09-01',
      'Example Talk2026-08-14 · Example Cloud',
      'Undated Example Talkundated',
    ]);
  });

  it('names its group, its search box and its technology pull-down for a screen reader', async () => {
    await renderPicker();
    expect(screen.getByRole('group', { name: 'Talks to pick' })).toBeInTheDocument();
    expect(searchBox()).toHaveAttribute('maxlength', '100');
    expect(screen.getByRole('combobox', { name: 'Technology' })).toBeInTheDocument();
    // The figures above the list are announced when they change.
    expect(screen.getByRole('status')).toHaveTextContent('3 available');
  });

  it('is named after its source when no title is given', async () => {
    render(<RecordPicker source="certifications" />);
    await settle();
    expect(screen.getByRole('group', { name: 'Certifications' })).toBeInTheDocument();
  });

  it('says it is reading until the first answer lands', async () => {
    let finish;
    loadRecords.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    render(<RecordPicker source="speaking" title="Talks to pick" />);
    expect(screen.getByText('Reading talks…')).toBeInTheDocument();
    await act(async () => finish(answer()));
    expect(screen.queryByText('Reading talks…')).not.toBeInTheDocument();
    expect(group().getAllByRole('listitem')).toHaveLength(3);
  });

  describe('search', () => {
    it('waits for a pause in typing, then asks the server once with the text', async () => {
      await renderPicker();
      loadRecords.mockClear();
      for (const text of ['e', 'ex', 'exa', ' Example ']) {
        fireEvent.change(searchBox(), { target: { value: text } });
        await settle(SEARCH_DELAY_MS - 50);
      }
      // Still typing: nothing has been asked yet.
      expect(loadRecords).not.toHaveBeenCalled();
      await settle(50);
      expect(loadRecords).toHaveBeenCalledTimes(1);
      expect(loadRecords).toHaveBeenCalledWith('speaking', {
        q: 'Example',
        technology: '',
        limit: 50,
      });
    });

    it('shows the rows the server answers for the search', async () => {
      await renderPicker();
      loadRecords.mockResolvedValue(answer([TALKS[1]]));
      fireEvent.change(searchBox(), { target: { value: 'example talk' } });
      await settle(SEARCH_DELAY_MS);
      expect(group().getAllByRole('listitem')).toHaveLength(1);
      expect(screen.getByRole('status')).toHaveTextContent('1 available');
    });
  });

  describe('the technology pull-down', () => {
    it('offers the technologies the server names and filters on the server at once', async () => {
      await renderPicker();
      const select = screen.getByRole('combobox', { name: 'Technology' });
      expect(
        within(select)
          .getAllByRole('option')
          .map((option) => option.textContent)
      ).toEqual(['All technologies', 'Another Vendor', 'Example Cloud']);
      loadRecords.mockClear();
      loadRecords.mockResolvedValue(answer([TALKS[1]]));
      fireEvent.change(select, { target: { value: 'Example Cloud' } });
      await settle();
      expect(loadRecords).toHaveBeenCalledTimes(1);
      expect(loadRecords).toHaveBeenCalledWith('speaking', {
        q: '',
        technology: 'Example Cloud',
        limit: 50,
      });
      expect(group().getAllByRole('listitem')).toHaveLength(1);
      expect(select).toHaveValue('Example Cloud');
    });

    it('is not shown when the source names no technology', async () => {
      loadRecords.mockResolvedValue(answer(TALKS, { technologies: [] }));
      await renderPicker();
      expect(screen.queryByRole('combobox', { name: 'Technology' })).not.toBeInTheDocument();
    });
  });

  describe('one choice', () => {
    it('makes each row a button, and pressing one hands back the whole row', async () => {
      const onSelect = vi.fn();
      await renderPicker({ onSelect });
      fireEvent.click(group().getByRole('button', { name: /^Example Talk/ }));
      expect(onSelect).toHaveBeenCalledTimes(1);
      expect(onSelect).toHaveBeenCalledWith(TALKS[1]);
      expect(group().queryByRole('checkbox')).not.toBeInTheDocument();
    });

    it('does not let a row that is already used be chosen, and says why in words', async () => {
      const onSelect = vi.fn();
      await renderPicker({
        onSelect,
        disabledIds: ['event-101'],
        disabledReason: 'already linked',
      });
      const used = group().getByRole('button', { name: /^Example Talk/ });
      expect(used).toBeDisabled();
      expect(used).toHaveTextContent('already linked');
      fireEvent.click(used);
      expect(onSelect).not.toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent('2 available · 1 already linked');
    });
  });

  describe('many choices', () => {
    it('makes each row a labelled checkbox that adds its id, and removes it on a second press', async () => {
      const onChange = vi.fn();
      const { rerender } = await renderPicker({ multiple: true, selected: [], onChange });
      const box = group().getByRole('checkbox', { name: /^Example Talk/ });
      expect(box).not.toBeChecked();
      fireEvent.click(box);
      expect(onChange).toHaveBeenLastCalledWith(['event-101']);

      rerender(
        <RecordPicker
          source="speaking"
          title="Talks to pick"
          multiple
          selected={['event-101']}
          onChange={onChange}
        />
      );
      await settle();
      expect(group().getByRole('checkbox', { name: /^Example Talk/ })).toBeChecked();
      fireEvent.click(group().getByRole('checkbox', { name: /^Example Talk/ }));
      expect(onChange).toHaveBeenLastCalledWith([]);
    });

    it('shows a row that is already used as ticked and switched off, with the reason', async () => {
      const onChange = vi.fn();
      await renderPicker({
        multiple: true,
        selected: [],
        onChange,
        disabledIds: ['event-102'],
        disabledReason: 'already imported',
      });
      const used = group().getByRole('checkbox', { name: /^Another Example Talk/ });
      expect(used).toBeDisabled();
      expect(used).toBeChecked();
      expect(group().getByText(/· 2026-09-01 · already imported/)).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('2 available · 1 already imported');
    });

    it('selects every available row on screen, keeping earlier choices and skipping used rows', async () => {
      const onChange = vi.fn();
      await renderPicker({
        multiple: true,
        // Chosen under an earlier search; its row is not on screen now.
        selected: ['event-900', 'event-101'],
        onChange,
        disabledIds: ['event-102'],
      });
      fireEvent.click(group().getByRole('button', { name: 'Select all available' }));
      expect(onChange).toHaveBeenCalledWith(['event-900', 'event-101', 'event-100']);
    });

    it('keeps a choice whose row a later search hides', async () => {
      const onChange = vi.fn();
      await renderPicker({ multiple: true, selected: ['event-102'], onChange });
      loadRecords.mockResolvedValue(answer([TALKS[1]]));
      fireEvent.change(searchBox(), { target: { value: 'example talk' } });
      await settle(SEARCH_DELAY_MS);
      fireEvent.click(group().getByRole('checkbox', { name: /^Example Talk/ }));
      expect(onChange).toHaveBeenLastCalledWith(['event-102', 'event-101']);
    });

    it('offers no "Select all" for one choice', async () => {
      await renderPicker({ onSelect: vi.fn() });
      expect(
        group().queryByRole('button', { name: 'Select all available' })
      ).not.toBeInTheDocument();
    });
  });

  it('says how many matching rows are not shown when the server cut the list', async () => {
    loadRecords.mockResolvedValue(answer(TALKS, { total: 43 }));
    await renderPicker({ limit: 3 });
    expect(loadRecords).toHaveBeenCalledWith('speaking', { q: '', technology: '', limit: 3 });
    expect(screen.getByRole('status')).toHaveTextContent('3 available · 40 more not shown');
  });

  describe('nothing to show', () => {
    it('says the source is empty when nothing was asked for', async () => {
      loadRecords.mockResolvedValue(answer([], { technologies: [] }));
      await renderPicker();
      expect(screen.getByText('No talks yet.')).toBeInTheDocument();
      expect(group().queryByRole('listitem')).not.toBeInTheDocument();
    });

    it('says nothing matches when a search found no row', async () => {
      await renderPicker();
      loadRecords.mockResolvedValue(answer([]));
      fireEvent.change(searchBox(), { target: { value: 'no such title' } });
      await settle(SEARCH_DELAY_MS);
      expect(screen.getByText('Nothing matches.')).toBeInTheDocument();
      // The filter stays on offer, so the search can be widened again.
      expect(screen.getByRole('combobox', { name: 'Technology' })).toBeInTheDocument();
    });
  });

  describe('a failed read', () => {
    it('shows the failure as an alert, with no rows left beside it, and reads again on Try again', async () => {
      loadRecords.mockRejectedValue(new Error('the service is busy'));
      await renderPicker();
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('Could not read the list: the service is busy');
      expect(group().queryByRole('listitem')).not.toBeInTheDocument();

      loadRecords.mockResolvedValue(answer());
      fireEvent.click(within(alert).getByRole('button', { name: /Try again/ }));
      await settle();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(group().getAllByRole('listitem')).toHaveLength(3);
    });

    it('keeps the chosen technology in the pull-down, so the filter in force stays visible', async () => {
      await renderPicker();
      loadRecords.mockRejectedValue(new Error('the service is busy'));
      fireEvent.change(screen.getByRole('combobox', { name: 'Technology' }), {
        target: { value: 'Example Cloud' },
      });
      await settle();
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: 'Technology' })).toHaveValue('Example Cloud');
    });
  });

  it('starts again from an empty search when it is given another source', async () => {
    const { rerender } = await renderPicker();
    fireEvent.change(searchBox(), { target: { value: 'example' } });
    await settle(SEARCH_DELAY_MS);
    loadRecords.mockClear();
    rerender(<RecordPicker source="certifications" title="Talks to pick" />);
    await settle();
    expect(searchBox()).toHaveValue('');
    expect(loadRecords).toHaveBeenCalledWith('certifications', {
      q: '',
      technology: '',
      limit: 50,
    });
  });
});
