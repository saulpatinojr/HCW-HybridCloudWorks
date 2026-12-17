/**
 * The requirement a hand-entered evidence row is filed under: which rows
 * need one, which requirements are offered, and when the pick is sent. The
 * programs here are made up.
 */
import { describe, expect, it } from 'vitest';
import {
  REQUIREMENT_REQUIRED,
  formRequirementId,
  guidePrefill,
  hasPickNotOffered,
  isHandEntered,
  requirementChange,
  requirementChoices,
  requirementError,
  requirementState,
} from './evidenceRequirement';

const requirement = (id, label, evidenceTypes) => ({ id, label, evidenceTypes, minCount: 1 });

const PROGRAMS = [
  {
    id: 'program-example',
    name: 'Example Program',
    requirements: [
      requirement('talks', 'Talks', ['speaking']),
      requirement('community', 'Community work', ['manual']),
      requirement('any', 'Anything else', []),
    ],
  },
  {
    id: 'program-second',
    name: 'Second Program',
    requirements: [requirement('community', 'Community work', ['manual', 'content'])],
  },
  {
    id: 'program-child',
    name: 'Example Role',
    parentProgramId: 'program-example',
    requirements: [requirement('mentoring', 'Mentoring', ['manual'])],
  },
  {
    id: 'program-off',
    name: 'Switched Off Program',
    enabled: false,
    requirements: [requirement('labs', 'Labs', ['manual'])],
  },
];

const values = (choices) => choices.map((choice) => choice.value);

describe('which rows are hand-entered', () => {
  it('is a row whose source is manual and that no import made', () => {
    expect(isHandEntered({ sourceModule: 'manual' }, false)).toBe(true);
    expect(isHandEntered({ sourceModule: 'manual' }, true)).toBe(false);
    expect(isHandEntered({ sourceModule: 'speaking' }, false)).toBe(false);
  });
});

describe('the requirements offered', () => {
  it('are those of the ticked program that take hand-entered evidence, and of a program additional to it', () => {
    const choices = requirementChoices(PROGRAMS, ['program-example']);
    expect(values(choices)).toEqual(['community', 'any', 'mentoring']);
    expect(choices[0].label).toBe('Community work (Example Program)');
    expect(choices[2].label).toBe('Mentoring (Example Role)');
  });

  it('name every program that shares a requirement id, as one choice', () => {
    const choices = requirementChoices(PROGRAMS, ['program-example', 'program-second']);
    expect(choices.find((choice) => choice.value === 'community').label).toBe(
      'Community work (Example Program, Second Program)'
    );
  });

  it('for a row that ticks no program are those of every program switched on', () => {
    expect(values(requirementChoices(PROGRAMS, []))).toEqual(['community', 'any', 'mentoring']);
  });

  it('include a switched-off program’s when that program is ticked by name', () => {
    expect(values(requirementChoices(PROGRAMS, ['program-off']))).toEqual(['labs']);
  });

  it('are none when no requirement of the program takes hand-entered evidence', () => {
    const only = [
      { id: 'p', name: 'P', requirements: [requirement('talks', 'Talks', ['speaking'])] },
    ];
    expect(requirementChoices(only, ['p'])).toEqual([]);
    expect(requirementChoices(undefined, undefined)).toEqual([]);
  });
});

const CREDITS = {
  id: 'program-credits',
  name: 'Credits Program',
  scoring: { unit: 'credits' },
  requirements: [
    requirement('tier-one', 'Tier one', ['manual']),
    requirement('tier-two', 'Tier two', ['manual']),
  ],
};
const WITH_CREDITS = [...PROGRAMS, CREDITS];
const manual = (overrides = {}) => ({
  sourceModule: 'manual',
  requirementId: '',
  programIds: ['program-example'],
  metrics: { credits: '' },
  ...overrides,
});

describe('a program scored in credits', () => {
  it('offers none of its requirements, alone or beside a program that counts items', () => {
    expect(requirementChoices(WITH_CREDITS, ['program-credits'])).toEqual([]);
    expect(
      values(requirementChoices(WITH_CREDITS, ['program-example', 'program-credits']))
    ).toEqual(['community', 'any', 'mentoring']);
  });

  it('asks for nothing when every program the row counts for is scored in credits', () => {
    const state = requirementState(
      manual({ programIds: ['program-credits'], metrics: { credits: '3' } }),
      WITH_CREDITS,
      false
    );
    expect(state.kind).toBe('credits-only');
    expect(requirementError(manual({ programIds: ['program-credits'] }), state)).toBe('');
  });

  it('makes the pick optional, and names the program, when the row carries credits it would count', () => {
    const form = manual({
      programIds: ['program-example', 'program-credits'],
      metrics: { credits: '2' },
    });
    const state = requirementState(form, WITH_CREDITS, false);
    expect(state).toMatchObject({ kind: 'optional', creditsPrograms: ['Credits Program'] });
    expect(requirementError(form, state)).toBe('');
  });

  it('does the same for a row that ticks no program, which the credits-scored program counts too', () => {
    const form = manual({ programIds: [], metrics: { credits: 1 } });
    expect(requirementState(form, WITH_CREDITS, false).kind).toBe('optional');
  });

  it('still requires a pick when the row carries no credits, because nothing can then be taken away', () => {
    const form = manual({ programIds: ['program-example', 'program-credits'] });
    const state = requirementState(form, WITH_CREDITS, false);
    expect(state.kind).toBe('required');
    expect(requirementError(form, state)).toBe(REQUIREMENT_REQUIRED);
  });
});

