/**
 * The Ambassador hub's pure rules (ADR 0033 §4): the status table matches the
 * API's, the Dashboard's dated items and warnings are computed from the
 * records, and the export carries the application with its evidence.
 */
import { describe, it, expect } from 'vitest';
import { programForm, programPayload } from './programFormModel';
import {
  AMBASSADOR_STATUS,
  APPLICATION_STATUSES,
  allowedTransitions,
  applicationExport,
  daysUntil,
  evidenceCountsToward,
  isUnfiled,
  readinessUnit,
  evidenceRelevant,
  expiringEvidence,
  upkeepProgress,
  readinessPeriodFor,
  upkeepWindow,
  recommendedActions,
  statusCounts,
  upcomingDeadlines,
  windowState,
  MEMBERSHIP_STATUS,
  MEMBERSHIP_STATUSES,
  UNLOCKING_MEMBERSHIPS,
  allowedCorrections,
  ambassadorStatusInfo,
  currentState,
  hasLifecycle,
  isFrozen,
  isHeld,
  isProfile,
  membershipOf,
  serverWorksStates,
  childProgramsOf,
  latestApplicationFor,
  programById,
  programGate,
  programsInPlay,
} from './ambassadorModel';

import {
  computeReadiness,
  parsePeriod,
} from '../../../../../functions/src/lib/ambassador/readiness.js';

const TODAY = '2026-10-03';

describe('statuses', () => {
  it('has a badge for each of the six states, and reads an earlier state as the nearest one', () => {
    expect(APPLICATION_STATUSES).toEqual([
      'interested',
      'preparing',
      'ready',
      'submitted',
      'accepted',
      'denied',
    ]);
    for (const status of APPLICATION_STATUSES) {
      expect(AMBASSADOR_STATUS[status].label).toBeTruthy();
      expect(currentState(status)).toBe(status);
    }
    expect(['under_review', 'active', 'renewed', 'withdrawn', 'nope'].map(currentState)).toEqual([
      'submitted',
      'accepted',
      'accepted',
      'interested',
      'interested',
    ]);
    expect(ambassadorStatusInfo('active').label).toBe('Accepted');
  });

  it('offers the moves the server lists for an application, and none without them', () => {
    const submitted = {
      status: 'submitted',
      lifecycle: {
        model: 2,
        mode: 'application',
        frozen: true,
        moves: ['preparing', 'accepted', 'denied'],
        corrections: [],
      },
    };
    expect(allowedTransitions(submitted)).toEqual(['preparing', 'accepted', 'denied']);
    expect(isFrozen(submitted)).toBe(true);
    expect(isProfile(submitted)).toBe(false);
    const accepted = {
      status: 'accepted',
      lifecycle: {
        model: 2,
        mode: 'profile',
        frozen: false,
        moves: [],
        corrections: ['submitted', 'denied'],
      },
    };
    expect(isProfile(accepted)).toBe(true);
    expect(allowedCorrections(accepted)).toEqual(['submitted', 'denied']);
    // A server from before the states were worked out sends no lifecycle: nothing is offered.
    const older = { status: 'active' };
    expect(hasLifecycle(older)).toBe(false);
    expect(allowedTransitions(older)).toEqual([]);
    expect(isProfile(older)).toBe(false);
    expect(serverWorksStates([{ id: 'p', membership: { state: 'none' } }])).toBe(true);
    expect(serverWorksStates([{ id: 'p', membershipStatus: 'active' }])).toBe(false);
  });
});

