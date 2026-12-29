/** Exam dates, vouchers and certifications on one line each, soonest first, in plain words. */
import { describe, expect, it } from 'vitest';
import {
  dateRows,
  planFields,
  planForm,
  planProblem,
  rowWords,
  trackAt,
  trackMonths,
} from './planModel';

const TODAY = '2027-02-09';
const cert = (id, name, endsOn) => ({ id, name, endsOn });
const exam = (over) => ({
  id: 'e1',
  name: 'Network Engineer',
  date: '2027-02-11',
  status: 'booked',
  certificationId: '',
  voucherId: '',
  ...over,
});
const voucher = (over) => ({
  id: 'v1',
  name: 'Conference voucher',
  expiresOn: '2027-02-28',
  used: false,
  certificationId: '',
  ...over,
});
const rowsOf = (input) =>
  dateRows({ certs: [], exams: [], vouchers: [], today: TODAY, ...input }).map((row) => ({
    name: row.name,
    exam: row.exam?.id,
    voucher: row.voucher?.id,
    ...rowWords(row, TODAY),
  }));

describe('dateRows', () => {
  it('puts an exam and the voucher that pays for it with the certification it renews', () => {
    expect(
      rowsOf({
        certs: [cert('c1', 'Network Engineer', '2027-03-20'), cert('c2', 'No end', '')],
        exams: [exam({ voucherId: 'v1' })],
        vouchers: [voucher()],
      })
    ).toEqual([
      {
        name: 'Network Engineer',
        exam: 'e1',
        voucher: 'v1',
        words: 'Exam on February 11, 2027',
        warn: false,
      },
    ]);
  });

  it('sorts by the first day that matters, and warns of what has no exam', () => {
    expect(
      rowsOf({
        certs: [
          cert('far', 'Far', '2027-11-30'),
          cert('soon', 'Soon', '2027-02-20'),
          cert('over', 'Over', '2027-01-01'),
        ],
        vouchers: [voucher({ certificationId: 'far', expiresOn: '2027-06-30' })],
        exams: [exam({ id: 'new', name: 'Not held', date: '2027-02-24' })],
      }).map(({ name, words, warn }) => [name, words, warn])
    ).toEqual([
      ['Over', 'Ran out January 1, 2027', true],
      ['Soon', 'Runs out February 20, 2027, no exam booked', true],
      ['Not held', 'Exam on February 24, 2027', false],
      ['Far', 'Voucher runs out June 30, 2027', false],
    ]);
  });

  it('warns when the exam is after the certification runs out, and passes over a canceled one', () => {
    const certs = [cert('c1', 'Network Engineer', '2027-02-20')];
    expect(rowsOf({ certs, exams: [exam({ date: '2027-02-25' })] })[0]).toMatchObject({
      words: 'Exam on February 25, 2027, after it runs out on February 20, 2027',
      warn: true,
    });
    expect(rowsOf({ certs, exams: [exam({ status: 'cancelled' })] })[0].exam).toBeUndefined();
  });
});

describe('a form', () => {
  it('starts empty or from the record, and says the one thing that stops a save', () => {
    expect(planForm('exams', null, { name: 'A', certificationId: 'c1' })).toMatchObject({
      name: 'A',
      certificationId: 'c1',
      timeZone: 'America/Chicago',
      status: 'booked',
    });
    expect(planProblem('exams', planForm('exams'))).toMatch(/name/);
    expect(planProblem('exams', planForm('exams', exam({ date: '' })))).toMatch(/day of the exam/);
    expect(
      planProblem('exams', planForm('exams', exam({ startTime: '10:00', endTime: '09:00' })))
    ).toMatch(/after the start/);
    expect(planProblem('exams', planForm('exams', exam()))).toBe('');
    expect(planProblem('vouchers', planForm('vouchers', voucher({ expiresOn: '' })))).toMatch(
      /last day/
    );
  });

  it('sends no zone without a start', () => {
    expect(planFields('exams', planForm('exams', exam()))).toMatchObject({
      startTime: '',
      endTime: '',
      timeZone: '',
    });
  });
});

describe('the twelve months', () => {
  it('start with this one, and place a day between 0 and 100', () => {
    expect(trackMonths(TODAY)).toHaveLength(12);
    expect(trackMonths(TODAY)[0].toISOString()).toBe('2027-02-01T00:00:00.000Z');
    expect(trackAt('2027-02-01', TODAY)).toBe(0);
    expect(trackAt('2020-01-01', TODAY)).toBe(0);
    expect(trackAt('2029-01-01', TODAY)).toBe(100);
    expect(Math.round(trackAt('2027-08-02', TODAY))).toBe(50);
  });
});
