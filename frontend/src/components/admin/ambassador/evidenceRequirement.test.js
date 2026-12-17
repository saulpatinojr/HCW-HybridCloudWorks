/**
 * The requirement a hand-entered evidence row is filed under: which rows
 * need one, which requirements are offered, and when the pick is sent. The
 * programs here are made up.
 */
import { describe, expect, it } from 'vitest';
import {
  REQUIREMENT_REQUIRED,
  isHandEntered,
  requirementChange,
  requirementChoices,
  requirementError,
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

describe('when a pick is needed', () => {
  const choices = requirementChoices(PROGRAMS, ['program-example']);
  const manual = (requirementId) => ({ sourceModule: 'manual', requirementId });

  it('is needed for a hand-entered row with none picked, or one picked that is not offered', () => {
    expect(requirementError(manual(''), choices, false)).toBe(REQUIREMENT_REQUIRED);
    expect(requirementError(manual('talks'), choices, false)).toBe(REQUIREMENT_REQUIRED);
  });

  it('is met by a requirement that is offered', () => {
    expect(requirementError(manual('community'), choices, false)).toBe('');
  });

  it('is not asked of an imported row, of a row with another source, or when there is nothing to pick', () => {
    expect(requirementError(manual(''), choices, true)).toBe('');
    expect(requirementError({ sourceModule: 'speaking', requirementId: '' }, choices, false)).toBe(
      ''
    );
    expect(requirementError(manual(''), [], false)).toBe('');
  });
});

describe('what a save sends', () => {
  it('sends the requirement only when it was changed', () => {
    const form = { sourceModule: 'manual', requirementId: 'community' };
    expect(requirementChange(form, undefined, false)).toEqual({ requirementId: 'community' });
    expect(requirementChange(form, 'any', false)).toEqual({ requirementId: 'community' });
    expect(requirementChange(form, 'community', false)).toEqual({});
  });

  it('sends nothing for an imported row or a row with another source', () => {
    expect(requirementChange({ sourceModule: 'manual', requirementId: 'x' }, '', true)).toEqual({});
    expect(requirementChange({ sourceModule: 'speaking', requirementId: 'x' }, '', false)).toEqual(
      {}
    );
  });
});
