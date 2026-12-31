import { test, expect } from './fixtures/entra.js';
import { certTrackerServer } from './fixtures/cert-tracker-server.js';
import { openTab } from './fixtures/tabs.js';

/**
 * One made-up certification on the owner's Cert tracker (#2436, T5a), from its
 * first voucher to its renewal: holding, studying, booked, failed, booked
 * again with a second voucher, passed. The server's own code answers, over a
 * store in memory (fixtures/cert-tracker-server.js), so what is checked at the
 * end is what the server would have kept: a certification that is hidden, a
 * renewal record, and nothing on the public site.
 *
 * Every name, code and place here is made up.
 */

const NOW = '2026-12-29T18:00:00Z';
const NAME = 'Example Cloud Associate';

let server;

test.beforeEach(async ({ page, identity }) => {
  identity.answerApi('cms/calendar-alerts', { alerts: [], today: '2026-12-29' });
  server = certTrackerServer({ now: NOW });
  await server.install(page);
});

const record = (page) => page.getByRole('article', { name: NAME });

/** Open the record's form, change it, save it, and wait for the record to come back. */
async function edit(page, change) {
  await record(page).getByRole('button', { name: 'Edit', exact: true }).click();
  const form = page.getByRole('form', { name: 'Edit record' });
  await change(form);
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(record(page)).toBeVisible();
}

const setStatus = (form, status) =>
  form.getByRole('combobox', { name: 'Status', exact: true }).first().selectOption(status);

/** Add a voucher kept in a mail folder, and its last day. */
async function addVoucher(form, number, { folder, expires }) {
  await form.getByRole('button', { name: 'Add voucher', exact: true }).click();
  const card = form.getByRole('group', { name: `Voucher ${number}` });
  await card.getByRole('textbox', { name: 'Folder', exact: true }).fill(folder);
  await card.getByLabel('Expires', { exact: true }).fill(expires);
}

/** A new record with one voucher, on screen. */
async function makeRecord(page) {
  await page.getByRole('button', { name: 'New record', exact: true }).click();
  const form = page.getByRole('form', { name: 'New record' });
  await form.getByRole('textbox', { name: 'Name', exact: true }).fill(NAME);
  await form.getByRole('textbox', { name: 'Vendor', exact: true }).fill('Example Vendor');
  await form.getByRole('textbox', { name: 'Exam code', exact: true }).fill('EX-100');
  await addVoucher(form, 1, { folder: 'Example folder', expires: '2027-02-01' });
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(record(page)).toBeVisible();
}

async function addSpark(page, text) {
  await record(page).getByRole('textbox', { name: 'Add a spark' }).fill(text);
  await record(page).getByRole('button', { name: 'Add spark', exact: true }).click();
  await expect(record(page).getByRole('list', { name: 'Sparks' })).toContainText(text);
}

test('a certification goes from its first voucher, through a fail, to passed and hidden', async ({
  page,
  identity,
}, testInfo) => {
  await identity.signIn('/admin/cert-tracker');
  await makeRecord(page);
  await addSpark(page, 'Example idea about routing');
  await edit(page, (form) => setStatus(form, 'studying'));
  // The result buttons wait for a booked exam.
  await expect(record(page).getByRole('button', { name: 'Mark as passed' })).toHaveCount(0);
  await edit(page, async (form) => {
    await form.getByLabel('Exam day', { exact: true }).fill('2026-12-28');
    await setStatus(form, 'scheduled');
  });

  await record(page).getByRole('button', { name: 'Record a fail', exact: true }).click();
  const fail = page.getByRole('dialog');
  await fail.getByLabel('Retake allowed from', { exact: true }).fill('2026-12-29');
  await fail.getByRole('button', { name: 'Record a fail', exact: true }).click();
  await expect(fail).toHaveCount(0);
  await expect(record(page)).toContainText('2026-12-28 · failed · retake from 2026-12-29');

  await edit(page, async (form) => {
    await addVoucher(form, 2, { folder: 'Example retake folder', expires: '2027-03-01' });
    await form.getByLabel('Exam day', { exact: true }).fill('2026-12-29');
    await setStatus(form, 'scheduled');
  });
  await record(page).getByRole('button', { name: 'Mark as passed', exact: true }).click();
  const pass = page.getByRole('dialog');
  await pass.getByLabel('Renewal due', { exact: true }).fill('2027-06-29');
  // The dialog fits the screen, on a phone too. It slides in, so it is measured once it has stopped.
  await pass.evaluate((el) => Promise.all(el.getAnimations().map((move) => move.finished)));
  const box = await pass.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width + 1);
  await page.screenshot({ path: testInfo.outputPath('mark-as-passed.png') });
  await pass.getByRole('button', { name: 'Mark as passed', exact: true }).click();
  await expect(pass.getByRole('heading', { name: `Passed: ${NAME}` })).toBeVisible();
  await expect(pass.getByRole('link', { name: 'Open the renewal record' })).toBeVisible();
  await pass.getByRole('button', { name: 'Done', exact: true }).click();

  // What the server kept.
  const [certification, ...others] = server.certifications();
  expect(others).toEqual([]);
  expect(certification).toMatchObject({
    name: NAME,
    issuer: 'Example Vendor',
    code: 'EX-100',
    issueDate: '2026-12-29',
    renewalDate: '2027-06-29',
    display: false,
  });
  const passed = server.records().find(({ status }) => status === 'passed');
  expect(passed.attempts.map(({ result }) => result)).toEqual(['failed', 'passed']);
  expect(passed.vouchers.map(({ status }) => status)).toEqual(['used', 'used']);
  expect(server.records().find(({ kind }) => kind === 'renewal')).toMatchObject({
    status: 'holding',
    previousId: passed.id,
    certificationId: certification.id,
    vouchers: [],
  });
  // Nothing the public site reads was written: only the tracker, the hidden entry and the audit log.
  expect(server.written()).toEqual(['admin_audit_logs', 'cert_tracker', 'certifications']);

  // And where the owner finds it.
  await openTab(page, 'Passed');
  const row = page.getByRole('list', { name: 'Passed' });
  await expect(row).toContainText('Renewal due 2027-06-29');
  await expect(row.getByRole('link', { name: /^Its renewal record/ })).toBeVisible();
  await openTab(page, 'Queue');
  await expect(page.getByRole('list', { name: 'Queue' })).toContainText('Renewing it');
});

