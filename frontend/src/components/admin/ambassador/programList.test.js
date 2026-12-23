/**
 * programList.js: which programs the Programs tab lists, and how the list is
 * filtered and sorted. Made-up programs only.
 */
import { describe, expect, it } from 'vitest';
import {
  NO_APPLICATION,
  NO_FILTERS,
  filterChoices,
  filterRows,
  programRows,
  sortRows,
} from './programList';

const TODAY = '2026-12-23';
const program = (id, name, extra = {}) => ({
  id,
  name,
  provider: 'Example Provider',
  category: 'community',
  enabled: true,
  membership: { state: 'none', due: null, opens: null },
  ...extra,
});
const held = (due, state = 'active') => ({ membership: { state, due, opens: null } });
const application = (programId, status, extra = {}) => ({
  id: `application-${programId}`,
  programId,
  status,
  updatedAt: '2026-12-01',
  ...extra,
});
const percent = (value) => ({ lifecycle: { completion: { percent: value } } });

const PROGRAMS = [
  program('p-beta', 'Beta Program', held('2027-06-30')),
  program('p-alpha', 'Alpha Program', { provider: 'Other Provider' }),
  program('p-off', 'Switched Off', { enabled: false }),
  program('p-due', 'Due Program', held('2027-01-15', 'renewal_due')),
  program('p-child', 'Child Role', { parentProgramId: 'p-beta' }),
  program('p-gamma', 'Gamma Program', { applicationWindow: { opens: '2027-02-01', closes: null } }),
];
const APPLICATIONS = [
  application('p-beta', 'accepted'),
  application('p-alpha', 'preparing', { ...percent(40), submissionDeadline: '2027-01-05' }),
  application('p-gamma', 'interested', percent(10)),
];
const names = (rows) => rows.map((row) => row.program.name);
const rows = () => programRows(PROGRAMS, APPLICATIONS, TODAY);

describe('which programs are listed', () => {
  it('leaves a disabled program out, and lists a held parent with the role additional to it', () => {
    expect(names(rows())).toEqual([
      'Beta Program',
      'Child Role',
      'Alpha Program',
      'Due Program',
      'Gamma Program',
    ]);
  });

  it('leaves a role out with its parent, when the parent is disabled or its membership is not held', () => {
    const off = PROGRAMS.map((p) => (p.id === 'p-beta' ? { ...p, enabled: false } : p));
    expect(names(programRows(off, APPLICATIONS, TODAY))).not.toContain('Child Role');
    const lapsed = PROGRAMS.map((p) =>
      p.id === 'p-beta' ? { ...p, ...held('2026-11-01', 'expired') } : p
    );
    expect(names(programRows(lapsed, APPLICATIONS, TODAY))).not.toContain('Child Role');
  });

  it('gives each row both states, the completion of an open application, and its next date', () => {
    const byName = Object.fromEntries(rows().map((row) => [row.program.name, row]));
    expect(byName['Alpha Program']).toMatchObject({
      membership: 'none',
      applicationState: 'preparing',
      percent: 40,
      nextDate: '2027-01-05',
    });
    expect(byName['Beta Program']).toMatchObject({
      membership: 'active',
      applicationState: 'accepted',
      percent: null,
      nextDate: '2027-06-30',
    });
    expect(byName['Child Role']).toMatchObject({
      applicationState: NO_APPLICATION,
      nextDate: null,
    });
    expect(byName['Gamma Program'].nextDate).toBe('2027-02-01');
  });
});

describe('filters', () => {
  it('pass a row only when every filter that is set matches', () => {
    const only = (filters) => names(filterRows(rows(), { ...NO_FILTERS, ...filters }));
    expect(only({})).toHaveLength(5);
    expect(only({ membership: 'renewal_due' })).toEqual(['Due Program']);
    expect(only({ application: NO_APPLICATION })).toEqual(['Child Role', 'Due Program']);
    expect(only({ provider: 'Other Provider' })).toEqual(['Alpha Program']);
    expect(only({ text: '  ROLE ' })).toEqual(['Child Role']);
    expect(only({ text: 'other provider' })).toEqual(['Alpha Program']);
    expect(only({ membership: 'active', application: 'preparing' })).toEqual([]);
  });

  it('offer only the values some listed program has', () => {
    expect(filterChoices(rows())).toEqual({
      memberships: ['active', 'none', 'renewal_due'],
      applications: ['accepted', NO_APPLICATION, 'preparing', 'interested'],
      providers: ['Example Provider', 'Other Provider'],
    });
  });
});

describe('sorting', () => {
  const sorted = (sort) => names(sortRows(rows(), sort));

  it('keeps catalogue order by default, and for a name it does not know', () => {
    expect(sorted('catalogue')).toEqual(names(rows()));
    expect(sorted('nope')).toEqual(names(rows()));
  });

  it('sorts by name', () => {
    expect(sorted('name')).toEqual([
      'Alpha Program',
      'Beta Program',
      'Child Role',
      'Due Program',
      'Gamma Program',
    ]);
  });

  it('puts the program state that needs attention soonest first', () => {
    expect(sorted('state')).toEqual([
      'Due Program',
      'Beta Program',
      'Alpha Program',
      'Child Role',
      'Gamma Program',
    ]);
  });

  it('puts the application that is furthest along first, then the higher percentage', () => {
    expect(sorted('progress')).toEqual([
      'Beta Program',
      'Alpha Program',
      'Gamma Program',
      'Child Role',
      'Due Program',
    ]);
  });

  it('puts the nearest date first, and a program with no date ahead last', () => {
    expect(sorted('date')).toEqual([
      'Alpha Program',
      'Due Program',
      'Gamma Program',
      'Beta Program',
      'Child Role',
    ]);
  });
});