describe('dates on the dashboard', () => {
  const programs = [
    { id: 'p1', name: 'Example Program', applicationWindow: { opens: null, closes: null } },
    {
      id: 'p2',
      name: 'Second Example Program',
      applicationWindow: { opens: '2026-11-01', closes: '2026-12-15' },
    },
    {
      id: 'p3',
      name: 'Off',
      enabled: false,
      applicationWindow: { opens: '2026-10-10', closes: null },
    },
  ];
  const applications = [
    {
      id: 'a1',
      programId: 'p1',
      status: 'preparing',
      submissionDeadline: '2026-10-20',
      evidenceIds: [],
    },
    {
      id: 'a2',
      programId: 'p2',
      status: 'active',
      renewalDate: '2027-01-15',
      expirationDate: '2026-09-01',
    },
  ];

  it('lists deadlines, renewals and open windows soonest first, skipping the past and disabled programs', () => {
    const items = upcomingDeadlines(applications, programs, { today: TODAY });
    expect(items.map((i) => [i.date, i.kind])).toEqual([
      ['2026-10-20', 'deadline'],
      ['2026-11-01', 'window'],
      ['2026-12-15', 'window'],
      ['2027-01-15', 'renewal'],
    ]);
    expect(items[0].daysLeft).toBe(17);
    expect(daysUntil('2026-10-04', TODAY)).toBe(1);
    expect(daysUntil(null, TODAY)).toBeNull();
  });

  it('knows whether a window is open', () => {
    expect(windowState(programs[0], TODAY)).toBe('rolling');
    expect(windowState(programs[1], TODAY)).toBe('closed');
    expect(windowState(programs[1], '2026-11-20')).toBe('open');
  });

  it('flags evidence ten to twelve months old as about to stop counting', () => {
    const evidence = [
      { id: 'old', date: '2025-10-15' },
      { id: 'edge', date: '2025-11-20' },
      { id: 'fresh', date: '2026-06-01' },
      { id: 'gone', date: '2024-01-01' },
      // A certification counts whatever its issue date, so it is never listed.
      { id: 'held', date: '2025-10-15', sourceModule: 'certifications' },
    ];
    expect(expiringEvidence(evidence, { today: TODAY }).map((e) => e.id)).toEqual(['old', 'edge']);
  });

  it('counts statuses and recommends the next actions in words', () => {
    // A state from before the six is counted as the nearest one.
    expect(statusCounts(applications)).toMatchObject({ preparing: 1, accepted: 1, denied: 0 });
    const actions = recommendedActions({
      applications,
      programs,
      evidence: [{ id: 'e', verificationStatus: 'unverified' }],
      readinessById: { p1: { missing: [{ id: 'talks', label: 'Talks', shortfall: 2 }] } },
      today: TODAY,
    });
    expect(actions).toEqual([
      'Example Program: 2 more talks needed.',
      'Example Program: attach evidence from the Evidence tab.',
      'Example Program: submission closes in 17 days.',
      '1 evidence item still unverified.',
    ]);
  });
});

describe('export and relevance', () => {
  it('carries the application, the program outline and only the attached evidence', () => {
    const out = applicationExport(
      { id: 'a1', programId: 'p1', evidenceIds: ['e1'] },
      { id: 'p1', name: 'Example Program', provider: 'Microsoft', requirements: [], secret: 'no' },
      [{ id: 'e1' }, { id: 'e2' }]
    );
    expect(out.evidence).toEqual([{ id: 'e1' }]);
    expect(out.program).toEqual({
      id: 'p1',
      name: 'Example Program',
      provider: 'Microsoft',
      requirements: [],
    });
    expect(out.exportedAt).toMatch(/^\d{4}-/);
  });

  it('treats evidence naming no program as relevant to every program', () => {
    expect(evidenceRelevant({ programIds: [] }, 'p1')).toBe(true);
    expect(evidenceRelevant({ programIds: ['p2'] }, 'p1')).toBe(false);
  });

  it('counts evidence filed under the parent program for the program additional to it', () => {
    expect(evidenceRelevant({ programIds: ['base'] }, 'child', 'base')).toBe(true);
    expect(evidenceRelevant({ programIds: ['other'] }, 'child', 'base')).toBe(false);
    expect(evidenceRelevant({ programIds: ['base'] }, 'child')).toBe(false);
  });
});

