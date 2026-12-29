/**
 * cert-retirements.test.js: from a provider's page to the Calendar and the
 * Learn page, with AZ-400 as the example: Microsoft retires it on 1 February
 * 2027, so the Calendar says so on 25 January.
 */
import { describe, expect, it, vi } from 'vitest';
import { collectCalendar, CALENDAR_KINDS, collectorsFor } from '../calendar.js';
import { COLLECTORS } from '../calendar/collectors.js';
import { blockOf } from '../outlook-calendar/blocks.js';
import { createPublicReadHandlers } from '../public-reads.js';
import { formatTelegramText } from '../notify.js';
import { certLabel, collectCertRetirements } from './collector.js';
import { CERT_PAGES, MICROSOFT_LIST_URL, PROVIDERS } from './pages.js';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { CERT_RETIREMENTS_DOC_ID, PARTITION, noticeDay, withReading } from './record.js';
import { listCertRetirements } from './public.js';
import { readProvider } from './reader.js';
import { CHECK_EVERY_MS, createCertRetirementsWatch, dueProvider } from './watch.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-29T12:00:00Z');
const TODAY = '2026-12-29';
const DEVOPS_URL = 'https://learn.microsoft.com/en-us/credentials/certifications/devops-engineer/';
const NETWORKING = CERT_PAGES.aws.find(({ code }) => code === 'ANS-C01');
const MACHINE_LEARNING = CERT_PAGES.aws.find(({ code }) => code === 'MLA-C02');

const LIST = `<h2 id="certifications-scheduled-to-retire">x</h2><table><tr><td><a href="${DEVOPS_URL}">Microsoft Certified: DevOps Engineer Expert</a></td><td>February 01, 2027</td></tr></table>
  <h2 id="recently-retired-certifications">x</h2><table><tr><td><a href="/credentials/certifications/old/">Old</a></td><td>June 30, 2026</td></tr></table>`;

/** Pages by address; a page not named says only its own name, and `null` does not answer. */
function web(pages = {}) {
  const names = Object.fromEntries(Object.values(CERT_PAGES).flatMap((list) => list.map((page) => [page.data ?? page.url, page])));
  return vi.fn(async (url) => {
    const says = names[url]?.says ?? 'Page';
    const own = names[url]?.data ? JSON.stringify({ title: says }) : `<h1>${says}</h1>`;
    const html = Object.hasOwn(pages, url) ? pages[url] : own;
    if (html === null) throw new Error('timeout');
    if (typeof html === 'number') return { response: { ok: false, status: html }, text: () => 'Forbidden' };
    return { response: { ok: true, status: 200 }, text: () => html };
  });
}
const MICROSOFT = { [MICROSOFT_LIST_URL]: LIST, [DEVOPS_URL]: '<meta name="learn_exam" content="exam.az-400">' };

/** An admin_config in memory that checks ETags as Cosmos does. */
function memoryStore(record = null) {
  let doc = record;
  let version = 0;
  const put = (next) => (doc = { ...next, _etag: `e${(version += 1)}` });
  return {
    doc: () => doc,
    readDoc: vi.fn(async (_container, id) => (id === CERT_RETIREMENTS_DOC_ID ? doc : null)),
    createDoc: vi.fn(async (_container, next) => put(next)),
    replaceDocIfMatch: vi.fn(async (_container, next) => {
      if (next._etag !== doc._etag) throw Object.assign(new Error('changed'), { code: 412 });
      return put(next);
    }),
    queryDocs: vi.fn(async () => []),
  };
}

/** Everything a day of runs keeps, one provider a run. */
async function readAll(store, fetchPage, at = NOW, notifier = null) {
  const watch = createCertRetirementsWatch({ store, notifier, fetchPage, now: () => new Date(at) });
  for (const _ of PROVIDERS) await watch.checkIfDue();
  return watch;
}

const AZ400 = {
  id: 'azure:devops-engineer',
  provider: 'azure',
  code: 'AZ-400',
  name: 'DevOps Engineer Expert',
  retiresOn: '2027-02-01',
  url: DEVOPS_URL,
  source: MICROSOFT_LIST_URL,
};