test('an exam and its voucher on the old list move here with its hours and place, and stays there too', async ({
  page,
  identity,
}) => {
  const booked = {
    id: 'cert_exam_00000000-0000-4000-8000-000000000001',
    name: NAME,
    date: '2027-01-20',
    startTime: '09:00',
    endTime: '11:00',
    timeZone: 'America/New_York',
    place: 'Example Test Center',
    voucherId: 'cert_voucher_00000000-0000-4000-8000-000000000002',
    status: 'booked',
  };
  const voucher = {
    id: booked.voucherId,
    docType: 'cert_voucher',
    name: 'Conference voucher',
    expiresOn: '2027-01-31',
    codeAt: 'Work mail',
  };
  await server.addOldPlan(booked);
  await server.addOldPlan(voucher);
  await identity.signIn('/admin/cert-tracker');
  await makeRecord(page);
  // The box is read when the page opens, so the record just made is offered after a reload.
  await page.reload();
  const box = page.getByRole('region', { name: 'Still on the old list' });
  await expect(box).toContainText('9:00 AM to 11:00 AM Eastern · Example Test Center');
  await box.getByRole('button', { name: `Move it here: ${NAME}` }).click();
  // The voucher goes where its exam went, which is picked already.
  await box.getByRole('button', { name: 'Move it here: Conference voucher' }).click();
  await expect(box).toHaveCount(0);
  await expect(record(page)).toContainText('Exam time: 9:00 AM to 11:00 AM Eastern');
  await expect(record(page)).toContainText('Where: Example Test Center');

  const [kept, ...others] = server.records();
  expect(others).toEqual([]);
  expect(kept).toMatchObject({
    status: 'scheduled',
    dates: { examDate: '2027-01-20' },
    exam: { startTime: '09:00', timeZone: 'America/New_York', planId: booked.id },
    vouchers: [{ label: 'Conference voucher', expires: '2027-01-31', status: 'live' }],
    voucherPlanIds: [voucher.id],
  });
  expect(server.oldPlans()).toMatchObject([booked, voucher]);
});

test('a spark is written up in the Second Brain, and the record links to the note', async ({
  page,
  identity,
}) => {
  identity.answerApi('cms/brain/status', {
    enabled: true,
    aiEnabled: false,
    indexing: { status: 'complete', count: 0 },
  });
  const notes = [];
  identity.answerApi('cms/brain/items', (request) => {
    if (request.method() !== 'POST') return { items: notes, after: null };
    const item = { ...request.postDataJSON().item, version: 1, seq: 1 };
    notes.push(item);
    return { item };
  });
  await identity.signIn('/admin/cert-tracker');
  await makeRecord(page);
  await addSpark(page, 'Example idea about routing');

  await record(page)
    .getByRole('link', { name: /^Write it up/ })
    .click();
  const main = page.locator('#admin-main');
  await expect(main.getByLabel('Title', { exact: true })).toHaveValue(`Study note: ${NAME}`);
  await expect(main.getByRole('textbox', { name: 'Markdown', exact: true })).toHaveValue(
    'Example idea about routing\n\n'
  );
  // The private line travels beside the address, never in it.
  expect(page.url()).toMatch(/\/admin\/second-brain\?capture=new$/);
  expect(notes).toEqual([]);

  await main.getByRole('button', { name: 'Save note', exact: true }).click();
  await main.getByRole('link', { name: 'Back to the Cert tracker', exact: true }).click();
  await expect(record(page).getByRole('link', { name: /^Open its note/ })).toHaveAttribute(
    'href',
    `/admin/second-brain?item=${notes[0].id}`
  );
  expect(notes[0].tags).toEqual(['cert/EX-100']);
});