// The API's `evidenceCountsToward` and `isUnfiled`
// (functions/src/lib/ambassador/readiness.js) are the rule. These are the
// same cases the API's own test runs, written out here so this file does not
// depend on which version of the server code sits beside it: the website is
// merged, and tested, before the server that carries the newer rule. A case
// changed on one side must be changed on the other.
describe('evidenceCountsToward', () => {
  const reach = { id: 'reach', evidenceTypes: ['manual'] };
  const community = { id: 'community', evidenceTypes: ['manual', 'speaking'] };
  const anything = { id: 'any', evidenceTypes: [] };

  it.each([
    [
      'a hand-entered row naming nothing counts under no requirement, even one that lists manual',
      { sourceModule: 'manual' },
      reach,
      false,
    ],
    ['…nor under the others that list it', { sourceModule: 'manual' }, community, false],
    [
      '…nor under a requirement that accepts any source',
      { sourceModule: 'manual' },
      anything,
      false,
    ],
    [
      'a row from another Page naming nothing counts under each requirement that lists its source',
      { sourceModule: 'speaking' },
      community,
      true,
    ],
    [
      'a row of a source the requirement does not list does not count',
      { sourceModule: 'content' },
      community,
      false,
    ],
    [
      'a requirement listing no types accepts any source',
      { sourceModule: 'content' },
      anything,
      true,
    ],
    [
      'a manual row naming reach counts toward reach',
      { sourceModule: 'manual', requirementId: 'reach' },
      reach,
      true,
    ],
    [
      '…and toward no other requirement that lists manual',
      { sourceModule: 'manual', requirementId: 'reach' },
      community,
      false,
    ],
    [
      'naming never widens: a source the requirement does not list still does not count',
      { sourceModule: 'content', requirementId: 'reach' },
      reach,
      false,
    ],
    [
      'a name that matches nothing counts nowhere',
      { sourceModule: 'manual', requirementId: 'nope' },
      reach,
      false,
    ],
    [
      'an empty or non-text name means none',
      { sourceModule: 'manual', requirementId: '' },
      community,
      false,
    ],
    ['…including null', { sourceModule: 'manual', requirementId: null }, community, false],
    [
      'spaces around a name are not part of it',
      { sourceModule: 'manual', requirementId: ' reach ' },
      reach,
      true,
    ],
    ['…and only spaces is no name', { sourceModule: 'manual', requirementId: '  ' }, reach, false],
    [
      'a row an import stored under manual is not hand-entered, and counts as before',
      { sourceModule: 'manual', sourceId: 'audience:2026-05' },
      community,
      true,
    ],
  ])('%s', (_label, item, requirement, expected) => {
    expect(evidenceCountsToward(item, requirement)).toBe(expected);
  });

  it('in a program scored in credits, a hand-entered row naming nothing counts toward every threshold that takes it', () => {
    expect(evidenceCountsToward({ sourceModule: 'manual' }, reach, 'credits')).toBe(true);
    expect(evidenceCountsToward({ sourceModule: 'manual' }, anything, 'credits')).toBe(true);
    // One running total: a named requirement does not narrow the row there.
    expect(
      evidenceCountsToward({ sourceModule: 'manual', requirementId: 'reach' }, community, 'credits')
    ).toBe(true);
  });

  it('tolerates a requirement without a type list', () => {
    expect(evidenceCountsToward({ sourceModule: 'content' }, { id: 'x' })).toBe(true);
  });
});

describe('isUnfiled', () => {
  it('is a hand-entered row that names no requirement, in a program that counts items', () => {
    expect(isUnfiled({ sourceModule: 'manual' })).toBe(true);
    expect(isUnfiled({ sourceModule: 'manual', requirementId: '' })).toBe(true);
    expect(isUnfiled({ sourceModule: 'manual', requirementId: 'reach' })).toBe(false);
    expect(isUnfiled({ sourceModule: 'speaking' })).toBe(false);
    expect(isUnfiled({ sourceModule: 'manual', sourceId: 'audience:2026-05' })).toBe(false);
  });

  it('is never true in a program scored in credits', () => {
    expect(isUnfiled({ sourceModule: 'manual' }, 'credits')).toBe(false);
  });

  it('reads the unit from the program', () => {
    expect(readinessUnit({ scoring: { unit: 'credits' } })).toBe('credits');
    expect(readinessUnit({ scoring: { unit: 'points' } })).toBe('items');
    expect(readinessUnit(undefined)).toBe('items');
  });
});

