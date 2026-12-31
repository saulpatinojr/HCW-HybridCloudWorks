/**
 * cert-tracker/carry-over.js: **Move it here** (#2436). Takes a booked exam or
 * a voucher from the old list on Certifications (the Dates tab, until it was
 * retired) into the tracker. This file has the exams, with their day, hours,
 * time zone, place and notes, and the two routes; carry-over-vouchers.js has
 * the vouchers.
 *
 * The owner decided this on 2026-12-30 ("Move the exam details"): the tracker
 * keeps an exam's hours, zone and place, and the old list's exams move here.
 *
 * NOTHING ON THE OLD LIST IS CHANGED OR DELETED. It stays as a safety copy,
 * and in the backup. The record keeps that copy's id
 * (`exam.planId`), and with it the Calendar and Outlook show the exam once.
 *
 * - The owner picks the record, or a new one is made. Only a record that
 *   could be this exam is offered: open, and with no exam day, the same day,
 *   or a failed one waiting for its retake.
 * - What the record already says is never written over: hours typed here stay,
 *   and so does a place. Only a missing end is filled in, when the start is
 *   the same.
 * - The voucher an exam was booked with is moved on its own, and the exam's
 *   record is then suggested for it.
 * - It is moved once. A new record's id is worked out from the exam's, and an
 *   exam already moved is refused, so a second press makes nothing twice. Two
 *   tabs that move one at the same moment into two DIFFERENT records can both
 *   succeed; it is then on both, and the owner takes one off.
 */
import { storedExam as storedPlan } from '../cert-plans/fields.js';
import { isPlanId, listPlans, readPlan } from '../cert-plans/store.js';
import { AuthoredError } from '../http/error-response.js';
import { DEFAULT_TIME_ZONE } from '../wall-time.js';
import { NO_EXAM, examOf, storedExam } from './exam-details.js';
import { plainText, textCarriesCode } from './checks.js';
import { TrackerValidationError, checkStatus, validateFields } from './fields.js';
import { LIMITS } from './lists.js';
import { newRecord, nextRecord, recordId } from './model.js';
import { fixedUuid } from './pass-certification.js';
import { moveVoucher, vouchersToMove } from './carry-over-vouchers.js';
import { sameCertification } from './same-date.js';
import { AUDIT_ACTIONS, Refusal, audit, idOf, lastLoggedFields, nowIso, readBody, readEtag, reply, viewOf } from './route-kit.js';
import { createRecord, listOpenRecords, readRecordAt, replaceRecord, takenOverPlans } from './store.js';

const GONE = 'That is no longer on the old list, or is an exam that is no longer booked. Reload the page.';
const NOT_THIS_ONE = 'That record has another exam day, so nothing was moved. Pick another record, or a new one.';

export class AlreadyMovedError extends AuthoredError {
  constructor() {
    super('That was moved here already, so nothing was changed. Reload the page to see its record.', {
      code: 'ALREADY_MOVED',
      status: 409,
    });
  }
}

/** Whether a record could be this exam: it has no exam day, this one, or a failed exam behind it. */
function couldBe(record, plan) {
  const day = record.dates?.examDate ?? null;
  return !day || day === plan.date || (record.status === 'failed' && day < plan.date);
}

/** The record most likely meant: about the same certification, one on the same day first; none when two are as likely. */
function likely(records, plan) {
  const about = records.filter((record) => sameCertification(plan, record));
  const sameDay = about.filter((record) => record.dates?.examDate === plan.date);
  const best = sameDay.length ? sameDay : about;
  return best.length === 1 ? best[0].id : null;
}

const NO_NAME = 'Exam from the Dates tab';

/** The exam without text the tracker would refuse as a voucher code. `leftOut` names what was emptied; the notes say so. */
function safeExam(plan) {
  const held = ['name', 'place', 'notes'].filter((box) => textCarriesCode(plan[box]));
  if (held.length === 0) return { ...plan, leftOut: held };
  const emptied = Object.fromEntries(held.map((box) => [box, box === 'name' ? NO_NAME : '']));
  const said = `Left out from the Dates tab, because it looked like a voucher code: ${held.join(', ')}.`;
  return { ...plan, ...emptied, notes: [emptied.notes ?? plan.notes, said].filter(Boolean).join('\n\n'), leftOut: held };
}

/** A booked exam of the old list, with its id, or null. */
function bookedPlan(doc) {
  const plan = doc ? { id: doc.id, ...storedPlan(doc) } : null;
  return plan && plan.status === 'booked' && plan.date && plan.name ? safeExam(plan) : null;
}

/**
 * GET: what is on the old list only: the booked exams, soonest first, and the
 * vouchers, each with the records it could go to.
 */
