/**
 * RecordPicker, the one component an admin Page uses to offer another Page's
 * records (#1951). What must hold: the search waits for a pause in typing
 * and is then sent to the server; the technology pull-down is built from the
 * server's answer and filters there too; one choice calls `onSelect` with the
 * row and many choices toggle ids; a row that is already used cannot be
 * chosen and says why in words; one status line, always there, says how
 * many rows there are, that nothing matches or that the list is being read;
 * a failed read is an alert; and an answer that arrives late never replaces
 * a newer one.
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

const { default: RecordPicker, LIST_WORDS, SEARCH_DELAY_MS } = await import('./RecordPicker');

/** An error the way lib/api.js throws one for an answer with this status. */
const failure = (status, message) => Object.assign(new Error(message), { status });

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

  it('shows every technology of a row that names several, and none for an empty list', async () => {
    // A talk's row carries the whole list as well as its first name.
    loadRecords.mockResolvedValue(
      answer([
        {
          id: 'event-103',
          title: 'A Third Example Talk',
          date: '2026-09-20',
          url: null,
          technology: 'Example Cloud',
          technologies: ['Example Cloud', 'Another Vendor'],
        },
        {
          id: 'event-104',
          title: 'A Fourth Example Talk',
          date: '2026-09-21',
          url: null,
          technology: '',
          technologies: [],
        },
      ])
    );
    await renderPicker();
    expect(
      group()
        .getAllByRole('listitem')
        .map((row) => row.textContent)
    ).toEqual([
      'A Third Example Talk2026-09-20 · Example Cloud, Another Vendor',
      'A Fourth Example Talk2026-09-21',
    ]);
  });

  it('falls back to the row’s one technology when its list is not a list', async () => {
    const row = (id, extra) => ({
      id,
      title: `Example Talk ${id}`,
      date: '2026-09-20',
      url: null,
      technology: 'Example Cloud',
      ...extra,
    });
    loadRecords.mockResolvedValue(
      answer([
        row('a', { technologies: 'Another Vendor' }),
        row('b', { technologies: null }),
        row('c', { technologies: { 0: 'Another Vendor' } }),
        row('d', { technologies: 'Another Vendor', technology: '' }),
      ])
    );
    await renderPicker();
    expect(
      group()
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual([
      'Example Talk a2026-09-20 · Example Cloud',
      'Example Talk b2026-09-20 · Example Cloud',
      'Example Talk c2026-09-20 · Example Cloud',
      'Example Talk d2026-09-20',
    ]);
  });

  it('shows a name from the provider list by its label, and any other name as it is stored', async () => {
    // 'Aws' and 'Github' are how the provider list stores those two; the
    // admin shows them as 'AWS' and 'GitHub'. A vendor's name is free text.
    loadRecords.mockResolvedValue(
      answer(
        [
          {
            id: 'event-105',
            title: 'A Fifth Example Talk',
            date: '2026-09-22',
            url: null,
            technology: 'Aws',
            technologies: ['Aws', 'Github'],
          },
          {
            id: 'cert-1',
            title: 'Example Certification',
            date: '2026-09-21',
            url: null,
            technology: 'Aws',
          },
          {
            id: 'cert-2',
            title: 'Another Example Certification',
            date: '2026-09-20',
            url: null,
            technology: 'Another Vendor',
          },
        ],
        { technologies: ['Another Vendor', 'Aws', 'Github'] }
      )
    );
    await renderPicker();
    expect(
      group()
        .getAllByRole('listitem')
        .map((item) => item.textContent)
    ).toEqual([
      'A Fifth Example Talk2026-09-22 · AWS, GitHub',
      'Example Certification2026-09-21 · AWS',
      'Another Example Certification2026-09-20 · Another Vendor',
    ]);

    // The pull-down shows the labels too, and still sends the stored name.
    const select = screen.getByRole('combobox', { name: 'Technology' });
    const options = within(select).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'All technologies',
      'Another Vendor',
      'AWS',
      'GitHub',
    ]);
    expect(options.map((option) => option.value)).toEqual(['', 'Another Vendor', 'Aws', 'Github']);
    loadRecords.mockClear();
    fireEvent.change(select, { target: { value: 'Github' } });
    await settle();
    expect(loadRecords).toHaveBeenCalledWith('speaking', {
      q: '',
      technology: 'Github',
      limit: 50,
    });
    expect(select).toHaveValue('Github');
  });

  it('names its group, its search box and its technology pull-down for a screen reader', async () => {
    await renderPicker();
    expect(screen.getByRole('group', { name: 'Talks to pick' })).toBeInTheDocument();
    expect(searchBox()).toHaveAttribute('maxlength', '100');
    expect(screen.getByRole('combobox', { name: 'Technology' })).toBeInTheDocument();
    // The figures above the list are announced when they change.
    expect(screen.getByRole('status')).toHaveTextContent('3 available');
    // No paragraph space under the line, so it sits close to the list (#2064).
    expect(screen.getByRole('status')).toHaveClass('mb-0');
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

    it('does not let a row that is already used be chosen, and says why in words the keyboard can reach', async () => {
      const onSelect = vi.fn();
      await renderPicker({
        onSelect,
        disabledIds: ['event-101'],
        disabledReason: 'already linked',
      });
      const used = group().getByRole('button', { name: /^Example Talk/ });
      // Marked as unavailable, but not switched off: a switched-off button is
      // skipped by Tab, and its reason would never be read.
      expect(used).toHaveAttribute('aria-disabled', 'true');
      expect(used).not.toBeDisabled();
      used.focus();
      expect(used).toHaveFocus();
      expect(used).toHaveAccessibleName(/already linked/);
      fireEvent.click(used);
      expect(onSelect).not.toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent('2 available · 1 already linked');
      // A row that can be chosen carries no such mark.
      expect(group().getByRole('button', { name: /^Another Example Talk/ })).not.toHaveAttribute(
        'aria-disabled'
      );
    });

    it('does not let a row the form’s own rule refuses be chosen, and says that rule’s reason', async () => {
      const onSelect = vi.fn();
      // The rule of a link field: a row can be chosen only when it has a link.
      const blockedReason = (row) => (row.url ? '' : 'without a link');
      await renderPicker({ onSelect, blockedReason });
      const without = group().getByRole('button', { name: /^Another Example Talk/ });
      expect(without).toHaveAttribute('aria-disabled', 'true');
      expect(without).not.toBeDisabled();
      expect(without).toHaveAccessibleName(/without a link/);
      fireEvent.click(without);
      expect(onSelect).not.toHaveBeenCalled();
      // The one row with a link is untouched by the rule.
      const withLink = group().getByRole('button', { name: /^Example Talk/ });
      expect(withLink).not.toHaveAttribute('aria-disabled');
      expect(withLink).not.toHaveAccessibleName(/without a link/);
      fireEvent.click(withLink);
      expect(onSelect).toHaveBeenCalledWith(TALKS[1]);
      expect(screen.getByRole('status')).toHaveTextContent('1 available · 2 without a link');
    });

    it('counts each reason on its own when some rows are already used and others are refused by the rule', async () => {
      await renderPicker({
        onSelect: vi.fn(),
        disabledIds: ['event-101'],
        disabledReason: 'already linked',
        blockedReason: (row) => (row.date ? '' : 'has no date'),
      });
      expect(screen.getByRole('status')).toHaveTextContent(
        '1 available · 1 already linked · 1 has no date'
      );
      // An id that is already used keeps that reason, whatever the rule says.
      expect(group().getByRole('button', { name: /^Example Talk/ })).toHaveAccessibleName(
        /already linked$/
      );
    });

    it('still marks an already used row when the words for it are given as empty', async () => {
      const onSelect = vi.fn();
      await renderPicker({ onSelect, disabledIds: ['event-101'], disabledReason: '' });
      const used = group().getByRole('button', { name: /^Example Talk/ });
      expect(used).toHaveAttribute('aria-disabled', 'true');
      expect(used).toHaveAccessibleName(/already used/);
      fireEvent.click(used);
      expect(onSelect).not.toHaveBeenCalled();
    });

    it('marks the row chosen so far, in words and for a screen reader, when the form names one', async () => {
      await renderPicker({ onSelect: vi.fn(), selectedId: 'event-101' });
      const chosen = group().getByRole('button', { name: /^Example Talk/ });
      expect(chosen).toHaveAttribute('aria-pressed', 'true');
      expect(chosen).toHaveTextContent('chosen');
      const other = group().getByRole('button', { name: /^Another Example Talk/ });
      expect(other).toHaveAttribute('aria-pressed', 'false');
      expect(other).not.toHaveTextContent('chosen');
    });

    it('says nothing about a chosen row when the form keeps none', async () => {
      await renderPicker({ onSelect: vi.fn() });
      for (const button of group().getAllByRole('button')) {
        expect(button).not.toHaveAttribute('aria-pressed');
      }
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

    it('switches off a row the form’s own rule refuses, unticked, with the reason, and "Select all" skips it', async () => {
      const onChange = vi.fn();
      await renderPicker({
        multiple: true,
        selected: [],
        onChange,
        blockedReason: (row) => (row.url ? '' : 'without a link'),
      });
      const refused = group().getByRole('checkbox', { name: /^Another Example Talk/ });
      expect(refused).toBeDisabled();
      // Not ticked: it is refused, not already used.
      expect(refused).not.toBeChecked();
      expect(group().getByText(/· 2026-09-01 · without a link/)).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('1 available · 2 without a link');
      fireEvent.click(group().getByRole('button', { name: 'Select all available' }));
      expect(onChange).toHaveBeenCalledWith(['event-101']);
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

    it('leaves an id that is both chosen and already used out of every list it hands back', async () => {
      const onChange = vi.fn();
      // event-102 was chosen, and has since become already used.
      await renderPicker({
        multiple: true,
        selected: ['event-102', 'event-101'],
        onChange,
        disabledIds: ['event-102'],
        disabledReason: 'already imported',
      });
      const used = group().getByRole('checkbox', { name: /^Another Example Talk/ });
      expect(used).toBeDisabled();
      expect(used).toBeChecked();
      fireEvent.click(group().getByRole('checkbox', { name: /^Undated Example Talk/ }));
      expect(onChange).toHaveBeenLastCalledWith(['event-101', 'event-100']);
      fireEvent.click(group().getByRole('button', { name: 'Select all available' }));
      expect(onChange).toHaveBeenLastCalledWith(['event-101', 'event-100']);
    });

    describe('with a limit on how many may be chosen', () => {
      it('stops at the limit, says so in the status line, and still lets a choice be taken back', async () => {
        const onChange = vi.fn();
        await renderPicker({
          multiple: true,
          selected: ['event-102', 'event-101'],
          onChange,
          maxSelected: 2,
        });
        expect(screen.getByRole('status')).toHaveTextContent(
          '3 available · 2 chosen, the most at one time'
        );
        const third = group().getByRole('checkbox', { name: /^Undated Example Talk/ });
        expect(third).toBeDisabled();
        expect(third).not.toBeChecked();
        // A chosen row stays usable, so the limit can be stepped back from.
        const chosen = group().getByRole('checkbox', { name: /^Example Talk/ });
        expect(chosen).not.toBeDisabled();
        fireEvent.click(chosen);
        expect(onChange).toHaveBeenLastCalledWith(['event-102']);
      });

      it('fills only the room that is left when "Select all available" is pressed', async () => {
        const onChange = vi.fn();
        await renderPicker({ multiple: true, selected: ['event-900'], onChange, maxSelected: 2 });
        // One place is taken by a choice from an earlier search; one is left.
        fireEvent.click(group().getByRole('button', { name: 'Select all available' }));
        expect(onChange).toHaveBeenCalledWith(['event-900', 'event-102']);
      });

      it('does not count an id that is already used toward the limit', async () => {
        const onChange = vi.fn();
        await renderPicker({
          multiple: true,
          selected: ['event-102', 'event-101'],
          onChange,
          disabledIds: ['event-102'],
          maxSelected: 2,
        });
        const third = group().getByRole('checkbox', { name: /^Undated Example Talk/ });
        expect(third).not.toBeDisabled();
        expect(screen.getByRole('status')).not.toHaveTextContent('the most at one time');
      });

      it('has no limit when none is given', async () => {
        const onChange = vi.fn();
        await renderPicker({ multiple: true, selected: ['event-102', 'event-101'], onChange });
        expect(group().getByRole('checkbox', { name: /^Undated Example Talk/ })).not.toBeDisabled();
      });
    });

    it('offers no "Select all" for one choice', async () => {
      await renderPicker({ onSelect: vi.fn() });
      expect(
        group().queryByRole('button', { name: 'Select all available' })
      ).not.toBeInTheDocument();
    });
  });

  it('cuts a long title to two lines and keeps the whole of it in a tooltip', async () => {
    const long = 'Example '.repeat(40).trim();
    loadRecords.mockResolvedValue(answer([{ ...TALKS[0], title: long }]));
    await renderPicker();
    const title = group().getByText(long);
    expect(title).toHaveClass('line-clamp-2');
    expect(title).toHaveAttribute('title', long);
  });

  it('says how many matching rows are not shown when the server cut the list', async () => {
    loadRecords.mockResolvedValue(answer(TALKS, { total: 43 }));
    await renderPicker({ limit: 3 });
    expect(loadRecords).toHaveBeenCalledWith('speaking', { q: '', technology: '', limit: 3 });
    expect(screen.getByRole('status')).toHaveTextContent('3 available · 40 more not shown');
  });

  describe('the status line', () => {
    it('is always there, exactly once: while reading, with rows, with no match and after a failure', async () => {
      let finish;
      loadRecords.mockReturnValue(
        new Promise((resolve) => {
          finish = resolve;
        })
      );
      render(<RecordPicker source="speaking" title="Talks to pick" />);
      expect(screen.getAllByRole('status')).toHaveLength(1);
      expect(screen.getByRole('status')).toHaveTextContent('Reading talks…');

      await act(async () => finish(answer()));
      expect(screen.getAllByRole('status')).toHaveLength(1);
      expect(screen.getByRole('status')).toHaveTextContent('3 available');

      loadRecords.mockResolvedValue(answer([]));
      fireEvent.change(searchBox(), { target: { value: 'no such title' } });
      await settle(SEARCH_DELAY_MS);
      expect(screen.getAllByRole('status')).toHaveLength(1);
      expect(screen.getByRole('status')).toHaveTextContent('Nothing matches.');
      expect(screen.getAllByText('Nothing matches.')).toHaveLength(1);

      loadRecords.mockRejectedValue(new Error('the service is busy'));
      fireEvent.change(searchBox(), { target: { value: 'another' } });
      await settle(SEARCH_DELAY_MS);
      // The failure is the alert's to say; the status line is there, and empty.
      expect(screen.getAllByRole('status')).toHaveLength(1);
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });

    it('says the list is being read again after a search that found nothing', async () => {
      loadRecords.mockResolvedValue(answer([]));
      await renderPicker();
      fireEvent.change(searchBox(), { target: { value: 'x' } });
      await settle(SEARCH_DELAY_MS);
      expect(screen.getByRole('status')).toHaveTextContent('Nothing matches.');
      let finish;
      loadRecords.mockReturnValue(
        new Promise((resolve) => {
          finish = resolve;
        })
      );
      fireEvent.change(searchBox(), { target: { value: 'example' } });
      await settle(SEARCH_DELAY_MS);
      expect(screen.getByRole('status')).toHaveTextContent('Reading talks…');
      await act(async () => finish(answer()));
      expect(screen.getByRole('status')).toHaveTextContent('3 available');
    });

    it('keeps the rows and their count on screen while the next answer is on its way', async () => {
      await renderPicker();
      let finish;
      loadRecords.mockReturnValue(
        new Promise((resolve) => {
          finish = resolve;
        })
      );
      fireEvent.change(searchBox(), { target: { value: 'example' } });
      await settle(SEARCH_DELAY_MS);
      expect(group().getAllByRole('listitem')).toHaveLength(3);
      expect(screen.getByRole('status')).toHaveTextContent('3 available');
      await act(async () => finish(answer([TALKS[1]])));
      expect(group().getAllByRole('listitem')).toHaveLength(1);
      expect(screen.getByRole('status')).toHaveTextContent('1 available');
    });
  });

  describe('answers that arrive out of order, or too late', () => {
    /** A read whose answer the test lands by hand. */
    const deferred = () => {
      let resolve;
      let reject;
      const promise = new Promise((yes, no) => {
        resolve = yes;
        reject = no;
      });
      return { promise, resolve, reject };
    };

    it('never lets a slow, older answer replace a newer one', async () => {
      await renderPicker();
      const older = deferred();
      const newer = deferred();
      loadRecords.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);

      fireEvent.change(searchBox(), { target: { value: 'older' } });
      await settle(SEARCH_DELAY_MS);
      fireEvent.change(searchBox(), { target: { value: 'newer' } });
      await settle(SEARCH_DELAY_MS);
      expect(loadRecords).toHaveBeenLastCalledWith(
        'speaking',
        expect.objectContaining({ q: 'newer' })
      );

      // The newer search answers first ...
      await act(async () => newer.resolve(answer([TALKS[1]])));
      expect(group().getAllByRole('listitem')).toHaveLength(1);
      // ... and the older one, landing late, changes nothing.
      await act(async () => older.resolve(answer([TALKS[0], TALKS[2]])));
      expect(group().getAllByRole('listitem')).toHaveLength(1);
      expect(group().getByRole('button', { name: /^Example Talk/ })).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('1 available');
    });

    it('never lets a slow, older failure replace a newer answer', async () => {
      await renderPicker();
      const older = deferred();
      const newer = deferred();
      loadRecords.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
      fireEvent.change(searchBox(), { target: { value: 'older' } });
      await settle(SEARCH_DELAY_MS);
      fireEvent.change(searchBox(), { target: { value: 'newer' } });
      await settle(SEARCH_DELAY_MS);
      await act(async () => newer.resolve(answer([TALKS[1]])));
      await act(async () => older.reject(new Error('too late to matter')));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(group().getAllByRole('listitem')).toHaveLength(1);
    });

    it('drops an answer that lands after the picker has gone, without a complaint', async () => {
      const complaints = vi.spyOn(console, 'error').mockImplementation(() => {});
      const slow = deferred();
      loadRecords.mockReturnValue(slow.promise);
      const { unmount } = render(<RecordPicker source="speaking" title="Talks to pick" />);
      unmount();
      await act(async () => slow.resolve(answer()));
      const failing = deferred();
      loadRecords.mockReturnValue(failing.promise);
      const second = render(<RecordPicker source="speaking" title="Talks to pick" />);
      second.unmount();
      await act(async () => failing.reject(new Error('after the picker went')));
      await settle(SEARCH_DELAY_MS);
      expect(complaints).not.toHaveBeenCalled();
      complaints.mockRestore();
    });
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
      loadRecords.mockRejectedValue(failure(503, 'the service is busy'));
      await renderPicker();
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(LIST_WORDS.failed);
      expect(group().queryByRole('listitem')).not.toBeInTheDocument();

      loadRecords.mockResolvedValue(answer());
      fireEvent.click(within(alert).getByRole('button', { name: /Try again/ }));
      await settle();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(group().getAllByRole('listitem')).toHaveLength(3);
    });

    // Fixed words chosen from the status code, never the error's own text
    // (#2035): that can be the server's sentence or a timeout message that
    // names the request's address.
    it.each([
      ['not found (404)', failure(404, 'cms/records/speaking failed with HTTP 404.'), 'notFound'],
      ['not allowed (403)', failure(403, 'Forbidden for this role'), 'notAllowed'],
      ['not signed in (401)', failure(401, 'Sign in again'), 'notAllowed'],
      [
        'no answer at all (a timeout)',
        new Error('The request to https://example.com/api/cms/records/speaking timed out.'),
        'unreachable',
      ],
      ['any other status (500)', failure(500, 'Internal detail from the server'), 'failed'],
    ])('says "%s" in fixed words and never the error’s own text', async (_, err, key) => {
      loadRecords.mockRejectedValue(err);
      await renderPicker();
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(LIST_WORDS[key]);
      expect(alert).not.toHaveTextContent(err.message);
    });

    it('holds the old failure back while a new search is being read', async () => {
      loadRecords.mockRejectedValue(new Error('the service is busy'));
      await renderPicker();
      expect(screen.getByRole('alert')).toBeInTheDocument();

      let finish;
      loadRecords.mockReturnValue(
        new Promise((resolve) => {
          finish = resolve;
        })
      );
      fireEvent.change(searchBox(), { target: { value: 'example' } });
      await settle(SEARCH_DELAY_MS);
      // The new read is under way: the old error is gone and the line says so.
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Reading talks…');

      await act(async () => finish(answer()));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(group().getAllByRole('listitem')).toHaveLength(3);
    });

    it('shows the new failure when the search after a failure fails too', async () => {
      loadRecords.mockRejectedValue(new Error('the service is busy'));
      await renderPicker();
      loadRecords.mockRejectedValue(failure(404, 'still busy'));
      fireEvent.change(searchBox(), { target: { value: 'example' } });
      await settle(SEARCH_DELAY_MS);
      expect(screen.getByRole('alert')).toHaveTextContent(LIST_WORDS.notFound);
    });

    it('keeps the Technology pull-down, and the focus on it, through a failed read with "All technologies" chosen', async () => {
      await renderPicker();
      const select = screen.getByRole('combobox', { name: 'Technology' });
      select.focus();
      loadRecords.mockRejectedValue(new Error('the service is busy'));
      fireEvent.change(searchBox(), { target: { value: 'example' } });
      await settle(SEARCH_DELAY_MS);
      expect(screen.getByRole('alert')).toBeInTheDocument();
      // The same control is still there, with the choices it last had.
      expect(screen.getByRole('combobox', { name: 'Technology' })).toBe(select);
      expect(select).toHaveFocus();
      expect(select).toHaveValue('');
      expect(
        within(select)
          .getAllByRole('option')
          .map((option) => option.textContent)
      ).toEqual(['All technologies', 'Another Vendor', 'Example Cloud']);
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

  describe('a rule of the form’s own that misbehaves', () => {
    it('shows an answer that is not text as text, and reads an empty or false answer as "can be chosen"', async () => {
      const onSelect = vi.fn();
      // Three odd answers: true, a number, and a zero, which says nothing.
      const answers = { 'event-102': true, 'event-101': 404, 'event-100': 0 };
      await renderPicker({ onSelect, blockedReason: (row) => answers[row.id] });
      expect(group().getByRole('button', { name: /^Another Example Talk/ })).toHaveAccessibleName(
        /· true$/
      );
      expect(group().getByRole('button', { name: /^Example Talk/ })).toHaveAccessibleName(/· 404$/);
      // 0 is nothing to say: the row can be chosen.
      const free = group().getByRole('button', { name: /^Undated Example Talk/ });
      expect(free).not.toHaveAttribute('aria-disabled');
      fireEvent.click(free);
      expect(onSelect).toHaveBeenCalledWith(TALKS[2]);
      expect(screen.getByRole('status')).toHaveTextContent('1 available · 1 true · 1 404');
    });

    it('stays on screen when the rule throws, and does not let that row be chosen', async () => {
      const onSelect = vi.fn();
      const complaints = vi.spyOn(console, 'error').mockImplementation(() => {});
      await renderPicker({
        onSelect,
        blockedReason: (row) => {
          if (row.id === 'event-101') throw new Error('the rule broke');
          return '';
        },
      });
      // The picker is still there, with every row.
      expect(group().getAllByRole('listitem')).toHaveLength(3);
      const unjudged = group().getByRole('button', { name: /^Example Talk/ });
      // The safe side: a row the rule could not judge is not let through.
      expect(unjudged).toHaveAttribute('aria-disabled', 'true');
      expect(unjudged).toHaveAccessibleName(/could not be checked$/);
      fireEvent.click(unjudged);
      expect(onSelect).not.toHaveBeenCalled();
      // The other rows are unharmed.
      fireEvent.click(group().getByRole('button', { name: /^Another Example Talk/ }));
      expect(onSelect).toHaveBeenCalledWith(TALKS[0]);
      expect(screen.getByRole('status')).toHaveTextContent('2 available · 1 could not be checked');
      expect(complaints).not.toHaveBeenCalled();
      complaints.mockRestore();
    });

    it('asks the rule once for each row each time it is drawn', async () => {
      const blockedReason = vi.fn(() => '');
      await renderPicker({ multiple: true, selected: [], onChange: vi.fn(), blockedReason });
      const calls = blockedReason.mock.calls.map(([row]) => row.id);
      // The same number for every row: no row is asked about more often than another.
      const perRow = TALKS.map((talk) => calls.filter((id) => id === talk.id).length);
      expect(new Set(perRow).size).toBe(1);
      blockedReason.mockClear();
      fireEvent.click(group().getByRole('button', { name: 'Select all available' }));
      // Pressing a button asks nothing more.
      expect(blockedReason).not.toHaveBeenCalled();
    });
  });

  describe('many choices, with an id already chosen that the form’s own rule now refuses', () => {
    const refuseNoLink = (row) => (row.url ? '' : 'without a link');

    it('shows it unticked and switched off, and leaves it out of every list it hands back', async () => {
      const onChange = vi.fn();
      // event-102 was chosen earlier; it has no link, so the rule refuses it.
      await renderPicker({
        multiple: true,
        selected: ['event-102', 'event-101'],
        onChange,
        blockedReason: refuseNoLink,
      });
      const refused = group().getByRole('checkbox', { name: /^Another Example Talk/ });
      expect(refused).toBeDisabled();
      expect(refused).not.toBeChecked();
      expect(group().getByRole('checkbox', { name: /^Example Talk/ })).toBeChecked();
      fireEvent.click(group().getByRole('button', { name: 'Select all available' }));
      expect(onChange).toHaveBeenLastCalledWith(['event-101']);
      fireEvent.click(group().getByRole('checkbox', { name: /^Example Talk/ }));
      expect(onChange).toHaveBeenLastCalledWith([]);
    });

    it('does not count it toward the most that may be chosen', async () => {
      loadRecords.mockResolvedValue(
        answer([
          ...TALKS,
          {
            id: 'event-103',
            title: 'A Third Example Talk',
            date: '2026-09-20',
            url: 'https://example.com/third',
            technology: '',
          },
        ])
      );
      const onChange = vi.fn();
      await renderPicker({
        multiple: true,
        selected: ['event-102', 'event-101'],
        onChange,
        maxSelected: 2,
        blockedReason: refuseNoLink,
      });
      // One place is taken, not two: the refused id does not count.
      expect(screen.getByRole('status')).not.toHaveTextContent('the most at one time');
      const third = group().getByRole('checkbox', { name: /^A Third Example Talk/ });
      expect(third).not.toBeDisabled();
      fireEvent.click(third);
      expect(onChange).toHaveBeenLastCalledWith(['event-101', 'event-103']);
    });

    it('keeps a chosen id whose row is not on screen, because the rule reads a row', async () => {
      const onChange = vi.fn();
      await renderPicker({
        multiple: true,
        selected: ['event-900', 'event-101'],
        onChange,
        blockedReason: refuseNoLink,
      });
      fireEvent.click(group().getByRole('checkbox', { name: /^Example Talk/ }));
      expect(onChange).toHaveBeenLastCalledWith(['event-900']);
    });
  });

  it('puts each filter’s label above its control, the pull-down as well as the search box', async () => {
    await renderPicker();
    const select = screen.getByRole('combobox', { name: 'Technology' });
    // A block starts its own line, so the label before it is above it at every width.
    expect(select).toHaveClass('block');
    expect(searchBox()).toHaveClass('flex', 'w-full');
    expect(select.previousElementSibling).toHaveTextContent('Technology');
    expect(searchBox().previousElementSibling).toHaveTextContent('Search titles');
  });

  describe('a preferred technology', () => {
    const select = () => screen.getByRole('combobox', { name: 'Technology' });

    it('starts the filter on it when the source names exactly that technology (a name the provider list does not have), and reads again filtered', async () => {
      loadRecords.mockImplementation((_source, { technology }) =>
        Promise.resolve(technology ? answer([TALKS[1]]) : answer())
      );
      await renderPicker({ preferredTechnology: 'Example Cloud' });
      // First unfiltered, to learn what the source names; then filtered.
      expect(loadRecords.mock.calls.map(([, options]) => options.technology)).toEqual([
        '',
        'Example Cloud',
      ]);
      expect(select()).toHaveValue('Example Cloud');
      expect(group().getAllByRole('listitem')).toHaveLength(1);
      expect(screen.getByRole('status')).toHaveTextContent('1 available');
    });

    it('is not applied when the source does not name it: the list stays whole and unfiltered', async () => {
      await renderPicker({ preferredTechnology: 'A Vendor Nobody Names' });
      expect(loadRecords).toHaveBeenCalledTimes(1);
      expect(loadRecords).toHaveBeenCalledWith('speaking', { q: '', technology: '', limit: 50 });
      expect(select()).toHaveValue('');
      expect(group().getAllByRole('listitem')).toHaveLength(3);
      // It is not added to the choices either.
      expect(
        within(select())
          .getAllByRole('option')
          .map((option) => option.value)
      ).toEqual(['', 'Another Vendor', 'Example Cloud']);
    });

    it('matches a name the provider list does not have letter for letter: in other capitals it is another name', async () => {
      await renderPicker({ preferredTechnology: 'example cloud' });
      expect(loadRecords).toHaveBeenCalledTimes(1);
      expect(select()).toHaveValue('');
    });

    it('is looked at once: after the owner chooses "All technologies" it does not come back', async () => {
      await renderPicker({ preferredTechnology: 'Example Cloud' });
      expect(select()).toHaveValue('Example Cloud');
      fireEvent.change(select(), { target: { value: '' } });
      await settle();
      expect(select()).toHaveValue('');
      fireEvent.change(searchBox(), { target: { value: 'example' } });
      await settle(SEARCH_DELAY_MS);
      expect(select()).toHaveValue('');
      expect(loadRecords).toHaveBeenLastCalledWith('speaking', {
        q: 'example',
        technology: '',
        limit: 50,
      });
    });

    it('is looked at again for another source', async () => {
      const { rerender } = await renderPicker({ preferredTechnology: 'Example Cloud' });
      expect(select()).toHaveValue('Example Cloud');
      loadRecords.mockResolvedValue(answer(TALKS, { technologies: ['Another Vendor'] }));
      rerender(
        <RecordPicker
          source="certifications"
          title="Talks to pick"
          preferredTechnology="Example Cloud"
        />
      );
      await settle();
      // Certifications do not name it here, so nothing is chosen.
      expect(select()).toHaveValue('');
    });

    it('waits for a read that works: after a failed first read it is applied on Try again', async () => {
      loadRecords.mockRejectedValueOnce(new Error('the service is busy'));
      await renderPicker({ preferredTechnology: 'Example Cloud' });
      expect(screen.getByRole('alert')).toBeInTheDocument();
      fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: /Try again/ }));
      await settle();
      expect(select()).toHaveValue('Example Cloud');
    });

    it('asks nothing more when no preference is given', async () => {
      await renderPicker();
      expect(loadRecords).toHaveBeenCalledTimes(1);
      expect(select()).toHaveValue('');
    });

    // #2035: between the whole list and the filtered one, the whole list is
    // on screen. "Select all available" pressed then must tick nothing the
    // filter is about to hide.
    it('holds "Select all available" back between the whole list and the filtered answer, then acts on the filtered list only', async () => {
      const onChange = vi.fn();
      let finish;
      loadRecords.mockImplementation((_source, { technology }) =>
        technology
          ? new Promise((resolve) => {
              finish = () => resolve(answer([TALKS[1]]));
            })
          : Promise.resolve(answer())
      );
      await renderPicker({
        preferredTechnology: 'Example Cloud',
        multiple: true,
        selected: [],
        onChange,
      });
      // The whole list is still drawn while the filtered one is on its way.
      expect(select()).toHaveValue('Example Cloud');
      expect(group().getAllByRole('listitem')).toHaveLength(3);
      const button = group().getByRole('button', { name: 'Select all available' });
      expect(button).toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(button);
      expect(onChange).not.toHaveBeenCalled();

      await act(async () => finish());
      expect(group().getAllByRole('listitem')).toHaveLength(1);
      const ready = group().getByRole('button', { name: 'Select all available' });
      expect(ready).not.toHaveAttribute('aria-disabled');
      fireEvent.click(ready);
      expect(onChange).toHaveBeenCalledWith(['event-101']);
    });
  });

  it('holds "Select all available" back while typed text has not been searched yet', async () => {
    const onChange = vi.fn();
    await renderPicker({ multiple: true, selected: [], onChange });
    loadRecords.mockResolvedValue(answer([TALKS[1]]));
    fireEvent.change(searchBox(), { target: { value: 'example talk' } });
    // The old rows are on screen, but the search box already asks for fewer.
    fireEvent.click(group().getByRole('button', { name: 'Select all available' }));
    expect(onChange).not.toHaveBeenCalled();
    await settle(SEARCH_DELAY_MS);
    fireEvent.click(group().getByRole('button', { name: 'Select all available' }));
    expect(onChange).toHaveBeenCalledWith(['event-101']);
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

/**
 * Extra fields (#1984). What must hold: a picker that is given no `fields`
 * asks exactly what it always asked; one that is given some asks for the
 * names its source has and no others; the search box says what is searched;
 * and the field a form names to show is one line of plain text on the row.
 */
describe('extra fields', () => {
  const WITH_SUMMARY = {
    id: 'piece-1',
    title: 'Example piece one',
    date: '2026-08-14',
    url: 'https://example.com/one',
    technology: '',
    summary: 'What the first example piece is about.',
  };
  const NO_SUMMARY = {
    id: 'piece-2',
    title: 'Example piece two',
    date: '2026-09-01',
    url: 'https://example.com/two',
    technology: '',
    summary: '',
  };
  // A row from a server older than the field: it does not carry `summary` at all.
  const FROM_AN_OLDER_SERVER = {
    id: 'piece-3',
    title: 'Example piece three',
    date: '2026-09-02',
    url: 'https://example.com/three',
    technology: '',
  };
  const PIECES = [WITH_SUMMARY, NO_SUMMARY, FROM_AN_OLDER_SERVER];

  const piecePicker = (props = {}) => (
    <RecordPicker source="content" title="Pieces to pick" {...props} />
  );
  async function renderPieces(props) {
    const view = render(piecePicker(props));
    await settle();
    return view;
  }
  const pieces = () => within(screen.getByRole('group', { name: 'Pieces to pick' }));
  /** What the picker asked the server for, each time. */
  const asked = () => loadRecords.mock.calls.map(([, options]) => options);

  beforeEach(() => {
    loadRecords.mockResolvedValue(answer(PIECES, { technologies: [] }));
  });

  it('asks for nothing extra unless a form names a field: the request has no `fields` in it at all', async () => {
    await renderPieces();
    // The names are checked one by one. `toHaveBeenCalledWith` would also
    // pass for `fields: undefined`, and that is not the same request to
    // every reader of the options.
    expect(Object.keys(asked()[0])).toEqual(['q', 'technology', 'limit']);
  });

  it('asks for the fields a form names', async () => {
    await renderPieces({ fields: ['summary'] });
    expect(asked()).toEqual([{ q: '', technology: '', limit: 50, fields: ['summary'] }]);
  });

  it('keeps asking for them when the search changes', async () => {
    await renderPieces({ fields: ['summary'] });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'example' } });
    await settle(SEARCH_DELAY_MS);
    expect(asked().at(-1)).toEqual({
      q: 'example',
      technology: '',
      limit: 50,
      fields: ['summary'],
    });
  });

  it('leaves out a name the source does not have', async () => {
    await renderPieces({ fields: ['summary', 'examCode', 'not-a-field'] });
    expect(asked()[0].fields).toEqual(['summary']);
  });

  it('asks a source that has no extra fields for none, whatever the form names', async () => {
    render(<RecordPicker source="speaking" title="Talks to pick" fields={['summary']} />);
    await settle();
    expect(Object.keys(asked()[0])).toEqual(['q', 'technology', 'limit']);
    // And its search box does not say it searches summaries.
    expect(searchBox()).toBeInTheDocument();
  });

  it('does not read again when a form writes the same names afresh on each draw', async () => {
    const { rerender } = await renderPieces({ fields: ['summary'] });
    rerender(piecePicker({ fields: ['summary'] }));
    rerender(piecePicker({ fields: ['summary'] }));
    await settle();
    expect(loadRecords).toHaveBeenCalledTimes(1);
  });

  it('labels the search box with what is searched', async () => {
    const { unmount } = await renderPieces({ fields: ['summary'] });
    expect(screen.getByRole('searchbox', { name: 'Search titles and summaries' })).toBeVisible();
    unmount();
    render(<RecordPicker source="certifications" fields={['examCode']} />);
    await settle();
    expect(screen.getByRole('searchbox', { name: 'Search titles and exam codes' })).toBeVisible();
  });

  it('shows the field a form names as one line under the title, with the whole text in its tooltip', async () => {
    await renderPieces({ fields: ['summary'], detailField: 'summary' });
    const line = pieces().getByText(WITH_SUMMARY.summary);
    expect(line).toHaveAttribute('title', WITH_SUMMARY.summary);
    // One line, cut at the row's width, in the secondary grey.
    expect(line).toHaveClass('line-clamp-1', 'text-muted-foreground');
    // Under the title and above the date, inside the row's own button.
    const row = pieces().getByRole('button', { name: /^Example piece one/ });
    expect(row.textContent).toBe(`Example piece one${WITH_SUMMARY.summary}2026-08-14`);
  });

  it('adds no line to a row that has nothing in that field, or that does not carry it', async () => {
    await renderPieces({ fields: ['summary'], detailField: 'summary' });
    expect(pieces().getByRole('button', { name: /^Example piece two/ }).textContent).toBe(
      'Example piece two2026-09-01'
    );
    expect(pieces().getByRole('button', { name: /^Example piece three/ }).textContent).toBe(
      'Example piece three2026-09-02'
    );
  });

  it('draws that line as text, never as HTML', async () => {
    const markup = '<img src="x" alt="planted"><b>bold</b> words';
    loadRecords.mockResolvedValue(
      answer([{ ...WITH_SUMMARY, summary: markup }], { technologies: [] })
    );
    await renderPieces({ detailField: 'summary' });
    expect(pieces().getByText(markup)).toBeInTheDocument();
    expect(pieces().queryByRole('img')).not.toBeInTheDocument();
    expect(pieces().getByRole('list').querySelector('b')).toBeNull();
  });

  it('asks for the field it shows, so a form need not name it twice', async () => {
    await renderPieces({ detailField: 'summary' });
    expect(asked()[0].fields).toEqual(['summary']);
  });

  it('shows no such line when a form asks for a field without naming it to show', async () => {
    await renderPieces({ fields: ['summary'] });
    expect(pieces().queryByText(WITH_SUMMARY.summary)).not.toBeInTheDocument();
  });

  it('names a row by its title, date and technology, and gives the line as its description', async () => {
    // The line may be 280 characters of summary. As part of the name it
    // would be read out in full for every row a screen reader passes.
    await renderPieces({ detailField: 'summary' });
    const row = pieces().getByRole('button', { name: /^Example piece one/ });
    expect(row).toHaveAccessibleName('Example piece one 2026-08-14');
    expect(row).toHaveAccessibleDescription(WITH_SUMMARY.summary);
  });

  it('keeps why a row cannot be chosen in its name, after the date', async () => {
    await renderPieces({ detailField: 'summary', blockedReason: () => 'not this one' });
    const row = pieces().getByRole('button', { name: /^Example piece one/ });
    expect(row).toHaveAccessibleName('Example piece one 2026-08-14 · not this one');
    expect(row).toHaveAccessibleDescription(WITH_SUMMARY.summary);
  });

  it('leaves a row with no line named by its own text, with no description, as it always was', async () => {
    await renderPieces({ detailField: 'summary' });
    const row = pieces().getByRole('button', { name: /^Example piece two/ });
    expect(row.textContent).toBe('Example piece two2026-09-01');
    expect(row).not.toHaveAttribute('aria-labelledby');
    expect(row).not.toHaveAttribute('aria-describedby');
  });

  it('adds no naming to any row when no field is named to show', async () => {
    await renderPieces({ fields: ['summary'] });
    for (const row of pieces().getAllByRole('button')) {
      expect(row).not.toHaveAttribute('aria-labelledby');
      expect(row).not.toHaveAttribute('aria-describedby');
      expect(row.querySelector('[id]')).toBeNull();
    }
  });

  it('shows the line on a checkbox row too, as that row’s description', async () => {
    await renderPieces({ multiple: true, selected: [], detailField: 'summary' });
    const box = pieces().getByRole('checkbox', { name: /^Example piece one/ });
    expect(box).toHaveAccessibleName('Example piece one · 2026-08-14');
    expect(box).toHaveAccessibleDescription(WITH_SUMMARY.summary);
    expect(pieces().getByText(WITH_SUMMARY.summary)).toBeInTheDocument();
    // A row with no line is named by its label, as before.
    const plain = pieces().getByRole('checkbox', { name: /^Example piece two/ });
    expect(plain).not.toHaveAttribute('aria-labelledby');
  });
});
