/**
 * **Mark as passed** and **Record a fail** (#2436, T4c; design section 3): what
 * each dialog starts with, what it sends, what to say afterwards, and the
 * outline of a "how I passed" piece. Pure: the requests are in useTracker.js.
 *
 * A pass never shows a certification on the public site. There is no field
 * for Display here, and the server refuses one.
 */
import { isDayText } from './trackerModel';

/** The nav id this Page sends work under (functions/src/lib/page-links/origin-pages.js). */
export const CERT_TRACKER_PAGE = 'cert-tracker';

const list = (value) => (Array.isArray(value) ? value : []);

/** A result is recorded only on a booked exam (the server's rule). */
export const canRecordResult = (item) => item?.status === 'scheduled';

/** The booked day when it has come, else today: an exam cannot have been sat in the future. */
function examDay(item, today) {
  const booked = item.dates?.examDate;
  return isDayText(booked) && booked <= today ? booked : today;
}

/** The one live voucher, or none when there are several to choose from. */
function likelyVoucher(item) {
  const live = list(item.vouchers).filter((voucher) => voucher.status === 'live');
  return live.length === 1 ? live[0].id : '';
}

export const passForm = (item, today) => ({
  examDate: examDay(item, today),
  voucherId: likelyVoucher(item),
  saveCertification: true,
  certificationId: '',
  expDate: '',
  renewalDate: '',
  startRenewal: true,
});

export const failForm = (item, today) => ({
  examDate: examDay(item, today),
  voucherId: likelyVoucher(item),
  retakeFrom: '',
});

const orNull = (value) => value || null;

/** The pass as sent. The Certifications boxes are left out when that step is unticked. */
export function passBody(form, etag) {
  const { examDate, voucherId, saveCertification, startRenewal } = form;
  const common = { etag, examDate, voucherId: orNull(voucherId), saveCertification };
  if (!saveCertification) return { ...common, startRenewal: false };
  return {
    ...common,
    startRenewal,
    expDate: orNull(form.expDate),
    renewalDate: orNull(form.renewalDate),
    ...(form.certificationId ? { certificationId: form.certificationId } : {}),
  };
}

export const failBody = ({ examDate, voucherId, retakeFrom }, etag) => ({
  etag,
  examDate,
  voucherId: orNull(voucherId),
  retakeFrom: orNull(retakeFrom),
});

/** A voucher as the pull-down names it. */
export const voucherName = (voucher, index) =>
  `Voucher ${index + 1}${voucher.label ? `: ${voucher.label}` : ''} (${voucher.status})`;

const CERTIFICATION_WORDS = Object.freeze({
  created: 'It is now on Certifications, hidden from the site.',
  updated: 'Its entry on Certifications is up to date. Whether the site shows it did not change.',
  skipped: 'Certifications was left as it is.',
});

/** What the pass did, one sentence each, from the record the server answered. */
export function passSummary(item) {
  const { certificationAction, renewalId } = item.transition ?? {};
  const said = ['Marked as passed.', CERTIFICATION_WORDS[certificationAction] ?? ''];
  if (renewalId) said.push('A renewal record is started. This record stays closed.');
  else if (certificationAction !== 'skipped') {
    said.push(
      'No renewal record was started: either its box was not ticked, or Certifications has no renewal day after this exam.'
    );
  }
  return said.filter(Boolean);
}

// ── the "how I passed" outline ────────────────────────────────────────────

/** The first line of every piece written after an exam. */
export const CONFIDENTIALITY_LINE =
  'Do not share exam questions or answers; describe how you prepared, not what was asked.';

const bullets = (rows, none) => (rows.length ? rows.map((row) => `- ${row}`) : [`- ${none}`]);

const session = ({ day, minutes }) => (minutes ? `${day}, ${minutes} minutes` : day);

/**
 * The outline a draft opens with once the exam is passed: the exam code, the
 * topic tags, the resources' labels, and the days and minutes of the study
 * sparks. NEVER a spark's text, a note, or where a voucher is: a draft is read
 * by editors, and those are the owner's private words.
 */
export function passOutline(item) {
  const study = item.study ?? {};
  const resources = list(study.resources)
    .map(({ label }) => label)
    .filter(Boolean);
  const sessions = [...list(study.sparks)]
    .sort((a, b) => String(a.day).localeCompare(String(b.day)))
    .map(session);
  return [
    CONFIDENTIALITY_LINE,
    '',
    '(Take the line above out before you publish.)',
    '',
    '## The exam',
    '',
    [item.name, item.examCode].filter(Boolean).join(', '),
    '',
    '## Why I took it',
    '',
    '## How I prepared',
    '',
    'Topics:',
    '',
    ...bullets(list(study.domains), 'your topics'),
    '',
    'What I used:',
    '',
    ...bullets(resources, 'your courses and pages'),
    '',
    'Study sessions:',
    '',
    ...bullets(sessions, 'your study days'),
    '',
    '## What helped most',
    '',
    '## What I would do differently',
    '',
  ].join('\n');
}

/** What "Draft a piece" opens with: the outline once passed, and a blank draft before that. */
export const draftFor = (item) =>
  item.status === 'passed'
    ? { suggestedTitle: `How I passed ${item.name}`.slice(0, 200), body: passOutline(item) }
    : {};
