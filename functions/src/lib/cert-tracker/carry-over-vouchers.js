/**
 * cert-tracker/carry-over-vouchers.js: **Move it here** for a voucher (#2436).
 * carry-over.js has the exams, the routes and the rules both share: nothing on
 * the old list is changed, and a thing is moved once.
 *
 * - A voucher goes into the record the owner picks, or into a new one. The
 *   record that took over the exam it pays for is suggested first.
 * - A voucher the owner typed into the record too, with the same name, last day
 *   and state, is linked and not added again, and what the record says of it
 *   stays as it is. One that an earlier move brought, or joined, is never
 *   linked again (`carriedVoucherIds`): two old vouchers can be twins. In doubt
 *   the voucher is added, because one shown twice is better than one lost.
 * - The record keeps the old id (`voucherPlanIds`), also after the voucher is
 *   taken off the record, so a voucher the owner removed is not offered again.
 * - NO CODE IS EVER COPIED. Any text here that is shaped like a code is left
 *   out, and the answer and the record's notes name the box, never the text.
 */
import { storedVoucher } from '../cert-plans/fields.js';
import { addDays, looksLikeVoucherCode, plainText, textCarriesCode } from './checks.js';
import { TrackerValidationError, validateFields } from './fields.js';
import { LIMITS, OPEN_STATUSES, PORTAL_CHECK_STEP_DAYS } from './lists.js';
import { newRecord, nextRecord, recordId } from './model.js';
import { fixedUuid } from './pass-certification.js';
import { AUDIT_ACTIONS, audit, lastLoggedFields, nowIso, today } from './route-kit.js';
import { sameCertification, sameWords } from './same-date.js';
import { createRecord, readRecord, readRecordAt, replaceRecord } from './store.js';
import { vouchersOf } from './vouchers.js';

const NO_NAME = 'Voucher from the Dates tab';
/**
 * The boxes of the old list that hold typed text, as the owner knows them, and
 * the rule each is held to: the strict one for the two the tracker keeps on
 * the voucher itself, the one for notes, where a link is ordinary, for the rest.
 */
const TYPED = Object.freeze({
  name: { words: 'name', isCode: looksLikeVoucherCode },
  covers: { words: 'what it pays for', isCode: textCarriesCode },
  codeAt: { words: 'where its code is', isCode: looksLikeVoucherCode },
  notes: { words: 'notes', isCode: textCarriesCode },
});

/**
 * A voucher of the old list without any text shaped like a code. `leftOut`
 * names the boxes that were emptied.
 */
export function safeVoucher(doc) {
  const voucher = { id: doc.id, ...storedVoucher(doc) };
  const held = Object.keys(TYPED).filter((box) => TYPED[box].isCode(voucher[box]));
  for (const box of held) voucher[box] = '';
  return { ...voucher, leftOut: held.map((box) => TYPED[box].words) };
}

const listOf = (record) => (Array.isArray(record.vouchers) ? record.vouchers : []);

function statusOf({ used, expiresOn }, day) {
  if (used) return 'used';
  return expiresOn && expiresOn < day ? 'expired' : 'live';
}

/** The state a voucher on a record is in today: one still marked live after its last day has run out. */
const stateOf = ({ status, expires }, day) => (status === 'live' ? statusOf({ used: false, expiresOn: expires }, day) : status);

/** This voucher as the owner typed it into the record: same name, last day and state, and not one a move brought or joined. */
const typedCopy = (record, voucher, day) =>
  listOf(record).find(
    (one) =>
      !(record.carriedVoucherIds ?? []).includes(one.id) &&
      (one.expires ?? '') === voucher.expiresOn &&
      stateOf(one, day) === statusOf(voucher, day) &&
      sameWords(one.label, voucher.name.slice(0, LIMITS.voucherLabel))
  );
const hasRoom = (record, voucher, day) => listOf(record).length < LIMITS.vouchers || Boolean(typedCopy(record, voucher, day));

/** The records that took over an exam this voucher pays for. */
const paidBy = (voucher, exams, taken) =>
  [...new Set(exams.filter((exam) => exam.voucherId === voucher.id).map(({ id }) => taken.get(id)).filter(Boolean))];

/** The record most likely meant, or null when two are as likely. */
function likely(records, voucher, { payers, day }) {
  const tests = [
    ({ id }) => payers.includes(id),
    (record) => Boolean(typedCopy(record, voucher, day)),
    (record) => sameCertification(voucher, record),
  ];
  const found = tests.map((test) => records.filter(test)).find((some) => some.length > 0) ?? [];
  return found.length === 1 ? found[0].id : null;
}

/** The vouchers still on the old list only, the first to run out first, each with the records it could go to. */
export async function vouchersToMove(ctx, { docs, exams, taken, records }) {
  const day = today(ctx);
  const waiting = docs.map(safeVoucher).filter(({ id }) => !taken.has(id));
  const open = new Map(records.map((record) => [record.id, record]));
  // An exam that was passed since is not among the open records, and its voucher still belongs to it.
  const closed = new Set(waiting.flatMap((voucher) => paidBy(voucher, exams, taken)).filter((id) => !open.has(id)));
  const read = new Map((await Promise.all([...closed].map((id) => readRecord(ctx.store, id)))).filter(Boolean).map((record) => [record.id, record]));
  return waiting
    .sort((a, b) => (a.expiresOn || '9999').localeCompare(b.expiresOn || '9999') || a.name.localeCompare(b.name))
    .map((voucher) => {
      const payers = paidBy(voucher, exams, taken);
      const fits = [...records, ...payers.map((id) => read.get(id)).filter(Boolean)].filter((record) => hasRoom(record, voucher, day));
      const { id, name, covers, expiresOn, used, leftOut } = voucher;
      return {
        id,
        name,
        covers,
        expiresOn,
        used,
        leftOut,
        suggestedId: likely(fits, voucher, { payers, day }),
        records: fits
          .map((record) => ({ id: record.id, etag: record._etag ?? null, name: record.name ?? '', examDate: record.dates?.examDate ?? null }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
    });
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
  const day = today(ctx);
  if (!hasRoom(current, voucher, day)) {
    throw new TrackerValidationError(`That record already has ${LIMITS.vouchers} vouchers, so nothing was moved. Pick another record, or a new one.`);
  }
  const linked = typedCopy(current, voucher, day);
  const kept = linked ?? asTrackerVoucher(voucher, { day, uuid: ctx.uuid });
  const fields = {
    vouchers: linked ? listOf(current) : [...listOf(current), kept],
    notes: notesWith(current.notes ?? '', extraNotes(voucher, linked)),
    voucherPlanIds: [...(current.voucherPlanIds ?? []), voucher.id],
    carriedVoucherIds: [...(current.carriedVoucherIds ?? []), kept.id],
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
  const kept = asTrackerVoucher(voucher, { day: today(ctx), uuid: ctx.uuid });
  const doc = newRecord({
    id: recordId(fixedUuid('voucher', voucher.id)),
    fields: { ...fields, vouchers: [kept], voucherPlanIds: [voucher.id], carriedVoucherIds: [kept.id] },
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
