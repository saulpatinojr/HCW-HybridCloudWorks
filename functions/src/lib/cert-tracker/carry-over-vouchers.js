/**
 * cert-tracker/carry-over-vouchers.js: **Move it here** for a voucher (#2436).
 * carry-over.js has the exams, the routes and the rules both share: nothing on
 * the old list is changed, and a thing is moved once.
 *
 * - A voucher goes into the record the owner picks, or into a new one. The
 *   record that took over the exam it pays for is suggested first.
 * - A voucher the record already has, by the same name and last day, is linked
 *   and not added a second time, and what the record says of it stays as it is.
 * - The record keeps the old id (`voucherPlanIds`), also after the voucher is
 *   taken off the record, so a voucher the owner removed is not offered again.
 * - NO CODE IS EVER COPIED. Any text here that is shaped like a code is left
 *   out, and the answer and the record's notes name the box, never the text.
 */
import { storedVoucher } from '../cert-plans/fields.js';
import { addDays, looksLikeVoucherCode, plainText } from './checks.js';
import { TrackerValidationError, validateFields } from './fields.js';
import { LIMITS, OPEN_STATUSES, PORTAL_CHECK_STEP_DAYS } from './lists.js';
import { newRecord, nextRecord, recordId } from './model.js';
import { fixedUuid } from './pass-certification.js';
import { AUDIT_ACTIONS, audit, lastLoggedFields, nowIso, today } from './route-kit.js';
import { sameCertification, sameWords } from './same-date.js';
import { createRecord, readRecord, readRecordAt, replaceRecord } from './store.js';
import { vouchersOf } from './vouchers.js';

const NO_NAME = 'Voucher from the Dates tab';
/** The boxes of the old list that hold typed text, as the owner knows them. */
const TYPED = Object.freeze({ name: 'name', covers: 'what it pays for', codeAt: 'where its code is', notes: 'notes' });

/**
 * A voucher of the old list without any text shaped like a code. `leftOut`
 * names the boxes that were emptied.
 */
export function safeVoucher(doc) {
  const voucher = { id: doc.id, ...storedVoucher(doc) };
  const held = Object.keys(TYPED).filter((box) => looksLikeVoucherCode(voucher[box]));
  for (const box of held) voucher[box] = '';
  return { ...voucher, leftOut: held.map((box) => TYPED[box]) };
}

const listOf = (record) => (Array.isArray(record.vouchers) ? record.vouchers : []);
/** This voucher on a record already: the same name and the same last day. Two that share only the name are two vouchers. */
const sameNamed = (record, voucher) =>
  listOf(record).find(
    ({ label, expires }) => (expires ?? '') === voucher.expiresOn && sameWords(label, voucher.name.slice(0, LIMITS.voucherLabel))
  );
const hasRoom = (record, voucher) => listOf(record).length < LIMITS.vouchers || Boolean(sameNamed(record, voucher));

/** The records that took over an exam this voucher pays for. */
const paidBy = (voucher, exams, taken) =>
  [...new Set(exams.filter((exam) => exam.voucherId === voucher.id).map(({ id }) => taken.get(id)).filter(Boolean))];

/** The record most likely meant, or null when two are as likely. */
function likely(records, voucher, payers) {
  const tests = [
    ({ id }) => payers.includes(id),
    (record) => Boolean(sameNamed(record, voucher)),
    (record) => sameCertification(voucher, record),
  ];
  const found = tests.map((test) => records.filter(test)).find((some) => some.length > 0) ?? [];
  return found.length === 1 ? found[0].id : null;
}

