/**
 * The technology the record picker starts on, and how it spells a
 * technology's name (#1985). The picker's other rules, and one preferred
 * name on its own, are in RecordPicker.test.jsx.
 *
 * What must hold:
 *
 *   - a form may prefer several technologies in order; the filter starts on
 *     the first of them the source names, and on "All technologies" when it
 *     names none of them or the form names none;
 *   - it is worked out again when the picker is given another source;
 *   - a name on the portal's provider list is one name whatever its
 *     capitals, so a certification's lower-case vendor is found by a
 *     program's or a talk's spelling, in the pull-down, on the rows and in
 *     what is asked of the server;
 *   - a name the provider list does not have is shown and sent as stored.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { PROVIDER_OPTIONS } from '@/config/admin';

const loadRecords = vi.fn();
// The real module's list and limits, with only the request replaced.
vi.mock('@/lib/api', () => ({ getJSON: vi.fn() }));
vi.mock('@/lib/recordSources', async (importOriginal) => ({
  ...(await importOriginal()),
  loadRecords: (...args) => loadRecords(...args),
}));

const { default: RecordPicker } = await import('./RecordPicker');

// Names from the provider list, as a program, a talk and a live piece store them.
const [FIRST, SECOND, THIRD] = PROVIDER_OPTIONS;
const lower = (option) => option.value.toLowerCase();

const TALKS = [
  { id: 'event-1', title: 'Example Talk', date: '2026-08-14', url: null, technology: FIRST.value },
  {
    id: 'event-2',
    title: 'Another Example Talk',
    date: '2026-09-01',
    url: null,
    technology: THIRD.value,
  },
];
// A certification's vendor is a lower-case key from the Certifications Page's own list.
const CERTIFICATIONS = [
  {
    id: 'cert-1',
    title: 'Example Certification',
    date: '2026-05-01',
    url: null,
    technology: lower(FIRST),
  },
  {
    id: 'cert-2',
    title: 'Another Example Certification',
    date: '2026-06-01',
    url: null,
    technology: 'other',
  },
];

/** What the stand-in server answers for each source: every row, or the ones under the technology asked for. */
const SOURCES = {
  speaking: { rows: TALKS, technologies: [FIRST.value, THIRD.value] },
  content: { rows: [], technologies: [SECOND.value, THIRD.value] },
  certifications: { rows: CERTIFICATIONS, technologies: [lower(FIRST), 'other'] },
};
// The server's filter ignores capitals (functions/src/lib/record-sources/list.js).
const named = (row, technology) =>
  !technology || row.technology.toLowerCase() === technology.toLowerCase();
const serve = (source, { technology }) => {
  const rows = SOURCES[source].rows.filter((row) => named(row, technology));
  return Promise.resolve({ rows, total: rows.length, technologies: SOURCES[source].technologies });
};

/** Let the timers run and every promise they start settle. */
const settle = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });

async function renderPicker(props = {}) {
  const view = render(<RecordPicker source="speaking" title="Records to pick" {...props} />);
  await settle();
  return view;
}

const select = () => screen.getByRole('combobox', { name: 'Technology' });
const options = () =>
  within(select())
    .getAllByRole('option')
    .map((option) => [option.value, option.textContent]);
const rows = () => screen.getAllByRole('listitem').map((row) => row.textContent);
/** The technology asked of the server, request by request, for one source. */
const asked = (source) =>
  loadRecords.mock.calls.filter(([from]) => from === source).map(([, sent]) => sent.technology);

