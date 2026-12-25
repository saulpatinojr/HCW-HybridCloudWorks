import { describe, expect, it } from 'vitest';
import { deadlineNote } from './deadlineNote';

const program = (closes) => ({
  id: 'program-example',
  name: 'Example Program',
  applicationWindow: { opens: null, closes, note: '' },
});
const application = (extra = {}) => ({
  id: 'a1',
  status: 'interested',
  submissionDeadline: null,
  ...extra,
});

describe('the line under the Submission deadline box', () => {
  it('says the date is the program’s while the server says it follows and the box was not touched', () => {
    const a = application({ submissionDeadline: '2027-03-31', deadlineFollowsProgram: true });
    expect(deadlineNote(a, program('2027-03-31'), '2027-03-31')).toEqual({
      kind: 'follows',
      closes: '2027-03-31',
    });
    // A program with no closing date yet: the box is empty and still the program's to fill.
    expect(deadlineNote(application({ deadlineFollowsProgram: true }), program(null), '')).toEqual({
      kind: 'follows',
      closes: '',
    });
  });

  it('shows the program’s date when the box holds another, typed now or stored', () => {
    const follows = application({ submissionDeadline: '2027-03-31', deadlineFollowsProgram: true });
    expect(deadlineNote(follows, program('2027-03-31'), '2027-04-15')).toEqual({
      kind: 'differs',
      closes: '2027-03-31',
    });
    const own = application({ submissionDeadline: '2027-04-15', deadlineFollowsProgram: false });
    expect(deadlineNote(own, program('2027-03-31'), '2027-04-15')?.kind).toBe('differs');
  });

  it('works against a server that does not say whether the date follows', () => {
    // The copy taken when the application started, and a program corrected since.
    expect(
      deadlineNote(
        application({ submissionDeadline: '2026-07-31' }),
        program('2027-07-31'),
        '2026-07-31'
      )
    ).toEqual({
      kind: 'differs',
      closes: '2027-07-31',
    });
    // Started before the program had a date.
    expect(deadlineNote(application(), program('2027-07-31'), '')?.kind).toBe('differs');
    // The copy still agrees: nothing to say.
    expect(
      deadlineNote(
        application({ submissionDeadline: '2027-07-31' }),
        program('2027-07-31'),
        '2027-07-31'
      )
    ).toBeNull();
  });

  it('says nothing for an application that is not open, or with no program', () => {
    for (const status of ['submitted', 'accepted', 'denied']) {
      expect(
        deadlineNote(
          application({ status, submissionDeadline: '2026-07-31' }),
          program('2027-07-31'),
          '2026-07-31'
        )
      ).toBeNull();
    }
    expect(deadlineNote(application(), null, '')).toBeNull();
    expect(deadlineNote(application(), program(null), '')).toBeNull();
  });
});