describe('readProvider', () => {
  it('reads AZ-400 from Microsoft’s list, with its code from its own page', async () => {
    const { found, unread } = await readProvider('azure', TODAY, web(MICROSOFT));
    expect(unread).toEqual([]);
    expect(found).toEqual([{ ...AZ400, provider: undefined, evidence: expect.stringContaining('2027-02-01') }]);
  });

  it('keeps the date when the certification’s own page does not answer', async () => {
    const { found } = await readProvider('azure', TODAY, web({ ...MICROSOFT, [DEVOPS_URL]: null }));
    expect(found[0]).toMatchObject({ code: null, retiresOn: '2027-02-01' });
  });

  it('leaves GitHub’s certifications on Microsoft’s list to their own pages', async () => {
    const list = LIST.replace(DEVOPS_URL, CERT_PAGES.github[0].url);
    expect((await readProvider('azure', TODAY, web({ [MICROSOFT_LIST_URL]: list }))).found).toEqual([]);
  });

  it('reads each AWS page, and names the version that ends', async () => {
    const { found, unread } = await readProvider(
      'aws',
      TODAY,
      web({
        [NETWORKING.url]: `<h1>${NETWORKING.name}</h1><p>The last day to take the exam is December 31, 2026.</p>`,
        [MACHINE_LEARNING.url]: `<h1>${MACHINE_LEARNING.name}</h1><p>The last day to take the current exam (MLA-C01) in all languages is January 13, 2027.</p>`,
      })
    );
    expect(unread).toEqual([]);
    expect(found.map(({ code, retiresOn }) => [code, retiresOn])).toEqual([
      ['MLA-C01', '2027-01-13'],
      ['ANS-C01', '2026-12-31'],
    ]);
  });

  it('carries a second last day from the page to the record, the Calendar and the Learn page', async () => {
    const store = memoryStore();
    const html = `<h1>${MACHINE_LEARNING.name}</h1><p>The last day to take the current exam (MLA-C01) in all languages is January 13, 2027.</p><p>September 28, 2026: Last day to take MLA-C01 in English</p>`;
    await readAll(store, web({ ...MICROSOFT, [MACHINE_LEARNING.url]: html }));
    const doubt = { inEnglish: false, otherDay: { date: '2026-09-28', inEnglish: true } };
    expect(store.doc().items.find(({ code }) => code === 'MLA-C01')).toMatchObject({ retiresOn: '2027-01-13', ...doubt });
    const [entry] = await collectCertRetirements({ store, from: new Date('2027-01-01'), to: new Date('2027-01-10') });
    expect(entry.meta).toMatchObject(doubt);
    const answer = await listCertRetirements(store, { query: new URLSearchParams('platform=aws') }, { error: vi.fn() }, () => new Date(NOW));
    const items = answer.jsonBody?.items ?? JSON.parse(answer.body).items;
    expect(items).toEqual([expect.objectContaining({ code: 'MLA-C01', ...doubt })]);
  });

  it('counts a page as unread when it fails, refuses, or is another page', async () => {
    const [first, second, third] = CERT_PAGES.aws;
    const { found, unread } = await readProvider(
      'aws',
      TODAY,
      web({ [first.url]: null, [second.url]: 403, [third.url]: '<h1>Sign in</h1>' })
    );
    expect(found).toEqual([]);
    expect(unread).toEqual([first.url, second.url, third.url]);
  });

  it('writes HashiCorp’s version number as the site does', async () => {
    const [associate] = CERT_PAGES.terraform;
    const html = '<h1>Terraform Associate</h1><p>The Terraform Associate (003) exam will be retired on March 1, 2027.</p>';
    const { found } = await readProvider('terraform', TODAY, web({ [associate.url]: html }));
    expect(found.map(({ code }) => code)).toEqual(['TA-003']);
  });
});