beforeEach(() => {
  vi.useFakeTimers();
  loadRecords.mockReset().mockImplementation(serve);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('several preferred technologies', () => {
  it('starts on the first one, in the form’s order, that the source names', async () => {
    await renderPicker({ preferredTechnology: [THIRD.value, FIRST.value] });
    // First unfiltered, to learn what the source names; then filtered.
    expect(asked('speaking')).toEqual(['', THIRD.value]);
    expect(select()).toHaveValue(THIRD.value);
    expect(rows()).toEqual([`Another Example Talk2026-09-01 · ${THIRD.label}`]);
  });

  it('passes over a preferred name the source does not use and takes the next', async () => {
    await renderPicker({ preferredTechnology: [SECOND.value, FIRST.value] });
    expect(asked('speaking')).toEqual(['', FIRST.value]);
    expect(select()).toHaveValue(FIRST.value);
  });

  it('starts on "All technologies" when the source names none of them: the list stays whole', async () => {
    await renderPicker({ preferredTechnology: [SECOND.value, 'A Vendor Nobody Names'] });
    expect(asked('speaking')).toEqual(['']);
    expect(select()).toHaveValue('');
    expect(rows()).toHaveLength(2);
    // A name that was not applied is not added to the choices either.
    expect(options().map(([value]) => value)).toEqual(['', FIRST.value, THIRD.value]);
  });

  it('starts on "All technologies", and asks nothing more, when the form names none', async () => {
    for (const none of [[], [''], undefined]) {
      loadRecords.mockClear();
      const view = await renderPicker({ preferredTechnology: none });
      expect(asked('speaking'), JSON.stringify(none)).toEqual(['']);
      expect(select()).toHaveValue('');
      view.unmount();
    }
  });

  it('still takes one name on its own, as every form gave it before', async () => {
    await renderPicker({ preferredTechnology: FIRST.value });
    expect(asked('speaking')).toEqual(['', FIRST.value]);
    expect(select()).toHaveValue(FIRST.value);
  });

  it('is worked out again for another source', async () => {
    const preferred = [FIRST.value, THIRD.value];
    const { rerender } = await renderPicker({ preferredTechnology: preferred });
    expect(select()).toHaveValue(FIRST.value);
    // Live pieces do not name the first; they name the second choice.
    rerender(
      <RecordPicker source="content" title="Records to pick" preferredTechnology={preferred} />
    );
    await settle();
    expect(asked('content')).toEqual(['', THIRD.value]);
    expect(select()).toHaveValue(THIRD.value);
    // And back: talks name the first again.
    rerender(
      <RecordPicker source="speaking" title="Records to pick" preferredTechnology={preferred} />
    );
    await settle();
    expect(select()).toHaveValue(FIRST.value);
  });

  it('is looked at once for a source: after the owner chooses "All technologies" it does not come back', async () => {
    await renderPicker({ preferredTechnology: [FIRST.value] });
    fireEvent.change(select(), { target: { value: '' } });
    await settle();
    expect(select()).toHaveValue('');
    expect(asked('speaking')).toEqual(['', FIRST.value, '']);
  });
});

describe('a certification’s vendor and the provider list’s spelling', () => {
  const certifications = (props) => renderPicker({ source: 'certifications', ...props });

  it('lists a vendor the provider list also names once, by its label, and any other as stored', async () => {
    await certifications();
    expect(options()).toEqual([
      ['', 'All technologies'],
      [FIRST.value, FIRST.label],
      ['other', 'other'],
    ]);
  });

  it('shows the same spelling on each row', async () => {
    await certifications();
    expect(rows()).toEqual([
      `Example Certification2026-05-01 · ${FIRST.label}`,
      'Another Example Certification2026-06-01 · other',
    ]);
  });

  it('starts on a program’s or a talk’s spelling of the vendor, and the filter returns its rows', async () => {
    await certifications({ preferredTechnology: [FIRST.value] });
    expect(asked('certifications')).toEqual(['', FIRST.value]);
    expect(select()).toHaveValue(FIRST.value);
    expect(rows()).toEqual([`Example Certification2026-05-01 · ${FIRST.label}`]);
  });

  it('filters by a vendor the provider list does not have with the name as stored', async () => {
    await certifications();
    fireEvent.change(select(), { target: { value: 'other' } });
    await settle();
    expect(asked('certifications')).toEqual(['', 'other']);
    expect(rows()).toEqual(['Another Example Certification2026-06-01 · other']);
  });

  it('hands a form the row it picked with the vendor in the provider list’s spelling and nothing else changed', async () => {
    const onSelect = vi.fn();
    await certifications({ onSelect });
    fireEvent.click(screen.getByRole('button', { name: /^Example Certification/ }));
    expect(onSelect).toHaveBeenCalledWith({ ...CERTIFICATIONS[0], technology: FIRST.value });
  });

  it('does not match a name the provider list does not have in other capitals', async () => {
    await certifications({ preferredTechnology: ['Other'] });
    expect(asked('certifications')).toEqual(['']);
    expect(select()).toHaveValue('');
  });
});

describe('a source whose names are already in the provider list’s spelling', () => {
  it('is listed, shown and handed on exactly as the server sent it', async () => {
    const onSelect = vi.fn();
    await renderPicker({ onSelect });
    expect(options().map(([value]) => value)).toEqual(['', FIRST.value, THIRD.value]);
    fireEvent.click(screen.getByRole('button', { name: /^Example Talk/ }));
    // The very row the server sent, not a copy.
    expect(onSelect.mock.calls[0][0]).toBe(TALKS[0]);
  });
});