describe('additional programs (owner request 2026-10-05)', () => {
  const base = { id: 'base', name: 'Base Program', order: 2, membershipStatus: 'working' };
  const child = { id: 'child', name: 'Child Role', order: 3, parentProgramId: 'base' };
  const other = { id: 'other', name: 'Example Program', order: 1 };

  it('programGate is shut until the parent membership is Active, and names the parent', () => {
    expect(UNLOCKING_MEMBERSHIPS).toEqual(['active', 'renewal_due']);
    const byId = programById([other, base, child]);
    expect(programGate(other, byId)).toEqual({ gated: false, unlocked: true, parent: null });
    expect(programGate(child, byId)).toEqual({
      gated: true,
      unlocked: false,
      parent: { id: 'base', name: 'Base Program', membershipStatus: 'none' },
    });
    expect(
      programGate(child, programById([other, { ...base, membershipStatus: 'active' }, child]))
    ).toMatchObject({ unlocked: true });
    // What the server worked out wins over the stored word, and Renewal due is still held.
    const due = { ...base, membershipStatus: 'none', membership: { state: 'renewal_due' } };
    expect(programGate(child, programById([other, due, child]))).toMatchObject({
      unlocked: true,
      parent: { membershipStatus: 'renewal_due' },
    });
    const lapsed = { ...base, membershipStatus: 'active', membership: { state: 'expired' } };
    expect(programGate(child, programById([other, lapsed, child])).unlocked).toBe(false);
    // A parent that is gone keeps the gate shut rather than opening it.
    expect(programGate(child, programById([other, child]))).toMatchObject({
      unlocked: false,
      parent: { id: 'base', name: null, membershipStatus: 'none' },
    });
  });

  it('lists the programs in play: top level, each followed by the children its membership opened', () => {
    expect(programsInPlay([child, base, other]).map((p) => p.id)).toEqual(['base', 'other']);
    const active = { ...base, membershipStatus: 'active' };
    expect(programsInPlay([child, active, other]).map((p) => p.id)).toEqual([
      'base',
      'child',
      'other',
    ]);
    expect(childProgramsOf([child, base, other], 'base')).toEqual([child]);
    expect(childProgramsOf([child, base, other], 'other')).toEqual([]);
  });

  it('shows a program whose parent is itself parented at top level rather than hiding it (#881 review)', () => {
    // A chain the API did not catch in a race: child → base → other. Nothing vanishes.
    const chained = { ...base, parentProgramId: 'other', membershipStatus: 'active' };
    const activeOther = { ...other, membershipStatus: 'active' };
    expect(
      programsInPlay([child, chained, activeOther])
        .map((p) => p.id)
        .sort()
    ).toEqual(['base', 'child', 'other']);
    // The same chain with the root membership inactive: the middle program
    // has a parent and children, so it is promoted too — nothing hidden.
    expect(
      programsInPlay([child, chained, other])
        .map((p) => p.id)
        .sort()
    ).toEqual(['base', 'child', 'other']);
    // A two-program cycle: both at top level.
    const a = { id: 'a', name: 'A', parentProgramId: 'b', membershipStatus: 'active' };
    const b = { id: 'b', name: 'B', parentProgramId: 'a', membershipStatus: 'active' };
    expect(
      programsInPlay([a, b])
        .map((p) => p.id)
        .sort()
    ).toEqual(['a', 'b']);
  });

  it('carries parentProgramId through the program form both ways, empty as null', () => {
    expect(programForm({ name: 'X', parentProgramId: 'base' }).parentProgramId).toBe('base');
    expect(programForm({ name: 'X' }).parentProgramId).toBe('');
    expect(
      programPayload(programForm({ name: 'X', parentProgramId: 'base' })).value.parentProgramId
    ).toBe('base');
    expect(programPayload(programForm({ name: 'X' })).value.parentProgramId).toBeNull();
  });
});

