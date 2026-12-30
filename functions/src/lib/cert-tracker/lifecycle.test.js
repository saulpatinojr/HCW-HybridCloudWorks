/**
 * The Cert Tracker's status lifecycle (#2436, T2b; design "Status
 * lifecycle"). Placeholder data only.
 */
import { describe, expect, it } from 'vitest';
import { checkStatus } from './fields.js';
import { ACTION_STATUSES, SAVE_TRANSITIONS, START_STATUSES, STATUSES } from './lists.js';

const ok = (from, to, examDate = '2027-01-15') => () => checkStatus({ from, to, kind: 'earn', examDate });

describe('the status lifecycle on an ordinary save', () => {
  const allowed = Object.entries(SAVE_TRANSITIONS).flatMap(([from, tos]) => tos.map((to) => [from, to]));

  it.each(allowed)('lets %s move to %s', (from, to) => {
    expect(ok(from, to)).not.toThrow();
  });

  const refused = STATUSES.flatMap((from) =>
    STATUSES.filter((to) => to !== from && !SAVE_TRANSITIONS[from].includes(to)).map((to) => [from, to])
  );

  it.each(refused)('refuses %s to %s', (from, to) => {
    expect(ok(from, to)).toThrow();
  });

  it.each(STATUSES.filter((s) => s !== 'scheduled'))('lets %s stay as it is', (status) => {
    expect(ok(status, status, null)).not.toThrow();
  });

  it.each(Object.keys(ACTION_STATUSES))('sets %s only through its action', (status) => {
    expect(ok('scheduled', status)).toThrow(new RegExp(ACTION_STATUSES[status]));
  });

  it('needs the exam day to be scheduled', () => {
    expect(ok('studying', 'scheduled', null)).toThrow(/exam day/);
  });

  it('says a passed record is closed', () => {
    expect(ok('passed', 'studying')).toThrow(/closed/);
  });
});

describe('the status of a new record', () => {
  it.each(START_STATUSES)('may start as %s', (status) => {
    expect(ok(null, status)).not.toThrow();
  });

  it.each(STATUSES.filter((s) => !START_STATUSES.includes(s)))('may not start as %s', (status) => {
    expect(ok(null, status)).toThrow();
  });
});