describe('when a pick is needed', () => {
  const state = (form, imported = false) => requirementState(form, PROGRAMS, imported);

  it('is needed for a hand-entered row with none picked, or one picked that is not offered', () => {
    expect(requirementError(manual(), state(manual()))).toBe(REQUIREMENT_REQUIRED);
    const wrong = manual({ requirementId: 'talks' });
    expect(requirementError(wrong, state(wrong))).toBe(REQUIREMENT_REQUIRED);
  });

  it('is met by a requirement that is offered', () => {
    const picked = manual({ requirementId: 'community' });
    expect(state(picked).kind).toBe('required');
    expect(requirementError(picked, state(picked))).toBe('');
  });

  it('is not asked of an imported row, of a row with another source, or when there is nothing to pick', () => {
    expect(state(manual(), true).kind).toBe('none');
    expect(state(manual({ sourceModule: 'speaking' })).kind).toBe('none');
    const only = [
      { id: 'p', name: 'P', requirements: [requirement('talks', 'Talks', ['speaking'])] },
    ];
    const none = requirementState(manual({ programIds: ['p'] }), only, false);
    expect(none.kind).toBe('nothing');
    expect(requirementError(manual({ programIds: ['p'] }), none)).toBe('');
    expect(requirementError(manual(), undefined)).toBe('');
  });
});

describe('what a save sends', () => {
  const required = (form) => requirementState(form, PROGRAMS, false);

  it('sends the requirement only when it was changed', () => {
    const form = manual({ requirementId: 'community' });
    expect(requirementChange(form, undefined, required(form))).toEqual({
      requirementId: 'community',
    });
    expect(requirementChange(form, 'any', required(form))).toEqual({ requirementId: 'community' });
    expect(requirementChange(form, 'community', required(form))).toEqual({});
  });

  it('sends nothing for an imported row or a row with another source', () => {
    const form = manual({ requirementId: 'community' });
    expect(requirementChange(form, '', requirementState(form, PROGRAMS, true))).toEqual({});
    const other = manual({ sourceModule: 'speaking', requirementId: 'community' });
    expect(requirementChange(other, '', required(other))).toEqual({});
    expect(requirementChange(form, '', undefined)).toEqual({});
  });

  it('never files a row for a program scored in credits, even when the form was opened with a requirement', () => {
    const form = manual({ programIds: ['program-credits'], requirementId: 'tier-one' });
    const state = requirementState(form, WITH_CREDITS, false);
    expect(state.kind).toBe('credits-only');
    expect(requirementChange(form, undefined, state)).toEqual({});
  });

  it('drops a pick made before the ticked programs changed to credits-scored ones only', () => {
    const picked = manual({ requirementId: 'community' });
    expect(requirementChange(picked, '', requirementState(picked, WITH_CREDITS, false))).toEqual({
      requirementId: 'community',
    });
    const moved = { ...picked, programIds: ['program-credits'] };
    expect(requirementChange(moved, '', requirementState(moved, WITH_CREDITS, false))).toEqual({});
  });

  it('drops a pick that is no longer one of the choices, which the pull-down shows as none', () => {
    const gone = manual({
      programIds: ['program-second', 'program-credits'],
      requirementId: 'mentoring',
      metrics: { credits: 2 },
    });
    const state = requirementState(gone, WITH_CREDITS, false);
    expect(state.kind).toBe('optional');
    expect(hasPickNotOffered(gone, state)).toBe(true);
    expect(requirementChange(gone, '', state)).toEqual({});
    // Replacing a stored value with a pick that is not offered clears the stored one.
    expect(requirementChange(gone, 'community', state)).toEqual({ requirementId: null });
  });

  it('leaves a stored requirement alone when the form was not touched, even one it cannot show', () => {
    const stored = manual({ programIds: ['program-credits'], requirementId: 'tier-one' });
    expect(
      requirementChange(stored, 'tier-one', requirementState(stored, WITH_CREDITS, false))
    ).toEqual({});
  });

  it('sends null when a pick is cleared where the form allows that', () => {
    const cleared = manual({
      programIds: ['program-example', 'program-credits'],
      metrics: { credits: 2 },
    });
    expect(
      requirementChange(cleared, 'community', requirementState(cleared, WITH_CREDITS, false))
    ).toEqual({ requirementId: null });
  });
});

describe('what the guide’s Add opens the form with', () => {
  it('is the source, the program and, for a hand-entered row, the requirement', () => {
    expect(guidePrefill(PROGRAMS[0], { id: 'community', addSource: 'manual' })).toEqual({
      sourceModule: 'manual',
      programIds: ['program-example'],
      requirementId: 'community',
    });
    expect(guidePrefill(PROGRAMS[0], { id: 'talks', addSource: 'speaking' })).toEqual({
      sourceModule: 'speaking',
      programIds: ['program-example'],
    });
  });

  it('never names a requirement of a program scored in credits', () => {
    expect(guidePrefill(CREDITS, { id: 'tier-one', addSource: 'manual' })).toEqual({
      sourceModule: 'manual',
      programIds: ['program-credits'],
    });
  });
});

describe('a requirement id two programs word differently', () => {
  it('shows each program’s own words in the one choice', () => {
    const programs = [
      { id: 'a', name: 'Program A', requirements: [requirement('share', 'Community work', [])] },
      { id: 'b', name: 'Program B', requirements: [requirement('share', 'Outreach', [])] },
    ];
    expect(requirementChoices(programs, ['a', 'b'])).toEqual([
      { value: 'share', label: 'Community work (Program A) / Outreach (Program B)' },
    ]);
  });
});

describe('the requirement a row opens with', () => {
  it('is its stored text, or none', () => {
    expect(formRequirementId({ requirementId: 'community' })).toBe('community');
    expect(formRequirementId({ requirementId: null })).toBe('');
    expect(formRequirementId(undefined)).toBe('');
  });
});
