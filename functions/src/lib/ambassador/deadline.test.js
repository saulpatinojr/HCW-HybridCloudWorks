/**
 * The day an open application has to be submitted by (deadline.js): the
 * program's closing date until the owner types their own.
 */
import { describe, expect, it } from 'vitest';
import {
  closingDate,
  deadlineAtSubmission,
  deadlineMarkFor,
  effectiveDeadline,
  followsProgram,
  startingDeadline,
} from './deadline.js';

const program = (closes) => ({
  id: 'program-example',
  name: 'Example Program',
  applicationWindow: { opens: null, closes, note: '' },
});
const application = (extra = {}) => ({
  id: 'app-1',
  programId: 'program-example',
  stateModel: 2,
  status: 'interested',
  submissionDeadline: null,
  ...extra,
});

describe('the deadline that applies today', () => {
  it('is the program’s closing date while the box is empty, also when the program got its date later', () => {
    // Started when the program named no date; the date was added afterwards.
    const started = application(startingDeadline(program(null)));
    expect(started).toMatchObject({ submissionDeadline: null, deadlineFromProgram: null });
    expect(effectiveDeadline(started, program('2027-03-31'))).toBe('2027-03-31');
    expect(followsProgram(started, program('2027-03-31'))).toBe(true);
  });

  it('moves with the program while the box still holds what the program wrote', () => {
    const started = application(startingDeadline(program('2027-03-31')));
    expect(effectiveDeadline(started, program('2027-03-31'))).toBe('2027-03-31');
    // The closing date is corrected on the program.
    expect(effectiveDeadline(started, program('2027-02-28'))).toBe('2027-02-28');
    // The program drops its date: there is no deadline to say.
    expect(effectiveDeadline(started, program(null))).toBeNull();
  });

  it('keeps a date the owner typed, whatever the program says later', () => {
    const typed = application({
      submissionDeadline: '2027-04-15',
      ...deadlineMarkFor('2027-04-15', program('2027-03-31')),
    });
    expect(typed.deadlineFromProgram).toBeNull();
    expect(effectiveDeadline(typed, program('2027-02-28'))).toBe('2027-04-15');
    expect(followsProgram(typed, program('2027-02-28'))).toBe(false);
  });

  it('keeps the date of a record from before the mark existed, and fills an empty one', () => {
    const older = application({ submissionDeadline: '2026-07-31' });
    expect('deadlineFromProgram' in older).toBe(false);
    expect(effectiveDeadline(older, program('2027-07-31'))).toBe('2026-07-31');
    expect(effectiveDeadline(application(), program('2027-07-31'))).toBe('2027-07-31');
  });

  it('follows from here when a record from before the mark holds the very date the program names', () => {
    const older = application({ submissionDeadline: '2027-07-31' });
    expect(followsProgram(older, program('2027-07-31'))).toBe(true);
    // A record written since always has the mark: null says the date is the owner's.
    const typed = application({ submissionDeadline: '2027-07-31', deadlineFromProgram: null });
    expect(followsProgram(typed, program('2027-07-31'))).toBe(false);
  });

  it('does not take up a closing date that is already past, and keeps one it already holds', () => {
    const today = '2026-12-25';
    // Started when the program had no date, or emptied: a window that closed is not this application's.
    expect(effectiveDeadline(application(), program('2026-10-31'), today)).toBeNull();
    expect(effectiveDeadline(application(), program('2026-12-25'), today)).toBe('2026-12-25');
    // It held the date and the day passed: still listed, overdue, as before.
    const held = application(startingDeadline(program('2026-10-31')));
    expect(effectiveDeadline(held, program('2026-10-31'), today)).toBe('2026-10-31');
    // The program moved to another day that is also past.
    expect(effectiveDeadline(held, program('2026-11-30'), today)).toBeNull();
  });

  it('follows only while the application is open', () => {
    for (const status of ['submitted', 'accepted', 'denied']) {
      const record = application({ status, ...startingDeadline(program('2027-03-31')) });
      expect(effectiveDeadline(record, program('2028-03-31'))).toBe('2027-03-31');
      expect(followsProgram(record, program('2028-03-31'))).toBe(false);
    }
  });

  it('leaves the stored date alone when the program is gone', () => {
    const started = application(startingDeadline(program('2027-03-31')));
    expect(effectiveDeadline(started, null)).toBe('2027-03-31');
    expect(effectiveDeadline(application(), null)).toBeNull();
  });

  it('reads a closing date only when it is a day in text', () => {
    expect(closingDate(program(''))).toBeNull();
    expect(closingDate({})).toBeNull();
    expect(closingDate(null)).toBeNull();
  });
});

describe('what a save writes beside a sent deadline', () => {
  it('clears the program’s mark for a date of the owner’s own', () => {
    expect(deadlineMarkFor('2027-04-15', program('2027-03-31'))).toEqual({ deadlineFromProgram: null });
  });

  it('hands the box back to the program for an empty one, or for the program’s own date', () => {
    expect(deadlineMarkFor(null, program('2027-03-31'))).toEqual({ deadlineFromProgram: null });
    expect(effectiveDeadline(application({ submissionDeadline: null, deadlineFromProgram: null }), program('2027-03-31'))).toBe(
      '2027-03-31'
    );
    expect(deadlineMarkFor('2027-03-31', program('2027-03-31'))).toEqual({
      deadlineFromProgram: '2027-03-31',
    });
  });
});

describe('the move to Submitted', () => {
  it('writes down the date that applied, and keeps the mark so a reopened application follows again', () => {
    const started = application(startingDeadline(program('2027-03-31')));
    expect(deadlineAtSubmission(started, program('2027-02-28'))).toEqual({
      submissionDeadline: '2027-02-28',
      deadlineFromProgram: '2027-02-28',
    });
  });

  it('writes no date when the only one on offer had already passed', () => {
    expect(deadlineAtSubmission(application(), program('2026-10-31'), '2026-12-25')).toEqual({
      submissionDeadline: null,
      deadlineFromProgram: null,
    });
  });

  it('writes nothing for an application with its own date', () => {
    const typed = application({ submissionDeadline: '2027-04-15', deadlineFromProgram: null });
    expect(deadlineAtSubmission(typed, program('2027-02-28'))).toEqual({});
  });
});
