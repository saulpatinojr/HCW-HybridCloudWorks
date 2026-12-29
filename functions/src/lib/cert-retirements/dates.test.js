/**
 * dates.test.js: the sentences are the ones the providers' pages carried on
 * 2026-12-29, word for word, with the page around them cut away.
 */
import { describe, expect, it } from 'vitest';
import { isoDay, mentions, readableText, retirementsOnPage } from './dates.js';
import { learnUrl, microsoftExamCode, microsoftRetirements } from './microsoft.js';

const TODAY = '2026-12-29';
const said = (html) => retirementsOnPage(readableText(html), TODAY);
const days = (html) => said(html).map(({ version, retiresOn }) => [version, retiresOn]);

describe('isoDay', () => {
  it.each([
    ['February 01, 2027', '2027-02-01'],
    ['December 31, 2026', '2026-12-31'],
    ['Sept. 3rd, 2027', '2027-09-03'],
    ['31 December 2026', '2026-12-31'],
    ['2027-01-13', '2027-01-13'],
    ['February 30, 2027', null],
    ['soon', null],
    [undefined, null],
  ])('reads %s', (written, day) => expect(isoDay(written)).toBe(day));
});

describe('readableText', () => {
  it('keeps a sentence whole across bold words and links, and ends one at a block', () => {
    const html = '<div>Languages: Korean</div><p>The last day is <b>May 1,</b> <a href="#">2027</a>.</p>';
    expect(readableText(html)).toBe('Languages: Korean\nThe last day is May 1, 2027.');
  });

  it('leaves out scripts and styles', () => {
    expect(readableText('<script>{"a":"exam retires on May 1, 2027"}</script><style>p{}</style><p>Hi</p>')).toBe('Hi');
  });
});

describe('retirementsOnPage', () => {
  it('reads the note on Microsoft’s AZ-400 page', () => {
    const html =
      '<p>This certification, related exam, and renewal assessments will be retired on February 1, 2027. <a href="#">Learn more</a></p>';
    expect(days(html)).toEqual([[null, '2027-02-01']]);
  });

  it('reads the note on Microsoft’s MB-330 page', () => {
    const html = '<p>This exam will retire on February 1, 2027, at 11:59 PM Central Standard Time.</p>';
    expect(days(html)).toEqual([[null, '2027-02-01']]);
  });

  it('reads AWS retiring an exam for good', () => {
    const html = '<p><i>This exam is being retired. The last day to take the exam is December 31, 2026. More.</i></p>';
    expect(days(html)).toEqual([[null, '2026-12-31']]);
    expect(said(html)[0].evidence).toBe('The last day to take the exam is December 31, 2026.');
  });

  it('reads AWS replacing one version of an exam, and names that version', () => {
    const html =
      '<p>This exam is being updated. The last day to take the current exam (MLA-C01) in all languages is January 13, 2027.</p>';
    expect(days(html)).toEqual([['MLA-C01', '2027-01-13']]);
  });

  it('reads the hub’s "(retires …)" and a page that numbers its versions', () => {
    expect(days('<h3>Advanced Networking - Specialty (retires December 31, 2026)</h3>')).toEqual([[null, '2026-12-31']]);
    expect(days('<p>The Terraform Associate (004) exam will be retired after Friday, March 5, 2027.</p>')).toEqual([
      ['004', '2027-03-05'],
    ]);
  });

  it('leaves out another language of an exam ending', () => {
    expect(
      days(
        '<p>The AWS Certified DevOps Engineer - Professional exam in Korean will be retired after December 31, 2026.</p>' +
          '<p>The last day to take the exam in Japanese is January 5, 2027.</p>'
      )
    ).toEqual([]);
  });

  it('says so when the day is for the exam in English alone', () => {
    const html = '<ul><li>February 28, 2027: Last day to take MLA-C01 in English</li></ul>';
    expect(said(html)).toEqual([expect.objectContaining({ version: 'MLA-C01', retiresOn: '2027-02-28', inEnglish: true, otherDay: null })]);
  });

  it('leaves out courses, vouchers and beta exams', () => {
    expect(
      days(
        '<p>The exam prep course will be retired on March 1, 2027.</p>' +
          '<p>Your exam voucher retires on March 2, 2027.</p>' +
          '<p>The last day to take the beta exam is March 3, 2027.</p>'
      )
    ).toEqual([]);
  });

  it('leaves out a day that has passed, one far away, and an exam that starts', () => {
    expect(days('<p>This exam will be retired on December 28, 2026.</p>')).toEqual([]);
    expect(days('<p>This exam will be retired on December 28, 2036.</p>')).toEqual([]);
    expect(days('<p>This exam will be available on March 1, 2027.</p>')).toEqual([]);
    expect(days('<p>This exam will be retired on December 29, 2026.</p>')).toEqual([[null, '2026-12-29']]);
  });

  it('takes AWS’s two days for MLA-C01 as they stood on its page: the one to come, with the other beside it', () => {
    const html =
      '<p>The last day to take the current exam (MLA-C01) in all languages is January 13, 2027.</p>' +
      '<ul><li>September 1, 2026: Beta registration open (English only)</li><li>September 28, 2026: Last day to take MLA-C01 in English</li></ul>';
    expect(said(html)).toEqual([
      expect.objectContaining({
        version: 'MLA-C01',
        retiresOn: '2027-01-13',
        inEnglish: false,
        otherDay: { date: '2026-09-28', inEnglish: true },
      }),
    ]);
  });

  it('takes the earlier of two days to come, and says the other', () => {
    const html =
      '<p>The last day to take the current exam (SAP-C02) is January 17, 2027.</p><p>The last day to take the exam (SAP-C02) is January 16, 2027.</p>';
    expect(said(html)).toEqual([
      expect.objectContaining({ retiresOn: '2027-01-16', otherDay: { date: '2027-01-17', inEnglish: false } }),
    ]);
  });

  it('says one day once when a page repeats it', () => {
    const html =
      '<p>The last day to take the current exam (SAP-C02) is January 17, 2027.</p><ul><li>January 17, 2027 – Last day to take SAP-C02</li></ul>';
    expect(said(html)).toEqual([expect.objectContaining({ retiresOn: '2027-01-17', otherDay: null })]);
  });
});

