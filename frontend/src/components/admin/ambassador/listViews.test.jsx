/**
 * Filtering and sorting on the Dashboard, Applications and Settings tabs:
 * the pure views (listViews.js), and the controls drawn in the real tabs.
 * Made-up programs only.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';

const readiness = { 'p-1': { score: 40 }, 'p-2': { score: 90 }, 'p-3': { score: 10 } };
const DATA = Object.fromEntries(
  Object.entries(readiness).map(([id, r]) => [
    id,
    { programId: id, requirements: [], missing: [], expiring: [], explanation: '', ...r },
  ])
);
vi.mock('./useReadiness', () => ({
  default: (id) => ({ loading: false, error: '', loaded: true, data: DATA[id] }),
}));

const { catalogueRows, providerChoices, readinessCards, sortCards } = await import('./listViews');
const { default: DashboardTab } = await import('./DashboardTab');
const { default: ApplicationsTab } = await import('./ApplicationsTab');
const { default: SettingsTab } = await import('./SettingsTab');

const program = (n, name, provider, extra = {}) => ({
  id: `p-${n}`,
  name,
  provider,
  category: 'community-expert',
  enabled: true,
  order: n,
  membership: { state: 'none', due: null, opens: null },
  requirements: [],
  ...extra,
});
const PROGRAMS = [
  program(1, 'Middle Program', 'Vendor B'),
  program(2, 'Alpha Program', 'Vendor A', { membership: { state: 'active', due: '2027-06-01' } }),
  program(3, 'Zeta Program', 'Vendor B'),
  program(4, 'Switched Off', 'Vendor C', { enabled: false }),
];
const application = (n, status, extra = {}) => ({
  id: `a-${n}`,
  programId: `p-${n}`,
  title: '',
  status,
  evidenceIds: [],
  submissionDeadline: null,
  updatedAt: `2026-12-0${n}T09:00:00.000Z`,
  ...extra,
});
const APPLICATIONS = [
  application(1, 'preparing', { submissionDeadline: '2027-03-01' }),
  application(2, 'ready', { evidenceIds: ['e-1', 'e-2'] }),
  application(3, 'interested', { submissionDeadline: '2027-02-01', evidenceIds: ['e-1'] }),
];
const landed = (data) => ({ data, loading: false, loaded: true, error: '' });
const hubOf = (over = {}) => ({
  programs: landed(PROGRAMS),
  applications: landed(APPLICATIONS),
  evidence: landed([]),
  busyIds: new Set(),
  writes: { patchProgram: vi.fn().mockResolvedValue({}) },
  ...over,
});
const nav = {
  setTab: vi.fn(),
  openApplication: vi.fn(),
  openProgram: vi.fn(),
  openEvidence: vi.fn(),
};

const tableNames = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('link')[0].textContent);
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));
const choose = (label, value) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('the views', () => {
  it('keeps each catalogue row’s own place, whatever is asked for', () => {
    const rows = catalogueRows(PROGRAMS, APPLICATIONS, { sort: { id: 'program', dir: 'asc' } });
    expect(rows.map((r) => [r.program.id, r.index])).toEqual([
      ['p-2', 1],
      ['p-1', 0],
      ['p-4', 3],
      ['p-3', 2],
    ]);
  });

  it('filters the catalogue by its switch and by words in the name, provider or category', () => {
    const ids = (view) => catalogueRows(PROGRAMS, APPLICATIONS, view).map((r) => r.program.id);
    expect(ids({ offered: 'disabled' })).toEqual(['p-4']);
    expect(ids({ offered: 'enabled' })).toEqual(['p-1', 'p-2', 'p-3']);
    expect(ids({ text: ' vendor b ' })).toEqual(['p-1', 'p-3']);
  });

  it('puts a card whose readiness is not read yet last', () => {
    const cards = readinessCards(APPLICATIONS, new Map(PROGRAMS.map((p) => [p.id, p])));
    const sorted = sortCards(cards, 'ready', { 'p-3': { score: 0 } });
    expect(sorted[0].program.id).toBe('p-3');
    expect(providerChoices(cards).map((c) => c.value)).toEqual(['', 'Vendor A', 'Vendor B']);
  });
});

describe('Dashboard', () => {
  const cardNames = () =>
    within(screen.getByRole('region', { name: 'Readiness by program' }))
      .getAllByRole('link')
      .map((link) => link.textContent);

  it('filters the readiness cards by provider and sorts them', () => {
    render(<DashboardTab hub={hubOf()} nav={nav} />);
    expect(cardNames()).toEqual(['Middle Program', 'Alpha Program', 'Zeta Program']);
    choose('Sort readiness by', 'ready');
    expect(cardNames()).toEqual(['Alpha Program', 'Middle Program', 'Zeta Program']);
    choose('Sort readiness by', 'deadline');
    expect(cardNames()).toEqual(['Zeta Program', 'Middle Program', 'Alpha Program']);
    choose('Show readiness for', 'Vendor B');
    expect(cardNames()).toEqual(['Zeta Program', 'Middle Program']);
  });

  it('shows no controls when there is only one card to arrange', () => {
    render(<DashboardTab hub={hubOf({ applications: landed([APPLICATIONS[0]]) })} nav={nav} />);
    expect(cardNames()).toEqual(['Middle Program']);
    expect(screen.queryByLabelText('Sort readiness by')).not.toBeInTheDocument();
  });
});

describe('Applications', () => {
  it('keeps the sort while an application is open', () => {
    const hub = hubOf();
    const { rerender } = render(<ApplicationsTab hub={hub} nav={nav} selection={{}} />);
    press('Program');
    const sorted = tableNames();
    expect(sorted).toEqual(['Alpha Program', 'Middle Program', 'Zeta Program']);
    rerender(<ApplicationsTab hub={hub} nav={nav} selection={{ applicationId: 'a-1' }} />);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    rerender(<ApplicationsTab hub={hub} nav={nav} selection={{}} />);
    expect(tableNames()).toEqual(sorted);
  });

  it('sorts by a column’s name: up, down, then back', () => {
    render(<ApplicationsTab hub={hubOf()} nav={nav} selection={{}} />);
    const own = tableNames();
    expect(own).toEqual(['Middle Program', 'Alpha Program', 'Zeta Program']);
    press('Deadline');
    expect(tableNames()).toEqual(['Zeta Program', 'Middle Program', 'Alpha Program']);
    expect(screen.getByRole('columnheader', { name: 'Deadline' })).toHaveAttribute(
      'aria-sort',
      'ascending'
    );
    press('Deadline');
    expect(tableNames()).toEqual(['Middle Program', 'Zeta Program', 'Alpha Program']);
    press('Deadline');
    expect(tableNames()).toEqual(own);
    press('Evidence');
    press('Evidence');
    expect(tableNames()).toEqual(['Alpha Program', 'Zeta Program', 'Middle Program']);
    press('Status');
    expect(tableNames()).toEqual(['Zeta Program', 'Middle Program', 'Alpha Program']);
  });
});

describe('Settings', () => {
  const moveDown = (name) => screen.getByRole('button', { name: `Move ${name} down` });

  it('sorts and searches the catalogue, and holds the Order arrows until it is cleared', async () => {
    const hub = hubOf();
    render(<SettingsTab hub={hub} nav={nav} />);
    expect(moveDown('Middle Program')).toBeEnabled();
    press('Program');
    expect(tableNames()).toEqual([
      'Alpha Program',
      'Middle Program',
      'Switched Off',
      'Zeta Program',
    ]);
    expect(moveDown('Middle Program')).toBeDisabled();
    expect(moveDown('Middle Program').closest('[title]').title).toMatch(/Press Clear/);
    choose('Search the catalogue', 'vendor b');
    expect(tableNames()).toEqual(['Middle Program', 'Zeta Program']);
    expect(screen.getByText('2 of 4 shown')).toBeInTheDocument();
    press('Clear');
    expect(tableNames()).toEqual(PROGRAMS.map((p) => p.name));
    expect(screen.getByLabelText('Search the catalogue')).toHaveFocus();
    fireEvent.click(moveDown('Middle Program'));
    expect(hub.writes.patchProgram).toHaveBeenCalledWith('p-1', { order: 2 });
  });

  it('says so when nothing matches, and Clear brings the catalogue back', () => {
    render(<SettingsTab hub={hubOf()} nav={nav} />);
    choose('Search the catalogue', 'nothing like this');
    expect(screen.getByText('No programs match.')).toBeInTheDocument();
    press('Clear');
    choose('Programs to show', 'disabled');
    expect(tableNames()).toEqual(['Switched Off']);
  });
});
