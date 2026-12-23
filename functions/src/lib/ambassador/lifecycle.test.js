/**
 * lifecycle.js: an application's state and a program's state, worked out
 * from the records. Made-up programs only.
 */
import { describe, expect, it } from 'vitest';
import {
  applicationView,
  completion,
  newCycleGate,
  openStateFor,
  programState,
  programsWithState,
  storedState,
} from './lifecycle.js';

const TODAY = '2026-12-23';
const question = (id, kind = 'text') => ({ id, prompt: id, kind });
const PROGRAM = Object.freeze({
  id: 'program-example',
  name: 'Example Program',
  requirements: [
    { id: 'talks', label: 'Talks', minCount: 1, weight: 1, evidenceTypes: ['speaking'] },
    { id: 'writing', label: 'Writing', minCount: 1, weight: 1, evidenceTypes: ['content'] },
  ],
  applicationQuestions: [question('q1'), question('q2'), question('q3'), question('q4', 'links')],
});
const evidence = (id, sourceModule) => ({
  id,
  docType: 'evidence',
  title: id,
  date: '2026-11-01',
  sourceModule,
  sourceId: `source-${id}`,
  programIds: ['program-example'],
});
const open = (extra = {}) => ({ id: 'a', programId: PROGRAM.id, stateModel: 2, status: 'interested', ...extra });
const accepted = (extra = {}) => open({ status: 'accepted', startDate: '2026-01-01', ...extra });

describe('the completion percentage', () => {
  it('averages the readiness score and the share of questions answered', () => {
    const application = open({
      responses: [
        { questionId: 'q1', text: 'An answer' },
        // A links answer counts once one row has a URL.
        { questionId: 'q4', text: JSON.stringify([{ network: 'Site', url: '' }]) },
      ],
    });
    expect(completion(PROGRAM, application, [evidence('t', 'speaking')], { today: TODAY })).toEqual({
      percent: 38,
      evidence: 50,
      answers: 25,
      answered: 1,
      questions: 4,
    });
  });

  it('scores a program with no questions on evidence alone, and one with neither as 0', () => {
    const noQuestions = { ...PROGRAM, applicationQuestions: [] };
    expect(completion(noQuestions, open(), [evidence('t', 'speaking')], { today: TODAY })).toMatchObject({
      percent: 50,
      answers: null,
    });
    expect(completion({ id: 'bare' }, open(), [], { today: TODAY })).toMatchObject({
      percent: 0,
      evidence: null,
      answers: null,
    });
  });

  it('means Preparing from 25 and Ready from 90', () => {
    expect([0, 24, 25, 89, 90, 100].map(openStateFor)).toEqual([
      'interested',
      'interested',
      'preparing',
      'preparing',
      'ready',
      'ready',
    ]);
  });

  it('sets the state of an open application, and has no say over a submitted or decided one', () => {
    const rows = [evidence('t', 'speaking')];
    const view = (application) =>
      applicationView(application, { program: PROGRAM, evidence: rows, today: TODAY });
    expect(view(open())).toMatchObject({
      status: 'preparing',
      lifecycle: { mode: 'application', frozen: false, completion: { percent: 25 }, moves: ['submitted'] },
    });
    expect(view(open({ status: 'submitted', submittedAt: '2026-12-01T10:00:00.000Z' }))).toMatchObject({
      status: 'submitted',
      lifecycle: { frozen: true, completion: null, submittedAt: '2026-12-01T10:00:00.000Z' },
    });
    expect(view(accepted())).toMatchObject({
      status: 'accepted',
      lifecycle: { mode: 'profile', completion: null, moves: [], corrections: ['submitted', 'denied'] },
    });
  });
});

