/**
 * How a Cert Tracker record is checked (#2436, T2b). Every value here is a
 * placeholder: "Example Cloud Associate", EX-100, "Example Vendor".
 */
import { describe, expect, it } from 'vitest';
import { linkCarriesCode } from './checks.js';
import { EDITABLE_FIELDS, isDay, looksLikeVoucherCode, validateFields, validateSpark } from './fields.js';
import { LIMITS } from './lists.js';

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const VOUCHER = Object.freeze({
  label: 'first attempt',
  obtainedVia: 'voucher',
  source: { kind: 'mailbox', mailbox: 'work', folder: 'Certs/Example' },
  expires: '2027-03-31',
  status: 'live',
});

const fields = (over = {}) => ({
  kind: 'earn',
  name: 'Example Cloud Associate',
  vendor: 'Example Vendor',
  examCode: 'EX-100',
  status: 'holding',
  vouchers: [VOUCHER],
  ...over,
});

const check = (over, options = {}) => validateFields(fields(over), { uuid, ...options });

describe('the fields of a new record', () => {
  it('keeps every known field and gives a new voucher a server id', () => {
    const out = check();
    expect(out.name).toBe('Example Cloud Associate');
    expect(out.vouchers).toHaveLength(1);
    expect(out.vouchers[0].id).toMatch(/^v_[0-9a-f-]{36}$/);
    expect(out.vouchers[0].portalCheckedAt).toBeNull();
    expect(out.study).toEqual({ targetDate: null, lastStudiedAt: null, domains: [], resources: [], sparks: [] });
    expect(out.contentHooks.blogDraft).toEqual({ done: false, note: '' });
  });

  it('requires a name', () => {
    expect(() => check({ name: '  ' })).toThrow(/Name is required/);
  });

  it.each([
    ['name', LIMITS.name],
    ['vendor', LIMITS.vendor],
    ['examCode', LIMITS.examCode],
    ['notes', LIMITS.notes],
  ])('refuses %s past its limit of %i', (field, max) => {
    expect(() => check({ [field]: 'x'.repeat(max) })).not.toThrow();
    expect(() => check({ [field]: 'x'.repeat(max + 1) })).toThrow(/longer than/);
  });

  it('refuses a field it does not know, so a code cannot ride under another name', () => {
    expect(() => check({ voucherCode: 'anything' })).toThrow(/does not know/);
    expect(() => check({ vouchers: [{ ...VOUCHER, code: 'anything' }] })).toThrow(/does not know/);
    expect(() => check({ vouchers: [{ ...VOUCHER, source: { ...VOUCHER.source, secret: 'x' } }] })).toThrow(/does not know/);
  });

  it('has no field for a code anywhere', () => {
    const names = JSON.stringify(check());
    expect(EDITABLE_FIELDS.some((f) => /code$/i.test(f) && f !== 'examCode')).toBe(false);
    expect(names).not.toMatch(/"(voucherCode|code|secret|secretRef)"/);
  });

  it.each(['label', 'hint', 'folder'])('refuses text shaped like a voucher code in a voucher %s', (part) => {
    const voucher =
      part === 'label'
        ? { ...VOUCHER, label: 'EXAMPLE1234ABCD' }
        : { ...VOUCHER, source: { ...VOUCHER.source, [part]: 'see EXAM-PLE1-2345-ABCD' } };
    expect(() => check({ vouchers: [voucher] })).toThrow(/looks like a voucher code/);
  });

  it('lets a web address and ordinary words through the code guard', () => {
    expect(looksLikeVoucherCode('https://portal.example.com/sign-in')).toBe(false);
    expect(looksLikeVoucherCode('https://learn.example.com/path/example-cloud-associate-2027')).toBe(false);
    expect(looksLikeVoucherCode('search the subject line for EX-100')).toBe(false);
    expect(looksLikeVoucherCode('ABCD1234EFGH')).toBe(true);
  });

  it('refuses a web address that carries a code after ? or #, or as a whole path part', () => {
    expect(looksLikeVoucherCode('https://portal.example.com/redeem?code=ABCD1234EFGH5678')).toBe(true);
    expect(looksLikeVoucherCode('https://portal.example.com/#ABCD')).toBe(true);
    expect(looksLikeVoucherCode('https://portal.example.com/redeem/ABCD1234EFGH5678')).toBe(true);
    const voucher = { ...VOUCHER, source: { ...VOUCHER.source, hint: 'open https://portal.example.com/redeem?code=ABCD1234EFGH5678' } };
    expect(() => check({ vouchers: [voucher] })).toThrow(/looks like a voucher code/);
  });

  it.each([
    'https://portal.example.com/redeem/ABCD-EFGH-1234-5678',
    'https://portal.example.com/redeem/abcd-efgh-1234-5678',
    'https://portal.example.com/redeem/abcde-fghij-12345',
    'https://portal.example.com/redeem/ab12-cd34-ef56',
    'https://portal.example.com/redeem/ABCD%2DEFGH%2D1234',
    '(https://portal.example.com/redeem/ABCD-EFGH-1234-5678)',
  ])('catches a dashed code in a web address, in capitals or not: %s', (text) => {
    expect(looksLikeVoucherCode(text)).toBe(true);
  });

  it.each([
    'https://portal.example.com/en-us/sign-in',
    'https://portal.example.com/candidate-dashboard-2027',
    'https://learn.example.com/exams/Example-Cloud-Associate-EX-100',
    'https://learn.example.com/study-guide-ex-100-2027',
  ])('lets an ordinary page name through: %s', (text) => {
    expect(looksLikeVoucherCode(text)).toBe(false);
  });

  const CODE = 'ABCD-EFGH-1234-5678';
  const withSource = (source) => ({ vouchers: [{ ...VOUCHER, source: { ...VOUCHER.source, ...source } }] });

  it.each([
    ['name', { name: `Example ${CODE}` }],
    ['vendor', { vendor: CODE }],
    ['exam code', { examCode: CODE }],
    ['notes', { notes: `the code is ${CODE.toLowerCase()}` }],
    ['a link in the notes', { notes: 'https://portal.example.com/x?couponCode=ABCD1234' }],
    ['mailbox', withSource({ mailbox: CODE })],
    ['portal', withSource({ portal: CODE })],
    ['content tick note', { contentHooks: { blogDraft: { done: true, note: CODE } } }],
    ['topic tag', { study: { domains: [CODE] } }],
    ['resource label', { study: { resources: [{ label: CODE, url: 'https://learn.example.com/' }] } }],
    ['resource link', { study: { resources: [{ label: 'x', url: `https://learn.example.com/course?voucher=${CODE}` }] } }],
    ['resource path', { study: { resources: [{ label: 'x', url: `https://learn.example.com/redeem/${CODE}` }] } }],
    ['Notion link', { notionUrl: `https://www.notion.so/example?code=${CODE}` }],
  ])('refuses a code in the %s, and never repeats it', (_what, over) => {
    let message = '';
    try {
      check(over);
    } catch (error) {
      message = error.message;
    }
    expect(message).toMatch(/looks like a voucher code|carries a code or a token/);
    expect(message.toUpperCase()).not.toContain('ABCD');
  });

  it('keeps ordinary values: exam codes, dates, and links whose page has a long id', () => {
    const notion = 'https://www.notion.so/example/Example-Cloud-Associate-0123456789abcdef0123456789abcdef?pvs=4';
    const video = 'https://video.example.com/watch?v=a1B2c3D4e5F&list=PL0123456789abcdefABCDEF';
    const out = check({
      name: 'Example Cloud Associate (EX-100)',
      examCode: '1X0-1085-27',
      notionUrl: notion,
      notes: `Booked 2027-01-10 at 09:00. See ${notion} and ${video}, and the hands-on-labs-2027 folder.`,
      study: { resources: [{ label: 'Example video', url: video }] },
      ...withSource({ mailbox: 'examplevouchers2027@example.com' }),
    });
    expect(out.vouchers[0].source.mailbox).toBe('examplevouchers2027@example.com');
    expect(out.notionUrl).toBe(notion);
    expect(out.notes).toContain(video);
    expect(out.study.resources[0].url).toBe(video);
    expect(linkCarriesCode('https://learn.example.com/find?examCode=EX-100')).toBe(false);
    expect(linkCarriesCode('https://learn.example.com/voucher/how-to-use-your-voucher-2027')).toBe(false);
  });

  it('takes dates only as real calendar days', () => {
    expect(isDay('2027-02-28')).toBe(true);
    expect(isDay('2027-02-30')).toBe(false);
    expect(() => check({ dates: { examDate: '2027-13-01' } })).toThrow(/calendar day/);
    expect(() => check({ vouchers: [{ ...VOUCHER, expires: '31/03/2027' }] })).toThrow(/calendar day/);
  });

  it('refuses a live voucher with no book-by day and no expiry unless it has a portal check day', () => {
    const noDates = { ...VOUCHER, expires: null };
    expect(() => check({ vouchers: [noDates] })).toThrow(/needs a day to check the portal/);
    expect(() => check({ vouchers: [{ ...noDates, portalCheckDate: '2027-01-12' }] })).not.toThrow();
    expect(() => check({ vouchers: [{ ...noDates, status: 'used' }] })).not.toThrow();
  });

  it('refuses a book-by day after the expiry', () => {
    expect(() => check({ vouchers: [{ ...VOUCHER, bookingDeadline: '2027-04-01' }] })).toThrow(/book-by day/);
  });

  it('holds at most 20 vouchers', () => {
    expect(() => check({ vouchers: Array(LIMITS.vouchers).fill(VOUCHER) })).not.toThrow();
    expect(() => check({ vouchers: Array(LIMITS.vouchers + 1).fill(VOUCHER) })).toThrow(/more than 20/);
  });

  it('asks a mailbox pointer for a mailbox or folder, and a portal pointer for a portal', () => {
    expect(() => check({ vouchers: [{ ...VOUCHER, source: { kind: 'mailbox' } }] })).toThrow(/mailbox or the folder/);
    expect(() => check({ vouchers: [{ ...VOUCHER, source: { kind: 'vendor-portal' } }] })).toThrow(/vendor portal/);
  });

  it('takes a portal link only as an https sign-in page, never with a query or fragment', () => {
    const portal = (portalUrl) => ({ ...VOUCHER, source: { kind: 'vendor-portal', portal: 'Example Portal', portalUrl } });
    expect(() => check({ vouchers: [portal('https://portal.example.com/sign-in')] })).not.toThrow();
    expect(() => check({ vouchers: [portal('http://portal.example.com/')] })).toThrow(/https/);
    expect(() => check({ vouchers: [portal('https://portal.example.com/redeem?token=x')] })).toThrow(/nothing after \?/);
    expect(() => check({ vouchers: [portal('https://portal.example.com/#x')] })).toThrow(/nothing after \?/);
    expect(() => check({ vouchers: [portal('https://portal.example.com/en-us/candidate-sign-in-2027')] })).not.toThrow();
    for (const path of ['ABCD1234EFGH5678', 'ABCD-EFGH-1234-5678', 'abcd-efgh-1234-5678']) {
      expect(() => check({ vouchers: [portal(`https://portal.example.com/redeem/${path}`)] })).toThrow(/looks like a voucher code/);
    }
  });

  it('takes a Notion link only on notion.so or notion.site', () => {
    expect(check({ notionUrl: 'https://www.notion.so/example-page' }).notionUrl).toContain('notion.so');
    expect(check({ notionUrl: 'https://example.notion.site/page' }).notionUrl).toContain('notion.site');
    expect(() => check({ notionUrl: 'https://notion.so.example.com/page' })).toThrow(/notion\.so or notion\.site/);
  });

  it('keeps the study plan short: tags, links and days, no prose field', () => {
    const out = check({
      study: {
        targetDate: '2027-02-01',
        domains: ['Example networking', 'Example networking', 'Example identity'],
        resources: [{ label: 'Example course', url: 'https://learn.example.com/course' }],
      },
    });
    expect(out.study.domains).toEqual(['Example networking', 'Example identity']);
    expect(() => check({ study: { log: 'a long diary entry' } })).toThrow(/does not know/);
  });
});