describe('program form', () => {
  it('round-trips a program through the form and refuses a missing name or label', () => {
    const form = programForm({
      name: 'Example Program',
      eligibility: ['A', 'B'],
      requirements: [
        {
          id: 'talks',
          label: 'Talks',
          evidenceTypes: ['speaking', 'bogus'],
          minCount: '2',
          weight: 3,
        },
      ],
      applicationWindow: { opens: '2026-01-01' },
    });
    expect(form.eligibility).toBe('A\nB');
    const payload = programPayload(form).value;
    expect(payload).toMatchObject({
      name: 'Example Program',
      eligibility: ['A', 'B'],
      applicationWindow: { opens: '2026-01-01', closes: null, note: '' },
      requirements: [
        { id: 'talks', label: 'Talks', evidenceTypes: ['speaking'], minCount: 2, weight: 3 },
      ],
    });
    expect(programPayload({ ...form, name: ' ' }).error).toMatch(/name/);
    expect(programPayload({ ...form, requirements: [{ label: '' }] }).error).toMatch(
      /Requirement 1/
    );
    expect(programPayload({ ...form, applicationUrl: 'program.example.com' }).error).toMatch(
      /http/
    );
  });
});

describe('membership status (owner request 2026-10-05)', () => {
  it('is five program states with none first, and is never part of the program form', () => {
    expect(MEMBERSHIP_STATUSES).toEqual(['none', 'active', 'renewal_due', 'expired', 'denied']);
    expect(MEMBERSHIP_STATUS.renewal_due.label).toBe('Renewal due');
    expect(membershipOf({ membership: { state: 'expired' }, membershipStatus: 'active' })).toBe(
      'expired'
    );
    // A word from before the states were worked out reads as not a member.
    expect(membershipOf({ membershipStatus: 'working' })).toBe('none');
    expect(isHeld({ membership: { state: 'renewal_due' } })).toBe(true);
    expect(isHeld({ membership: { state: 'expired' } })).toBe(false);
    // The platform works the state out, so the form neither shows nor sends it.
    expect(programForm({ name: 'X', membershipStatus: 'active' })).not.toHaveProperty(
      'membershipStatus'
    );
    const payload = programPayload({ ...programForm({ name: 'X' }), membershipStatus: 'denied' });
    expect(payload.value).not.toHaveProperty('membershipStatus');
  });

  it('latestApplicationFor picks the most recently updated application of a program', () => {
    const apps = [
      { id: 'a', programId: 'p1', status: 'interested', updatedAt: '2026-09-01T00:00:00Z' },
      { id: 'b', programId: 'p1', status: 'denied', updatedAt: '2026-10-01T00:00:00Z' },
      { id: 'c', programId: 'p2', status: 'active', updatedAt: '2026-10-02T00:00:00Z' },
    ];
    expect(latestApplicationFor(apps, 'p1')?.id).toBe('b');
    expect(latestApplicationFor(apps, 'p3')).toBeNull();
    expect(latestApplicationFor(undefined, 'p1')).toBeNull();
  });
});

