/**
 * The page's rules for programs held from the first day and for tiers, held
 * beside the API's own where both exist (joining-rule.js, readiness.js).
 */
import { describe, it, expect } from 'vitest';
import {
  checkJoining,
  isMemberFromStart as serverIsMember,
} from '../../../../../functions/src/lib/ambassador/joining-rule.js';
import { computeReadiness } from '../../../../../functions/src/lib/ambassador/readiness.js';
import { readinessPeriodFor, recommendedActions, upcomingDeadlines } from './ambassadorModel';
import { programRows } from './programList';
import { programForm, programPayload } from './programFormModel';
import { scoredPeriodText } from './readinessView';
import {
  applicationsThatCount,
  entryPrefill,
  isMemberFromStart,
  membershipChange,
  membershipForm,
  serverKeepsJoining,
  takesPointsSheet,
  tierProgress,
} from './membershipModel';

const MEMBER = {
  id: 'program-example',
  name: 'Example Program',
  enabled: true,
  joining: { model: 'member', since: null },
  scoring: {
    unit: 'credits',
    tiers: [
      { label: 'Second', credits: 20 },
      { label: 'First', credits: 10 },
    ],
  },
  requirements: [
    { id: 'tier-10', label: 'First', minCount: 10, weight: 1, evidenceTypes: ['manual'] },
  ],
};
const row = (id, date, credits, over = {}) => ({
  id,
  date,
  sourceModule: 'manual',
  programIds: [MEMBER.id],
  metrics: { credits },
  ...over,
});

describe('a program held from the first day', () => {
  it('is read as the API reads it', () => {
    for (const joining of [undefined, null, { model: 'member', since: null }, { model: 'other' }]) {
      expect(isMemberFromStart({ joining })).toBe(serverIsMember({ joining }));
    }
  });

  it('waits on no date, and its old application is not one being pursued', () => {
    const application = {
      id: 'a',
      programId: MEMBER.id,
      status: 'preparing',
      submissionDeadline: '2026-12-30',
    };
    const other = { ...application, id: 'b', programId: 'program-other' };
    const programs = [
      { ...MEMBER, applicationWindow: { opens: '2027-01-10', closes: '2027-02-01' } },
    ];
    expect(applicationsThatCount([application, other], programs)).toEqual([other]);
    expect(JSON.stringify(programRows(programs, [application], '2026-12-27'))).not.toMatch(
      /"(next|date)\w*":"20/i
    );
    expect(upcomingDeadlines([], programs, { today: '2026-12-27' })).toEqual([]);
    expect(
      recommendedActions({
        applications: [],
        programs,
        evidence: [],
        readinessById: {},
        today: '2026-12-27',
      })
    ).toEqual([]);
  });

  it('is offered for change only when the server sends the field', () => {
    expect(serverKeepsJoining([{ id: 'program-old' }])).toBe(false);
    expect(serverKeepsJoining([{ id: 'program-new', joining: null }])).toBe(true);
    expect(takesPointsSheet(MEMBER, [MEMBER])).toBe(true);
    expect(takesPointsSheet({ ...MEMBER, scoring: null }, [MEMBER])).toBe(false);
    const { joining, ...old } = MEMBER;
    expect(joining).toBeDefined();
    expect(takesPointsSheet(old, [old])).toBe(false);
  });
});

