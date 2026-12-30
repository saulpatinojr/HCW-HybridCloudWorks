/** What a pass and a fail send, and the "how I passed" outline (#2436, T4c). Every value is made up. */
import { describe, expect, it } from 'vitest';
import {
  CONFIDENTIALITY_LINE,
  canRecordResult,
  draftFor,
  failBody,
  failForm,
  passBody,
  passForm,
  passOutline,
  passSummary,
} from './resultModel';

const TODAY = '2026-03-10';

const item = (over = {}) => ({
  id: 'cert_tracker_1',
  name: 'Example Cloud Associate',
  examCode: 'EX-100',
  status: 'scheduled',
  dates: { examDate: '2026-03-09' },
  vouchers: [
    { id: 'v_1', label: 'Example voucher', status: 'used' },
    { id: 'v_2', label: '', status: 'live' },
  ],
  study: {
    domains: ['Example networking'],
    resources: [
      { label: 'Example course', url: 'https://learn.example.com/course' },
      { label: '', url: 'https://learn.example.com/no-label' },
    ],
    sparks: [
      { id: 's_2', day: '2026-03-02', text: 'SPARK-SENTINEL two', minutes: null },
      { id: 's_1', day: '2026-03-01', text: 'SPARK-SENTINEL one', minutes: 40 },
    ],
  },
  notes: 'NOTES-SENTINEL',
  ...over,
});

describe('a result', () => {
  it('is offered on a booked exam only', () => {
    expect(canRecordResult(item())).toBe(true);
    for (const status of ['holding', 'studying', 'failed', 'passed', 'expired-unused']) {
      expect(canRecordResult(item({ status })), status).toBe(false);
    }
  });

  it('starts from the booked day and the one live voucher, with every step ticked', () => {
    expect(passForm(item(), TODAY)).toMatchObject({
      examDate: '2026-03-09',
      voucherId: 'v_2',
      saveCertification: true,
      startRenewal: true,
    });
    // A booked day still to come cannot be the day it was sat.
    expect(failForm(item({ dates: { examDate: '2026-03-20' } }), TODAY).examDate).toBe(TODAY);
    // Two live vouchers: the owner says which.
    const live = [
      { id: 'v_1', status: 'live' },
      { id: 'v_2', status: 'live' },
    ];
    expect(passForm(item({ vouchers: live }), TODAY).voucherId).toBe('');
  });

  it('sends the days given, and null for each left empty', () => {
    const form = { ...passForm(item(), TODAY), renewalDate: '2026-09-09' };
    expect(passBody(form, '"e1"')).toEqual({
      etag: '"e1"',
      examDate: '2026-03-09',
      voucherId: 'v_2',
      saveCertification: true,
      startRenewal: true,
      expDate: null,
      renewalDate: '2026-09-09',
    });
    expect(failBody(failForm(item(), TODAY), '"e1"')).toEqual({
      etag: '"e1"',
      examDate: '2026-03-09',
      voucherId: 'v_2',
      retakeFrom: null,
    });
  });

  it('sends nothing for Certifications once that step is unticked, and never a Display', () => {
    const form = { ...passForm(item(), TODAY), saveCertification: false, expDate: '2027-01-01' };
    expect(passBody(form, '"e1"')).toEqual({
      etag: '"e1"',
      examDate: '2026-03-09',
      voucherId: 'v_2',
      saveCertification: false,
      startRenewal: false,
    });
    expect(passBody(passForm(item(), TODAY), '"e1"')).not.toHaveProperty('display');
  });

  it('says what was done, and why no renewal record was started', () => {
    const after = (transition) => passSummary(item({ transition })).join(' ');
    expect(after({ certificationAction: 'created', renewalId: 'r' })).toMatch(
      /hidden from the site.*renewal record is started/
    );
    expect(after({ certificationAction: 'updated', renewalId: null })).toMatch(
      /did not change.*No renewal record was started/
    );
    expect(after({ certificationAction: 'skipped', renewalId: null })).toBe(
      'Marked as passed. Certifications was left as it is.'
    );
  });
});

describe('the "how I passed" outline', () => {
  it('starts with the confidentiality line', () => {
    expect(passOutline(item()).split('\n')[0]).toBe(CONFIDENTIALITY_LINE);
    expect(CONFIDENTIALITY_LINE).toMatch(/^Do not share exam questions or answers/);
  });

  it('holds the exam code, topics, labels, days and minutes, and none of the private text', () => {
    const outline = passOutline(item());
    for (const part of [
      'EX-100',
      '- Example networking',
      '- Example course',
      '- 2026-03-01, 40 minutes\n- 2026-03-02',
    ]) {
      expect(outline).toContain(part);
    }
    expect(outline).not.toMatch(/SENTINEL|Example voucher|https:/);
  });

  it('is still an outline for a record with no study plan', () => {
    const outline = passOutline({ name: 'Example', examCode: '' });
    expect(outline).toContain('## How I prepared');
    expect(outline).not.toContain('undefined');
  });

  it('fills a draft once passed, and leaves one started earlier blank', () => {
    expect(draftFor(item({ status: 'studying' }))).toEqual({});
    expect(draftFor(item({ status: 'passed' }))).toMatchObject({
      suggestedTitle: 'How I passed Example Cloud Associate',
      body: expect.stringContaining(CONFIDENTIALITY_LINE),
    });
  });
});
