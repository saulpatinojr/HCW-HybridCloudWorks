/**
 * The session profile on an open entry (#2451): the year box, version, Based
 * on, checklist, tracker and the sheet's download, and what is shown when
 * there is no profile or the server has none yet. Placeholders throughout.
 */
import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ProfileView, { NO_PROFILE } from './ProfileView';
import { NO_SHEET } from './SheetBox';
import { PROFILES_NOT_AVAILABLE } from './profileModel';

const PROFILE = {
  yearCreated: 2027,
  sheetVersion: '2.0',
  basedOn: { catalogId: 'example-session-old', titleWhenLinked: 'Example Old', linkedAt: null },
  checklist: [
    { key: 'three-objectives', label: 'Exactly three learning objectives', done: true },
    { key: 'demo-tested', label: 'Demo tested end to end', done: false },
  ],
  tracker: [
    { venue: 'Example Conference', submittedOn: '2026-05-01', status: 'approved' },
    { venue: 'Example Meetup', submittedOn: '2026-06-02', status: 'submitted' },
    { venue: 'Example Summit', submittedOn: '', status: 'planned' },
  ],
  sheet: { name: 'Example Sheet.pdf', bytes: 2048, addedAt: '2026-05-01T10:00:00.000Z' },
};
const ITEMS = [
  { catalogId: 'example-session-a', title: 'Example Session A', status: 'primary' },
  { catalogId: 'example-session-old', title: 'Example Old, Renamed', status: 'retired' },
];

function draw({ profile = PROFILE, ...over } = {}) {
  const actions = { onEdit: vi.fn(), onOpen: vi.fn(), onDownload: vi.fn() };
  const item = {
    catalogId: 'example-session-a',
    learningObjectives: ['One', 'Two', 'Three', 'Four'],
    ...(profile ? { profile } : {}),
  };
  render(
    <ProfileView item={item} items={ITEMS} busy={false} missing={false} {...actions} {...over} />
  );
  return actions;
}

describe('ProfileView', () => {
  it('writes the year in its coloured box, and the version', () => {
    draw();
    expect(screen.getByText('2027')).toHaveAttribute('data-year-colour', 'yellow');
    expect(screen.getByText('2.0')).toBeInTheDocument();
    for (const label of ['Year created', 'Sheet version', 'Based on']) {
      expect(screen.getByRole('button', { name: `Copy ${label}` })).toBeInTheDocument();
    }
  });

  it('opens the earlier session by its title as it is today, marked retired', () => {
    const { onOpen } = draw();
    fireEvent.click(screen.getByRole('button', { name: 'Example Old, Renamed' }));
    expect(onOpen).toHaveBeenCalledWith('example-session-old');
    expect(screen.getByText(/\(retired\)/)).toBeInTheDocument();
  });

  it('shows the kept title and no link when the earlier session is gone', () => {
    draw({ items: ITEMS.slice(0, 1) });
    expect(screen.getByText(/Example Old.*no longer in the catalog/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Example Old' })).not.toBeInTheDocument();
  });

  it("shows the owner's ticks, with the page's own check beside them", () => {
    draw();
    const list = screen.getByRole('region', { name: 'Pre-submission checklist' });
    expect(within(list).getByText('1 of 2 done')).toBeInTheDocument();
    const [objectives, demo] = within(list).getAllByRole('listitem');
    // The tick stays the owner's even where the page counts something else.
    expect(objectives).toHaveTextContent(/^Done: Exactly three learning objectives/);
    expect(objectives).toHaveTextContent('Checked by the page: The sheet expects exactly 3');
    expect(demo).toHaveTextContent(/^Not done: Demo tested end to end$/);
  });

  it('shows the tracker as the three columns of the sheet, with a count above', () => {
    draw();
    const box = screen.getByRole('region', { name: 'Submission tracker' });
    expect(within(box).getByText('3 places: 1 approved, 1 waiting, 1 planned')).toBeInTheDocument();
    expect(
      within(box)
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
    ).toEqual(['Vendor or event', 'Date submitted', 'Approved?']);
    const rows = within(box).getAllByRole('row').slice(1);
    expect(
      rows.map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((c) => c.textContent)
      )
    ).toEqual([
      ['Example Conference', 'May 1, 2026', 'Approved'],
      ['Example Meetup', 'Jun 2, 2026', 'Submitted (waiting)'],
      ['Example Summit', 'No date yet', 'Planned'],
    ]);
  });

  it('downloads the sheet, and not while a request is out', () => {
    const { onDownload } = draw();
    expect(screen.getByText('Example Sheet.pdf')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Download sheet' }));
    expect(onDownload).toHaveBeenCalledTimes(1);
  });

  it('switches its buttons off while a request is out', () => {
    draw({ busy: true });
    expect(screen.getByRole('button', { name: 'Download sheet' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit profile' })).toBeDisabled();
  });

  it('says when a profile has nothing in it yet', () => {
    draw({
      profile: {
        yearCreated: null,
        sheetVersion: '',
        basedOn: null,
        checklist: [],
        tracker: [],
        sheet: null,
      },
    });
    expect(screen.getByText('Not submitted anywhere yet.')).toBeInTheDocument();
    expect(screen.getByText(NO_SHEET)).toBeInTheDocument();
    expect(screen.queryByText('Year created')).not.toBeInTheDocument();
    expect(screen.queryByText('Based on')).not.toBeInTheDocument();
  });

  it('offers to add a profile to an entry that has none', () => {
    const { onEdit } = draw({ profile: null });
    expect(screen.getByText(NO_PROFILE)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add a profile' }));
    expect(onEdit).toHaveBeenCalled();
  });

  it('says so when the server has no profiles yet, and offers nothing that would fail', () => {
    draw({ profile: null, missing: true });
    expect(screen.getByRole('note')).toHaveTextContent(PROFILES_NOT_AVAILABLE);
    expect(screen.queryByRole('button', { name: 'Add a profile' })).not.toBeInTheDocument();
  });
});