/** Broadcom's pages arrive empty; their text is in the site's own data. */
describe('a page that is read from its data', () => {
  const [admin, ...others] = CERT_PAGES.vmware;
  const data = (over = {}) =>
    JSON.stringify({
      title: 'VMware Certified Professional - VMware vSphere Foundation Administrator (2V0-16.25)',
      overview: { section_title: 'Overview', body: '<div class="rte"><p>Validates the skills &amp; more.</p></div>', image: null },
      display: true,
      links: [{ title: 'Exam Study Guide', publish_date: '2025-08-05T05:16:37.000000Z' }],
      ...over,
    });
  const read = (body) => readProvider('vmware', TODAY, web({ [admin.data]: body }));

  it('asks for the data, and gives the reader the page itself', async () => {
    const fetchPage = web({ [admin.data]: data() });
    expect(await readProvider('vmware', TODAY, fetchPage)).toEqual({ found: [], unread: [] });
    const asked = fetchPage.mock.calls.map(([url]) => url);
    expect(asked).toHaveLength(CERT_PAGES.vmware.length);
    expect(asked[0]).toBe(
      'https://www.broadcom.com/api/getjson?url=support/education/vmware/certification/vcp-vvf-administrator&locale=en-us'
    );
    expect(admin.url).toBe('https://www.broadcom.com/support/education/vmware/certification/vcp-vvf-administrator');
    expect(others.every(({ url, data: from }) => from.includes(new URL(url).pathname.slice(1)))).toBe(true);
  });

  it('finds a last day in it', async () => {
    const body = '<div><p>This certification and its exam will be retired on <b>March 31, 2027</b>.</p></div>';
    const { found, unread } = await read(data({ overview: { body } }));
    expect(unread).toEqual([]);
    expect(found).toMatchObject([{ code: 'VCP-VVF', retiresOn: '2027-03-31', url: admin.url }]);
  });

  it.each([
    ['its answer for a page that is gone', JSON.stringify({ title: 'Page Not Found', status_code: '404' })],
    ['a page in place of data', '<h1>VMware vSphere Foundation Administrator</h1>'],
    ['nothing in it', 'null'],
    ['a refusal', 403],
  ])('counts it as unread, by the address a person opens: %s', async (_what, body) => {
    expect(await read(body)).toEqual({ found: [], unread: [admin.url] });
  });
});

describe('the record', () => {
  const reading = (over = {}) => ({ found: [{ ...AZ400, evidence: 'x', ...over }], unread: [] });
  const at = (days) => new Date(NOW + days * DAY_MS).toISOString();
  const gone = { found: [], unread: [] };

  it('is in the partition every admin_config document is in', () => {
    expect(PARTITION).toBe(ADMIN_CONFIG_PARTITION);
    expect(withReading(null, 'azure', gone, at(0)).configScope).toBe(ADMIN_CONFIG_PARTITION);
  });

  it('announces a week before, or on the day it was found when that is later', () => {
    expect(noticeDay({ retiresOn: '2027-02-01', dateSeenOn: TODAY })).toBe('2027-01-25');
    expect(noticeDay({ retiresOn: '2027-02-01', dateSeenOn: '2027-01-29' })).toBe('2027-01-29');
  });

  it('keeps the day a date was first read, and starts again when the provider moves it', () => {
    const first = withReading(null, 'azure', reading(), at(0));
    expect(withReading(first, 'azure', reading(), at(5)).items[0]).toMatchObject({ dateSeenOn: TODAY, lastSeenOn: '2027-01-03' });
    const moved = withReading(first, 'azure', reading({ retiresOn: '2027-01-05' }), at(5)).items[0];
    expect(noticeDay(moved)).toBe('2027-01-03');
  });

  it('keeps a known code when today’s page did not give it', () => {
    const first = withReading(null, 'azure', reading(), at(0));
    expect(withReading(first, 'azure', reading({ code: null }), at(1)).items[0].code).toBe('AZ-400');
  });

  it('keeps a retirement while its page cannot be read, and drops it after three reads without it', () => {
    let record = withReading(null, 'azure', reading(), at(0));
    for (let day = 1; day < 10; day += 1) record = withReading(record, 'azure', { found: [], unread: [MICROSOFT_LIST_URL] }, at(day));
    expect(record.items).toHaveLength(1);
    record = withReading(withReading(record, 'azure', gone, at(10)), 'azure', gone, at(11));
    expect(record.items).toHaveLength(1);
    expect(withReading(record, 'azure', gone, at(12)).items).toEqual([]);
  });

  it('keeps one whose day has passed, and leaves other providers’ alone', () => {
    let record = withReading(null, 'azure', reading({ retiresOn: '2026-12-30' }), at(0));
    for (let day = 2; day < 9; day += 1) record = withReading(record, 'azure', gone, at(day));
    record = withReading(record, 'aws', gone, at(9));
    expect(record.items).toHaveLength(1);
    expect(withReading(record, 'azure', gone, at(500)).items).toEqual([]);
  });
});