/** The vouchers still on the old list only, the first to run out first, each with the records it could go to. */
export async function vouchersToMove(ctx, { docs, exams, taken, records }) {
  const waiting = docs.map(safeVoucher).filter(({ id }) => !taken.has(id));
  const open = new Map(records.map((record) => [record.id, record]));
  // An exam that was passed since is not among the open records, and its voucher still belongs to it.
  const closed = new Set(waiting.flatMap((voucher) => paidBy(voucher, exams, taken)).filter((id) => !open.has(id)));
  const read = new Map((await Promise.all([...closed].map((id) => readRecord(ctx.store, id)))).filter(Boolean).map((record) => [record.id, record]));
  return waiting
    .sort((a, b) => (a.expiresOn || '9999').localeCompare(b.expiresOn || '9999') || a.name.localeCompare(b.name))
    .map((voucher) => {
      const payers = paidBy(voucher, exams, taken);
      const fits = [...records, ...payers.map((id) => read.get(id)).filter(Boolean)].filter((record) => hasRoom(record, voucher));
      const { id, name, covers, expiresOn, used, leftOut } = voucher;
      return {
        id,
        name,
        covers,
        expiresOn,
        used,
        leftOut,
        suggestedId: likely(fits, voucher, payers),
        records: fits
          .map((record) => ({ id: record.id, etag: record._etag ?? null, name: record.name ?? '', examDate: record.dates?.examDate ?? null }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
    });
}

function statusOf({ used, expiresOn }, day) {
  if (used) return 'used';
  return expiresOn && expiresOn < day ? 'expired' : 'live';
}

/** The voucher as the tracker keeps one, checked by the tracker's own rules. */
function asTrackerVoucher(voucher, { day, uuid }) {
  const status = statusOf(voucher, day);
  const [kept] = vouchersOf(
    [
      {
        label: voucher.name.slice(0, LIMITS.voucherLabel) || NO_NAME,
        obtainedVia: 'voucher',
        source: { kind: 'other', hint: voucher.codeAt },
        expires: voucher.expiresOn,
        // The tracker wants a day to look again for a voucher with no last day.
        portalCheckDate: status === 'live' && !voucher.expiresOn ? addDays(day, PORTAL_CHECK_STEP_DAYS) : null,
        status,
      },
    ],
    { uuid }
  );
  return kept;
}

/** What a tracker voucher has no box for, as lines for the record's notes; '' when there is nothing. */
function extraNotes(voucher, linked) {
  const lines = [
    voucher.name.length > LIMITS.voucherLabel && `Full name: ${voucher.name}`,
    voucher.covers && `What it pays for: ${voucher.covers}`,
    linked && voucher.used && linked.status !== 'used' && 'Marked as used there.',
    linked && voucher.codeAt && `Where its code is: ${voucher.codeAt}`,
    voucher.notes,
    voucher.leftOut.length > 0 && `Left out, because it looked like a voucher code: ${voucher.leftOut.join(', ')}.`,
  ].filter(Boolean);
  if (lines.length === 0) return '';
  return [`From the Dates tab, ${voucher.name.slice(0, LIMITS.voucherLabel) || NO_NAME}:`, ...lines].join('\n');
}

function notesWith(notes, extra) {
  if (!extra) return notes;
  const both = [notes, extra].filter(Boolean).join('\n\n');
  if (both.length > LIMITS.notes) {
    throw new TrackerValidationError(`With the voucher's notes, the record's notes would pass ${LIMITS.notes} characters. Shorten them, then move it.`);
  }
  return plainText(both, 'Notes', LIMITS.notes);
}

async function intoRecord(ctx, voucher, { id, etag, payers, user, context }) {
  const current = await readRecordAt(ctx.store, id, etag);
  if (!OPEN_STATUSES.includes(current.status) && !payers.includes(id)) {
    throw new TrackerValidationError('That record is finished, so nothing was moved. Pick another record, or a new one.');
  }
  if (!hasRoom(current, voucher)) {
    throw new TrackerValidationError(`That record already has ${LIMITS.vouchers} vouchers, so nothing was moved. Pick another record, or a new one.`);
  }
  const linked = sameNamed(current, voucher);
  const fields = {
    vouchers: linked ? listOf(current) : [...listOf(current), asTrackerVoucher(voucher, { day: today(ctx), uuid: ctx.uuid })],
    notes: notesWith(current.notes ?? '', extraNotes(voucher, linked)),
    voucherPlanIds: [...(current.voucherPlanIds ?? []), voucher.id],
  };
  const next = nextRecord({ current, fields, user, nowIso: nowIso(ctx) });
  const doc = await replaceRecord(ctx.store, next, etag);
  await audit(ctx, AUDIT_ACTIONS.updated, { user, context, doc: next, fields: lastLoggedFields(next) });
  return doc;
}

async function intoNewRecord(ctx, voucher, { user, context }) {
  const { certificationId } = voucher;
  const fields = validateFields(
    {
      kind: certificationId ? 'renewal' : 'earn',
      ...(certificationId ? { certificationId } : {}),
      name: voucher.name || NO_NAME,
      notes: notesWith('', extraNotes(voucher, null)),
    },
    { uuid: ctx.uuid }
  );
  const doc = newRecord({
    id: recordId(fixedUuid('voucher', voucher.id)),
    fields: { ...fields, vouchers: [asTrackerVoucher(voucher, { day: today(ctx), uuid: ctx.uuid })], voucherPlanIds: [voucher.id] },
    user,
    nowIso: nowIso(ctx),
  });
  const stored = await createRecord(ctx.store, doc);
  await audit(ctx, AUDIT_ACTIONS.created, { user, context, doc });
  return stored;
}

/** Move one voucher into the record `id` names at `etag`, or into a new one. */
export function moveVoucher(ctx, doc, { id, etag, exams, taken, user, context }) {
  const voucher = safeVoucher(doc);
  return id
    ? intoRecord(ctx, voucher, { id, etag, payers: paidBy(voucher, exams, taken), user, context })
    : intoNewRecord(ctx, voucher, { user, context });
}