describe('mentions', () => {
  it('sees past dashes, capitals and "&"', () => {
    expect(mentions('AWS Certified Developer - Associate', 'AWS Certified Developer – Associate')).toBe(true);
    expect(mentions('Authoring and Operations', 'Authoring & Operations')).toBe(true);
    expect(mentions('Sign in to continue', 'AWS Certified Developer – Associate')).toBe(false);
  });
});

const row = (name, href, day) => `<tr><td><a href="${href}">${name}</a></td><td>${day}</td></tr>`;
const table = (rows) => `<div><table><thead><tr><th>Name</th><th>Date</th></tr></thead><tbody>${rows}</tbody></table></div>`;
const microsoftPage = ({ coming = '', past = '' }) => `
  <h2 id="why-credentials-get-retired">Why</h2>
  <h2 id="certifications-scheduled-to-retire">Certifications scheduled to retire</h2>${coming && table(coming)}
  <h2 id="applied-skills-credentials-scheduled-to-retire">Applied skills</h2><p>None</p>
  <h2 id="recently-retired-certifications">Recently retired certifications</h2>${past && table(past)}`;
const DEVOPS = row('Microsoft Certified: DevOps Engineer Expert', '/en-us/credentials/certifications/devops-engineer/', 'February 01, 2027');
const PAST = row('Microsoft 365 Certified: Administrator Expert', '/credentials/certifications/m365/', 'November 30, 2026');

describe('microsoftRetirements', () => {
  it('reads what is scheduled, and not what has retired', () => {
    expect(microsoftRetirements(microsoftPage({ coming: DEVOPS, past: PAST }), TODAY)).toEqual([
      {
        name: 'DevOps Engineer Expert',
        url: 'https://learn.microsoft.com/en-us/credentials/certifications/devops-engineer/',
        retiresOn: '2027-02-01',
        evidence: 'Certifications scheduled to retire: Microsoft Certified: DevOps Engineer Expert, 2027-02-01',
      },
    ]);
  });

  it('answers an empty list when nothing is scheduled', () => {
    expect(microsoftRetirements(microsoftPage({ past: PAST }), TODAY)).toEqual([]);
  });

  it('answers null for a page it does not know: no tables, or a row it cannot read', () => {
    expect(microsoftRetirements('<h1>Sign in</h1>', TODAY)).toBeNull();
    expect(microsoftRetirements(microsoftPage({}), TODAY)).toBeNull();
    const undated = row('Microsoft Certified: X', '/credentials/certifications/x/', 'To be announced');
    expect(microsoftRetirements(microsoftPage({ coming: undated, past: PAST }), TODAY)).toBeNull();
  });
});

describe('learnUrl', () => {
  it('writes every address one way, and refuses another site', () => {
    const wanted = 'https://learn.microsoft.com/en-us/credentials/certifications/devops-engineer/';
    expect(learnUrl('/credentials/certifications/devops-engineer?wt.mc_id=x')).toBe(wanted);
    expect(learnUrl('https://learn.microsoft.com/de-de/credentials/certifications/devops-engineer/')).toBe(wanted);
    expect(learnUrl('https://example.com/credentials/')).toBeNull();
    expect(learnUrl('http://[')).toBeNull();
  });
});

describe('microsoftExamCode', () => {
  it('reads the page’s own tag, or else its words', () => {
    expect(microsoftExamCode('<meta name="learn_exam" content="exam.az-400"><p>Exam AZ-104 helps</p>')).toBe('AZ-400');
    expect(microsoftExamCode('<a href="#">Exam MB-330 study guide</a>')).toBe('MB-330');
  });

  it('answers null for none, or for several', () => {
    expect(microsoftExamCode('<p>Hello</p>')).toBeNull();
    expect(microsoftExamCode('<p>Exam AZ-800 and Exam AZ-801</p>')).toBeNull();
  });
});