describe('upkeep: a held membership’s activity requirement (2026-10-11)', () => {
  it('names the calendar quarter or year a day falls in, and the one before', () => {
    expect(upkeepWindow('2026-10-11', 'quarter')).toEqual({
      start: '2026-10-01',
      end: '2026-12-31',
      label: 'Q4 2026',
    });
    expect(upkeepWindow('2026-10-11', 'quarter', -1)).toEqual({
      start: '2026-07-01',
      end: '2026-09-30',
      label: 'Q3 2026',
    });
    expect(upkeepWindow('2026-01-15', 'quarter', -1).label).toBe('Q4 2025');
    expect(upkeepWindow('2024-02-10', 'quarter').end).toBe('2024-03-31');
    expect(upkeepWindow('2026-10-11', 'year', -1)).toEqual({
      start: '2025-01-01',
      end: '2025-12-31',
      label: '2025',
    });
  });

  it('counts only evidence filed under the program, of its types, in each period', () => {
    const program = {
      id: 'quarterly',
      upkeep: { period: 'quarter', minCount: 2, evidenceTypes: ['content'], note: 'Log it.' },
    };
    const evidence = [
      { id: 'a', programIds: ['quarterly'], sourceModule: 'content', date: '2026-10-02' },
      { id: 'b', programIds: ['quarterly', 'other'], sourceModule: 'content', date: '2026-11-20' },
      { id: 'c', programIds: ['quarterly'], sourceModule: 'content', date: '2026-09-30' },
      // General evidence says nothing about this program.
      { id: 'd', programIds: [], sourceModule: 'content', date: '2026-10-05' },
      {
        id: 'e',
        programIds: ['quarterly'],
        sourceModule: 'content',
        date: '2026-10-06',
        softDeletedAt: 'x',
      },
      { id: 'f', programIds: ['quarterly'], sourceModule: 'speaking', date: '2026-10-07' },
      { id: 'g', programIds: ['other'], sourceModule: 'content', date: '2026-10-08' },
    ];
    expect(upkeepProgress(program, evidence, '2026-10-11')).toEqual({
      period: 'quarter',
      minCount: 2,
      note: 'Log it.',
      current: {
        start: '2026-10-01',
        end: '2026-12-31',
        label: 'Q4 2026',
        count: 2,
        met: true,
        daysLeft: 81,
      },
      previous: { start: '2026-07-01', end: '2026-09-30', label: 'Q3 2026', count: 1, met: false },
    });
    // No types means any source.
    const anySource = { ...program, upkeep: { ...program.upkeep, evidenceTypes: [] } };
    expect(upkeepProgress(anySource, evidence, '2026-10-11').current.count).toBe(3);
    expect(upkeepProgress({ id: 'other' }, evidence, '2026-10-11')).toBeNull();
  });

  it('round-trips the tracker and the rule through the form, and refuses a bad one', () => {
    const form = programForm({
      name: 'Example Program',
      contributionTrackerUrl: 'https://example.com/tracker',
      upkeep: { period: 'quarter', minCount: 2, evidenceTypes: ['content'], note: 'Log it.' },
    });
    expect(programPayload(form).value).toMatchObject({
      contributionTrackerUrl: 'https://example.com/tracker',
      upkeep: { period: 'quarter', minCount: 2, evidenceTypes: ['content'], note: 'Log it.' },
    });
    const none = programPayload(programForm({ name: 'X' })).value;
    expect(none.upkeep).toBeNull();
    expect(none.contributionTrackerUrl).toBeNull();
    expect(programPayload({ ...form, contributionTrackerUrl: 'example.com' }).error).toMatch(
      /Contribution tracker URL/
    );
    expect(programPayload({ ...form, upkeep: { ...form.upkeep, minCount: '0' } }).error).toMatch(
      /at least 1 item each period/
    );
  });
});

describe('the date scope sent to readiness', () => {
  it('keeps a quarterly program’s counts inside the current quarter', () => {
    const program = {
      id: 'quarterly',
      upkeep: { period: 'quarter' },
      requirements: [
        {
          id: 'quarterly-content',
          label: 'Contributions',
          minCount: 2,
          weight: 1,
          evidenceTypes: [],
        },
      ],
    };
    const period = readinessPeriodFor(program, null, '2026-10-27');
    const readiness = computeReadiness(
      program,
      [
        { id: 'old', date: '2026-09-30', sourceModule: 'content' },
        { id: 'current', date: '2026-10-01', sourceModule: 'content' },
      ],
      { period: parsePeriod(period) }
    );
    expect(period).toBe('2026-10-01..2026-12-31');
    expect(readiness.requirements[0]).toMatchObject({ count: 1, met: false });
  });

  it('uses saved application dates before the recurring program period', () => {
    const application = { qualificationPeriod: { start: '2025-07-01', end: '2026-06-30' } };
    expect(readinessPeriodFor({ upkeep: { period: 'quarter' } }, application, TODAY)).toBe(
      '2025-07-01..2026-06-30'
    );
    expect(readinessPeriodFor({}, { qualificationPeriod: { start: '2026-01-01' } })).toBe(
      '2026-01-01..'
    );
    expect(readinessPeriodFor({ upkeep: { period: 'year' } }, null, TODAY)).toBe(
      '2026-01-01..2026-12-31'
    );
    expect(readinessPeriodFor({})).toBe('');
  });
});