describe('a save of an existing record', () => {
  const current = () => ({
    ...check(),
    attempts: [{ id: 'a1', examDate: '2027-01-05', result: 'failed', retakeFrom: '2027-01-20', voucherId: null }],
    transition: null,
    previousId: null,
  });

  it('keeps a voucher by its id and refuses an id not on the record', () => {
    const stored = current();
    const v = stored.vouchers[0];
    expect(validateFields(fields({ status: 'holding', vouchers: [{ ...VOUCHER, id: v.id }] }), { current: stored, uuid }).vouchers[0].id).toBe(v.id);
    expect(() =>
      validateFields(fields({ vouchers: [{ ...VOUCHER, id: 'v_00000000-0000-4000-8000-999999999999' }] }), { current: stored, uuid })
    ).toThrow(/not on this record/);
  });

  it('refuses a save that leaves out the vouchers, and takes an empty list as removing them', () => {
    const stored = current();
    for (const vouchers of [undefined, null]) {
      expect(() => validateFields(fields({ vouchers }), { current: stored, uuid })).toThrow(/leaves out the list of vouchers/);
    }
    expect(validateFields(fields({ vouchers: [] }), { current: stored, uuid }).vouchers).toEqual([]);
    // A new record may have none yet.
    expect(check({ vouchers: undefined }).vouchers).toEqual([]);
  });

  it('keeps portalCheckedAt from the stored voucher whatever is sent', () => {
    const stored = current();
    stored.vouchers[0].portalCheckedAt = '2026-12-01';
    const out = validateFields(fields({ vouchers: [{ ...VOUCHER, id: stored.vouchers[0].id, portalCheckedAt: '2020-01-01' }] }), {
      current: stored,
      uuid,
    });
    expect(out.vouchers[0].portalCheckedAt).toBe('2026-12-01');
  });

  it('refuses to remove a voucher an attempt names', () => {
    const stored = current();
    stored.attempts[0].voucherId = stored.vouchers[0].id;
    expect(() => validateFields(fields({ vouchers: [] }), { current: stored, uuid })).toThrow(/Mark it used instead/);
  });

  it('lets attempts, transition and previousId be sent back unchanged, and refuses any change', () => {
    const stored = current();
    expect(() => validateFields(fields({ attempts: stored.attempts }), { current: stored, uuid })).not.toThrow();
    expect(() => validateFields(fields({ attempts: [] }), { current: stored, uuid })).toThrow(/Exam attempts are added only/);
    expect(() => validateFields(fields({ transition: { passedAt: '2027-01-01' } }), { current: stored, uuid })).toThrow(/Mark as passed/);
    expect(() => validateFields(fields({ previousId: 'cert_tracker_x' }), { current: stored, uuid })).toThrow(/Mark as passed/);
  });

  it('refuses a change to the sparks; they have their own route', () => {
    const stored = current();
    stored.study.sparks = [{ id: 's_1', day: '2026-12-01', text: 'Example idea', minutes: null, brainNoteRef: null }];
    expect(() => validateFields(fields({ study: { sparks: stored.study.sparks } }), { current: stored, uuid })).not.toThrow();
    expect(() => validateFields(fields({ study: { sparks: [] } }), { current: stored, uuid })).toThrow(/one at a time/);
    expect(validateFields(fields({ study: {} }), { current: stored, uuid }).study.sparks).toEqual(stored.study.sparks);
  });

  it('refuses a change of kind', () => {
    expect(() => validateFields(fields({ kind: 'renewal' }), { current: current(), uuid })).toThrow(/cannot change kind/);
  });

  it('links a Certifications record by hand only on a renewal record', () => {
    expect(() => check({ certificationId: 'cert-example' })).toThrow(/only by Mark as passed/);
    expect(check({ kind: 'renewal', certificationId: 'cert-example' }).certificationId).toBe('cert-example');
  });
});

describe('a study spark', () => {
  const today = '2026-12-29';

  it('is one dated line with a server id, today by default', () => {
    const spark = validateSpark({ text: 'Example routing tables recap' }, { uuid, today });
    expect(spark).toMatchObject({ day: today, text: 'Example routing tables recap', minutes: null, brainNoteRef: null });
    expect(spark.id).toMatch(/^s_/);
  });

  it('is at most 280 characters', () => {
    expect(() => validateSpark({ text: 'x '.repeat(140).trim() }, { uuid, today })).not.toThrow();
    expect(() => validateSpark({ text: 'x'.repeat(281) }, { uuid, today })).toThrow(/longer than 280/);
  });

  it('refuses text shaped like a voucher code, a day after today and odd minutes', () => {
    expect(() => validateSpark({ text: 'code ABCD1234EFGH' }, { uuid, today })).toThrow(/voucher code/);
    expect(() => validateSpark({ text: 'Example', day: '2026-12-30' }, { uuid, today })).toThrow(/after today/);
    expect(() => validateSpark({ text: 'Example', minutes: 0 }, { uuid, today })).toThrow(/Minutes/);
    expect(() => validateSpark({ text: 'Example', extra: 1 }, { uuid, today })).toThrow(/does not know/);
  });
});