describe('the program state', () => {
  const stateOf = (application, today = TODAY) =>
    programState({ program: PROGRAM, application, today });

  it('is Not a member until an application is Accepted', () => {
    expect(programState({ program: PROGRAM, application: null, today: TODAY }).state).toBe('none');
    expect(stateOf(open()).state).toBe('none');
    expect(stateOf(open({ status: 'submitted' })).state).toBe('none');
    expect(stateOf(accepted({ expirationDate: '2027-12-31' }))).toMatchObject({
      state: 'active',
      startDate: '2026-01-01',
      endDate: '2027-12-31',
      needsDates: false,
    });
  });

  it('is Renewal due from 60 days before the end date, and Expired from the day after it', () => {
    const until = (end) => accepted({ expirationDate: end });
    expect(stateOf(until('2027-02-22')).state).toBe('active'); // 61 days
    expect(stateOf(until('2027-02-21'))).toMatchObject({ state: 'renewal_due', daysLeft: 60 });
    expect(stateOf(until('2026-12-23'))).toMatchObject({ state: 'renewal_due', daysLeft: 0 });
    expect(stateOf(until('2026-12-22'))).toMatchObject({ state: 'expired', daysLeft: -1 });
  });

  it('counts from the renewal date when there is one', () => {
    const application = accepted({ expirationDate: '2027-12-31', renewalDate: '2027-01-15' });
    expect(stateOf(application)).toMatchObject({ state: 'renewal_due', due: '2027-01-15', daysLeft: 23 });
    expect(stateOf(application, '2027-01-16').state).toBe('expired');
  });

  it('stays Renewal due past the date while a new application is Submitted, and expires when none is', () => {
    const standing = { state: 'accepted', startDate: '2026-01-01', expirationDate: '2026-12-01' };
    expect(stateOf(open({ status: 'submitted', standing })).state).toBe('renewal_due');
    expect(stateOf(open({ standing })).state).toBe('expired');
    // Before the date, a new application under way changes nothing about the membership.
    expect(stateOf(open({ standing: { ...standing, expirationDate: '2027-06-30' } })).state).toBe('active');
  });

  it('is Active with no dates to count from, and says the dates are missing', () => {
    expect(stateOf(open({ status: 'accepted' }))).toMatchObject({ state: 'active', needsDates: true });
  });

  it('keeps a running membership when its renewal is refused, until its own date has passed', () => {
    const standing = { state: 'accepted', startDate: '2026-01-01', expirationDate: '2027-06-01' };
    const refused = open({ status: 'denied', expirationDate: '2027-03-01', standing });
    expect(stateOf(refused)).toMatchObject({ state: 'active', endDate: '2027-06-01' });
    // Once the accepted cycle has ended, the refusal is what stands.
    expect(stateOf(refused, '2027-06-02')).toMatchObject({ state: 'none' });
    expect(stateOf({ ...refused, expirationDate: '2027-09-01' }, '2027-06-02').state).toBe('denied');
  });

  it('is Denied until the end date, when the window opens again', () => {
    const denied = (end) => open({ status: 'denied', expirationDate: end });
    expect(stateOf(denied('2027-03-01'))).toMatchObject({ state: 'denied', opens: '2027-03-01' });
    expect(stateOf(denied('2026-12-23')).state).toBe('none');
    expect(stateOf(denied(null))).toMatchObject({ state: 'denied', needsDates: true });
    expect(newCycleGate(denied('2027-03-01'), 'denied', TODAY)).toEqual({ allowed: false, opens: '2027-03-01' });
    expect(newCycleGate(denied('2026-12-23'), 'denied', TODAY).allowed).toBe(true);
    expect(newCycleGate(denied(null), 'denied', TODAY)).toEqual({ allowed: false, opens: null });
  });
});

describe('records from before these states', () => {
  it('reads the membership that was set by hand: Active as Accepted, Denied as Denied', () => {
    const held = { ...PROGRAM, membershipStatus: 'active' };
    expect(storedState({ status: 'active' }, held)).toBe('accepted');
    expect(storedState({ status: 'preparing' }, held)).toBe('accepted');
    // The application's own earlier status counts too: nothing that was held reads as open.
    for (const status of ['accepted', 'active', 'renewal_due', 'renewed']) {
      expect(storedState({ status }, { ...PROGRAM, membershipStatus: 'none' })).toBe('accepted');
    }
    expect(storedState({ status: 'expired' }, PROGRAM)).toBe('open');
    expect(storedState({ status: 'under_review' }, PROGRAM)).toBe('submitted');
    expect(storedState({ status: 'withdrawn' }, PROGRAM)).toBe('open');
    expect(storedState({ status: 'denied' }, PROGRAM)).toBe('denied');
    // A record in the current shape no longer reads the program.
    expect(storedState(open(), held)).toBe('open');
  });

  it('keeps reading it after the program is answered with its worked-out state', () => {
    const held = { ...PROGRAM, membershipStatus: 'active' };
    const old = { id: 'a', programId: PROGRAM.id, status: 'active', expirationDate: '2026-12-01' };
    const [answered] = programsWithState([held], [old], TODAY);
    expect(answered).toMatchObject({ membershipStatus: 'expired', legacyMembership: 'active' });
    expect(storedState(old, answered)).toBe('accepted');
    // Answered a second time, the worked-out state is never read back as the old word.
    const [bare] = programsWithState([PROGRAM], [], TODAY);
    const [again] = programsWithState([{ ...bare, membershipStatus: 'active' }], [], TODAY);
    expect(again.membershipStatus).toBe('none');
    // With no application at all, the membership set by hand still reads as held.
    expect(programsWithState([held], [], TODAY)[0].membershipStatus).toBe('active');
  });
});