describe('tierProgress', () => {
  it('adds this calendar year’s points and names the tier, the next one and what is left', () => {
    const evidence = [
      row('a', '2026-01-01', 9),
      row('b', '2026-12-31', 3.5),
      row('c', '2025-12-31', 50),
      row('d', '2026-05-01', 50, { programIds: ['program-other'] }),
      row('e', '2026-05-01', 50, { softDeletedAt: '2026-06-01' }),
      row('f', '2026-05-01', null),
    ];
    expect(tierProgress(MEMBER, evidence, '2026-12-27')).toMatchObject({
      year: '2026',
      total: 12.5,
      current: { label: 'First', credits: 10 },
      next: { label: 'Second', credits: 20 },
      toNext: 7.5,
    });
    expect(tierProgress(MEMBER, evidence, '2027-01-01')).toMatchObject({
      total: 0,
      current: null,
      toNext: 10,
    });
  });

  it('counts what the API’s readiness counts', () => {
    const evidence = [
      row('a', '2026-02-01', 9),
      row('b', '2026-12-30', 4),
      row('c', '2025-12-31', 5),
    ];
    const server = computeReadiness(MEMBER, evidence, { today: '2026-12-27' });
    expect(tierProgress(MEMBER, evidence, '2026-12-27').total).toBe(server.requirements[0].count);
  });

  it('says there is no next tier at the top, and nothing for a program without tiers', () => {
    expect(tierProgress(MEMBER, [row('a', '2026-02-01', 20)], '2026-12-27')).toMatchObject({
      current: { label: 'Second' },
      next: null,
      toNext: 0,
    });
    expect(tierProgress({ ...MEMBER, scoring: null }, [], '2026-12-27')).toBeNull();
  });

  it('asks an older server for the calendar year too, and says so', () => {
    expect(readinessPeriodFor(MEMBER, null, '2026-12-27')).toBe('2026-01-01..2026-12-31');
    expect(readinessPeriodFor({ ...MEMBER, scoring: null }, null, '2026-12-27')).toBe('');
    expect(
      scoredPeriodText({ period: { start: '2026-01-01', end: '2026-12-31', default: true } }, '')
    ).toBe('Scored on the calendar year 2026');
  });
});

describe('a new entry', () => {
  it('is filed under the program and its first requirement met by hand, but names none for points', () => {
    expect(entryPrefill(MEMBER)).toEqual({ sourceModule: 'manual', programIds: [MEMBER.id] });
    const requirements = [
      { id: 'talks', evidenceTypes: ['speaking'] },
      { id: 'entries', evidenceTypes: ['manual'] },
    ];
    expect(entryPrefill({ id: 'program-entries', requirements })).toEqual({
      sourceModule: 'manual',
      programIds: ['program-entries'],
      requirementId: 'entries',
    });
  });
});

describe('the Settings form', () => {
  const change = (over, program = MEMBER) =>
    membershipChange({ ...membershipForm(program), ...over }, program);

  it('sends nothing that was not changed, so an older server takes the save', () => {
    expect(change({})).toEqual({ value: {} });
    const fields = programPayload(programForm(MEMBER), MEMBER);
    expect(fields.value.name).toBe(MEMBER.name);
    expect(JSON.stringify(fields)).not.toMatch(/"(joining|scoring)"/);
  });

  it('sends a membership the API accepts, and null when it is by application again', () => {
    const sent = change({ joining: { model: 'member', since: '2026-03-01' } }).value.joining;
    expect(checkJoining(sent)).toEqual({ value: sent });
    expect(change({ joining: { model: '', since: '' } }).value).toEqual({ joining: null });
  });

  it('sorts the tiers, clears them, and refuses one with no name, no points or the same points', () => {
    const tiers = [
      { label: ' Top ', credits: '30' },
      { label: 'Start', credits: '5' },
    ];
    expect(change({ tiers }).value).toEqual({
      scoring: {
        unit: 'credits',
        tiers: [
          { label: 'Start', credits: 5 },
          { label: 'Top', credits: 30 },
        ],
      },
    });
    expect(change({ tiers: [] }).value).toEqual({ scoring: null });
    expect(change({ tiers: [{ label: '', credits: 1 }] }).error).toMatch(/needs a name/);
    expect(change({ tiers: [{ label: 'A', credits: '' }] }).error).toMatch(/whole number/);
    expect(
      change({
        tiers: [
          { label: 'A', credits: 5 },
          { label: 'B', credits: 5 },
        ],
      }).error
    ).toMatch(/Two tiers/);
  });
});