describe('the watch', () => {
  it('reads one provider a run, each once a day', async () => {
    const store = memoryStore();
    const fetchPage = web(MICROSOFT);
    const watch = await readAll(store, fetchPage);
    expect(Object.keys(store.doc().providers).sort()).toEqual([...PROVIDERS].sort());
    const calls = fetchPage.mock.calls.length;
    expect(calls).toBe(2 + Object.values(CERT_PAGES).flat().length);
    expect(await watch.status()).toBe('not due');
    expect(fetchPage.mock.calls).toHaveLength(calls);
    expect(dueProvider(store.doc(), NOW + CHECK_EVERY_MS)).toBe(PROVIDERS[0]);
  });

  it('asks for https pages only, with a time and size limit', async () => {
    const fetchPage = web(MICROSOFT);
    await readAll(memoryStore(), fetchPage);
    for (const [url, options] of fetchPage.mock.calls) {
      expect(url).toMatch(/^https:\/\//);
      expect(options).toMatchObject({ httpsOnly: true, timeoutMs: expect.any(Number), maxBytes: expect.any(Number) });
    }
  });

  it('tells the owner once, after a week in which a page could not be read', async () => {
    const store = memoryStore();
    const notifier = { notifyTelegram: vi.fn(async () => ({ sent: true })) };
    const broken = web({ ...MICROSOFT, [NETWORKING.url]: 403 });
    for (let day = 0; day < 7; day += 1) await readAll(store, broken, NOW + day * DAY_MS, notifier);
    expect(notifier.notifyTelegram).not.toHaveBeenCalled();
    for (let day = 7; day < 12; day += 1) await readAll(store, broken, NOW + day * DAY_MS, notifier);
    expect(notifier.notifyTelegram).toHaveBeenCalledTimes(1);
    const text = formatTelegramText(notifier.notifyTelegram.mock.calls[0][0]);
    expect(text).toContain('AWS certification pages');
    expect(text).toContain(NETWORKING.url);
    // Read again, then broken again: told again after another week.
    await readAll(store, web(MICROSOFT), NOW + 12 * DAY_MS, notifier);
    expect(store.doc().providers.aws).toMatchObject({ unread: [], unreadSince: null, toldAt: null });
  });

  it('tries the message again the next day when it did not go', async () => {
    const store = memoryStore();
    const notifier = { notifyTelegram: vi.fn(async () => ({ sent: false })) };
    const broken = web({ ...MICROSOFT, [NETWORKING.url]: null });
    for (let day = 0; day < 9; day += 1) await readAll(store, broken, NOW + day * DAY_MS, notifier);
    expect(notifier.notifyTelegram).toHaveBeenCalledTimes(2);
  });

  it('never throws, and gives way to a run that wrote first', async () => {
    const failing = memoryStore();
    failing.readDoc.mockRejectedValue(new Error('down'));
    expect(await createCertRetirementsWatch({ store: failing, fetchPage: web() }).status()).toBe('failed');
    const raced = memoryStore();
    raced.createDoc.mockRejectedValue(Object.assign(new Error('exists'), { code: 409 }));
    const outcome = await createCertRetirementsWatch({ store: raced, fetchPage: web(MICROSOFT), now: () => new Date(NOW) }).checkIfDue();
    expect(outcome).toMatchObject({ checked: true, told: false });
  });
});

describe('the Calendar', () => {
  const january = { from: new Date('2027-01-01T00:00:00Z'), to: new Date('2027-02-01T00:00:00Z') };

  it('says on 25 January 2027 that AZ-400 is retiring', async () => {
    const store = memoryStore();
    await readAll(store, web(MICROSOFT));
    const collectors = { 'cert-retirement': COLLECTORS['cert-retirement'] };
    const { items, warnings } = await collectCalendar({ store, ...january, collectors });
    expect(warnings).toEqual([]);
    expect(items).toEqual([
      {
        id: 'cert-retirement:azure:devops-engineer',
        kind: 'cert-retirement',
        title: 'DevOps Engineer Expert (AZ-400) is retiring',
        start: '2027-01-25T00:00:00.000Z',
        end: null,
        allDay: true,
        status: 'deadline',
        href: '/azure/education#retiring',
        sourceId: 'azure:devops-engineer',
        sourceCollection: 'admin_config',
        meta: { provider: 'azure', examCode: 'AZ-400', retiresOn: '2027-02-01', vendorUrl: DEVOPS_URL, inEnglish: false, otherDay: null },
      },
    ]);
  });

  it('is a kind of its own, that every editor sees', () => {
    expect(CALENDAR_KINDS).toContain('cert-retirement');
    expect(Object.keys(collectorsFor({ role: 'editor' }))).toContain('cert-retirement');
  });

  it('answers nothing before the first read, and nothing outside the window', async () => {
    expect(await collectCertRetirements({ store: memoryStore(), ...january })).toEqual([]);
    const store = memoryStore();
    await readAll(store, web(MICROSOFT));
    const december = { from: new Date('2026-12-01T00:00:00Z'), to: new Date('2027-01-01T00:00:00Z') };
    expect(await collectCertRetirements({ store, ...december })).toEqual([]);
  });

  it('does not say a code twice', () => {
    expect(certLabel({ name: 'Red Hat EX374 Specialist', code: 'EX374' })).toBe('Red Hat EX374 Specialist');
    expect(certLabel({ name: 'DevOps Engineer Expert', code: null })).toBe('DevOps Engineer Expert');
  });

  it('goes to Outlook as a reminder that leaves the day open', async () => {
    const store = memoryStore();
    await readAll(store, web(MICROSOFT));
    const [one] = await collectCertRetirements({ store, ...january });
    expect(blockOf(one)).toEqual({
      id: 'cert-retirement:azure:devops-engineer',
      group: 'retirements',
      subject: 'Reminder: DevOps Engineer Expert (AZ-400) is retiring',
      showAs: 'free',
      allDay: true,
      start: '2027-01-25',
      end: '2027-01-26',
    });
  });
});

describe('GET public/cert-retirements', () => {
  const context = { log: vi.fn(), error: vi.fn() };
  const ask = async (store, platform) => {
    const request = { query: new URLSearchParams(platform === undefined ? {} : { platform }) };
    const answer = await createPublicReadHandlers({ store }).listCertRetirements(request, context);
    return { status: answer.status, body: JSON.parse(answer.body) };
  };

  it('answers what is still to come, and only what the provider says in public', async () => {
    const future = `${new Date().getUTCFullYear() + 1}-06-01`;
    const record = withReading(null, 'azure', { found: [{ ...AZ400, retiresOn: future, evidence: 'x' }], unread: [] }, '2026-12-29T12:00:00.000Z');
    record.items.push({ ...record.items[0], id: 'old', retiresOn: '2020-01-01' });
    expect(await ask(memoryStore(record), 'Azure')).toEqual({
      status: 200,
      body: {
        success: true,
        items: [{ code: 'AZ-400', name: 'DevOps Engineer Expert', retiresOn: future, inEnglish: false, otherDay: null, url: DEVOPS_URL }],
        checkedOn: '2026-12-29',
        unread: 0,
      },
    });
  });

  it('answers an empty list, with no day, before the first read', async () => {
    expect((await ask(memoryStore(), 'vmware')).body).toEqual({ success: true, items: [], checkedOn: null, unread: 0 });
  });

  it('refuses an unknown provider, and hides a failure', async () => {
    expect((await ask(memoryStore(), 'oracle')).status).toBe(400);
    expect((await ask(memoryStore(), undefined)).status).toBe(400);
    expect((await ask(memoryStore(), 'constructor')).status).toBe(400);
    const failing = memoryStore();
    failing.readDoc.mockRejectedValue(new Error('secret detail'));
    expect(await ask(failing, 'aws')).toEqual({ status: 500, body: { error: 'Failed to list retiring certifications' } });
  });
});
