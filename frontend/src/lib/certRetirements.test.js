import { describe, expect, it } from 'vitest';
import {
  daysLeftWords,
  retirementEvents,
  retiringCertifications,
  withRetirementDates,
} from './certRetirements';
import { deriveStatus } from './certStatus';

const TODAY = '2026-12-29';
const PAGE = 'https://learn.microsoft.com/en-us/credentials/certifications/devops-engineer/';
const cert = (over) => ({
  code: 'AZ-400',
  title: 'DevOps Engineer Expert',
  status: 'active',
  learnUrl: PAGE,
  ...over,
});
const item = (over) => ({
  code: 'AZ-400',
  name: 'DevOps Engineer Expert',
  retiresOn: '2027-02-01',
  url: PAGE,
  ...over,
});
const live = (...items) => ({ items, checkedOn: TODAY, unread: 0 });

describe('withRetirementDates', () => {
  it('puts the provider’s date on the row, so its badge says it is retiring', () => {
    const [dated] = withRetirementDates([cert()], live(item()));
    expect(deriveStatus(dated, TODAY)).toBe('expiring');
    expect(deriveStatus(dated, '2027-02-02')).toBe('retired');
  });

  it('finds a row by its page when the server has no exam code, and skips a retired one there', () => {
    const old = cert({ code: 'AZ-399', status: 'retired', retiredDate: '2020-01-01' });
    const [first, second] = withRetirementDates([old, cert()], live(item({ code: null })));
    expect(first).toBe(old);
    expect(second.expiryDate).toBe('2027-02-01');
  });

  it('opens a row the file had closed too early', () => {
    const closed = cert({ status: 'retired', retiredDate: '2026-09-28' });
    expect(deriveStatus(withRetirementDates([closed], live(item()))[0], TODAY)).toBe('expiring');
  });

  it('changes nothing without an answer, or with one that makes no sense', () => {
    const rows = [cert()];
    expect(withRetirementDates(rows, null)).toBe(rows);
    expect(withRetirementDates(rows, {})).toBe(rows);
    expect(
      withRetirementDates(
        rows,
        live(item({ retiresOn: 'soon' }), item({ url: 'javascript:alert(1)' }))
      )
    ).toBe(rows);
  });
});

describe('retiringCertifications', () => {
  const named = (certs, answer) =>
    retiringCertifications(withRetirementDates(certs, answer), answer, TODAY).map(
      ({ code, retiresOn }) => [code, retiresOn]
    );

  it('lists the catalogue’s own dates when the server does not answer, soonest first', () => {
    const rows = [
      cert({ expiryDate: '2027-02-01' }),
      cert({
        code: 'ANS-C01',
        status: 'retired',
        expiryDate: '2026-12-31',
        statusReadDate: '2026-12-15',
      }),
      cert({ code: 'AZ-204', status: 'retired', expiryDate: '2026-07-31' }),
      cert({ code: 'AZ-104' }),
    ];
    expect(named(rows, null)).toEqual([
      ['ANS-C01', '2026-12-31'],
      ['AZ-400', '2027-02-01'],
    ]);
  });

  it('adds what the catalogue does not have, and nothing twice', () => {
    const answer = live(
      item({ code: null }),
      item({ code: 'XY-100', name: 'New one', url: `${PAGE}new/`, retiresOn: '2027-03-01' })
    );
    expect(named([cert()], answer)).toEqual([
      ['AZ-400', '2027-02-01'],
      ['XY-100', '2027-03-01'],
    ]);
  });

  it('names a replacement when the catalogue has one', () => {
    const [one] = retiringCertifications(
      [cert({ expiryDate: '2027-02-01', replacedBy: 'az-401' })],
      null,
      TODAY
    );
    expect(one.replacement).toBe('AZ-401');
  });
});

describe('daysLeftWords', () => {
  it.each([
    [0, 'today'],
    [1, 'tomorrow'],
    [34, 'in 34 days'],
  ])('%i', (days, words) => expect(daysLeftWords(days)).toBe(words));
});

describe('retirementEvents', () => {
  it('adds a timeline entry for each one the timeline does not have', () => {
    const retiring = [item(), item({ code: 'MB-330' }), item({ code: null })];
    const events = retirementEvents(retiring, [
      { type: 'retirement', certCodes: ['MB-330'] },
      { type: 'beta_launch', certCode: 'AZ-400' },
    ]);
    expect(events.map(({ id, date, type, certCode }) => [id, date, type, certCode])).toEqual([
      ['az-400-retires', '2027-02-01', 'retirement', 'AZ-400'],
    ]);
  });
});