export async function examsToMove(ctx) {
  const [docs, voucherDocs, taken, records] = await Promise.all([
    listPlans(ctx.store, 'exams'),
    listPlans(ctx.store, 'vouchers'),
    takenOverPlans(ctx.store),
    listOpenRecords(ctx.store),
  ]);
  const items = docs
    .map(bookedPlan)
    .filter((plan) => plan && !taken.has(plan.id))
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name))
    .map((plan) => {
      const open = records.filter((record) => couldBe(record, plan));
      const { id, name, date, startTime, endTime, timeZone, place, voucherId, leftOut } = plan;
      return {
        id,
        name,
        date,
        startTime,
        endTime,
        timeZone,
        place,
        hasVoucher: Boolean(voucherId),
        leftOut,
        suggestedId: likely(open, plan),
        records: open
          .map((record) => ({ id: record.id, etag: record._etag ?? null, name: record.name ?? '', examDate: record.dates?.examDate ?? null }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
    });
  const vouchers = await vouchersToMove(ctx, { docs: voucherDocs, exams: docs, taken, records });
  return reply(200, { ok: true, items, vouchers });
}

/** Whether the record has hours of its own to keep: not when the exam's are the same ones with an end. */
const hasOwnHours = (kept, plan) =>
  Boolean(kept.startTime) && (Boolean(kept.endTime) || kept.startTime !== plan.startTime || kept.timeZone !== (plan.timeZone || DEFAULT_TIME_ZONE));

/** The exam's own details, with what the record already says of it kept. A retake keeps nothing of the exam before it. */
function detailsFrom(plan, record) {
  const isRetake = Boolean(record?.dates?.examDate) && record.dates.examDate !== plan.date;
  const before = storedExam(record);
  const kept = isRetake ? NO_EXAM : before;
  const hours = hasOwnHours(kept, plan) ? kept : plan;
  const { startTime, endTime, timeZone } = hours;
  const details = examOf(
    // The old list's exams go to the owner's Outlook, so this one keeps going.
    { startTime, endTime, timeZone, place: kept.place || plan.place, onOutlook: true },
    { examDate: plan.date }
  );
  return { ...details, planId: plan.id, earlierPlanIds: [...before.earlierPlanIds, before.planId].filter(Boolean) };
}

/** The record's notes with the exam's under them, unless they are there already. */
function notesWith(record, plan) {
  const notes = record.notes ?? '';
  if (!plan.notes || notes.includes(plan.notes)) return notes;
  const both = [notes, plan.notes].filter(Boolean).join('\n\n');
  if (both.length > LIMITS.notes) {
    throw new TrackerValidationError(`With the exam's notes, the record's notes would pass ${LIMITS.notes} characters. Shorten them, then move it.`);
  }
  // The tracker's own check, now: notes it would refuse later would stop every save of this record.
  return plainText(both, 'Notes', LIMITS.notes);
}

/** A failed exam on this same day already has its result, so only its details move; any other record is now booked. */
const statusWith = (record, plan) => (record.status === 'failed' && record.dates?.examDate === plan.date ? 'failed' : 'scheduled');

async function intoRecord(ctx, plan, { id, etag, user, context }) {
  const current = await readRecordAt(ctx.store, id, etag);
  if (!couldBe(current, plan)) throw new TrackerValidationError(NOT_THIS_ONE);
  const status = statusWith(current, plan);
  checkStatus({ from: current.status, to: status, kind: current.kind, examDate: plan.date });
  const fields = {
    dates: { ...current.dates, examDate: plan.date },
    exam: detailsFrom(plan, current),
    status,
    notes: notesWith(current, plan),
  };
  const next = nextRecord({ current, fields, user, nowIso: nowIso(ctx) });
  const doc = await replaceRecord(ctx.store, next, etag);
  await audit(ctx, AUDIT_ACTIONS.updated, { user, context, doc: next, fields: lastLoggedFields(next) });
  return doc;
}

/** A new record for the exam: renewing the certification it names, or working toward one not held yet. */
async function intoNewRecord(ctx, plan, { user, context }) {
  const { certificationId, name, date, notes } = plan;
  const fields = validateFields(
    {
      kind: certificationId ? 'renewal' : 'earn',
      ...(certificationId ? { certificationId } : {}),
      name,
      notes,
      status: 'scheduled',
      dates: { examDate: date },
    },
    { uuid: ctx.uuid }
  );
  const id = recordId(fixedUuid('exam', plan.id));
  const doc = newRecord({ id, fields: { ...fields, exam: detailsFrom(plan, null) }, user, nowIso: nowIso(ctx) });
  const stored = await createRecord(ctx.store, doc);
  await audit(ctx, AUDIT_ACTIONS.created, { user, context, doc });
  return stored;
}

async function moveOneVoucher(ctx, planId, { taken, target, user, context }) {
  const [doc, exams] = await Promise.all([readPlan(ctx.store, 'vouchers', planId), listPlans(ctx.store, 'exams')]);
  if (!doc) throw new Refusal(404, 'NOT_FOUND', GONE);
  return moveVoucher(ctx, doc, { ...target, exams, taken, user, context });
}

async function moveOneExam(ctx, planId, { target, user, context }) {
  const plan = bookedPlan(await readPlan(ctx.store, 'exams', planId));
  if (!plan) throw new Refusal(404, 'NOT_FOUND', GONE);
  return target.id ? intoRecord(ctx, plan, { ...target, user, context }) : intoNewRecord(ctx, plan, { user, context });
}

/** POST { planId, recordId?, etag? }: move one exam or one voucher into that record, or into a new one. */
export async function moveExam(ctx, request, context, user) {
  const body = await readBody(request);
  const isVoucher = isPlanId('vouchers', body.planId);
  if (!isVoucher && !isPlanId('exams', body.planId)) throw new Refusal(404, 'NOT_FOUND', GONE);
  const taken = await takenOverPlans(ctx.store);
  if (taken.has(body.planId)) throw new AlreadyMovedError();
  const target = body.recordId ? { id: idOf({ params: { id: body.recordId } }), etag: readEtag(body) } : { id: null };
  const doc = await (isVoucher ? moveOneVoucher : moveOneExam)(ctx, body.planId, { taken, target, user, context });
  return reply(200, { ok: true, item: await viewOf(ctx, doc) });
}
