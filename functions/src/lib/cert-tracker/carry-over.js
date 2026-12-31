/**
 * cert-tracker/carry-over.js: **Move it here** (#2436). Takes a booked exam
 * from the Dates tab of Certifications into the tracker with its day, hours,
 * time zone, place and notes, so nothing is typed again and nothing is lost.
 *
 * The owner decided this on 2026-12-30 ("Move the exam details"): the tracker
 * keeps an exam's hours, zone and place, and the Dates tab's exams move here.
 *
 * NOTHING ON THE DATES TAB IS CHANGED OR DELETED. Its copy stays as it is
 * until the owner deletes it there. The record keeps that copy's id
 * (`exam.planId`), and with it the Calendar and Outlook show the exam once.
 *
 * - The owner picks the record, or a new one is made. Only a record that
 *   could be this exam is offered: open, and with no exam day, the same day,
 *   or a failed one waiting for its retake.
 * - What the record already says is never written over: hours typed here stay,
 *   and so does a place. Only a missing end is filled in, when the start is
 *   the same.
 * - The voucher an exam was booked with stays on the Dates tab, with the rest
 *   of the vouchers there; the page says so.
 * - It is moved once. A new record's id is worked out from the exam's, and an
 *   exam already moved is refused, so a second press makes nothing twice.
 */
import { storedExam as storedPlan } from '../cert-plans/fields.js';
import { isPlanId, listPlans, readPlan } from '../cert-plans/store.js';
import { AuthoredError } from '../http/error-response.js';
import { DEFAULT_TIME_ZONE } from '../wall-time.js';
import { NO_EXAM, examOf, storedExam } from './exam-details.js';
import { plainText } from './checks.js';
import { TrackerValidationError, checkStatus, validateFields } from './fields.js';
import { LIMITS } from './lists.js';
import { newRecord, nextRecord, recordId } from './model.js';
import { fixedUuid } from './pass-certification.js';
import { sameCertification } from './same-date.js';
import { AUDIT_ACTIONS, Refusal, audit, idOf, lastLoggedFields, nowIso, readBody, readEtag, reply, viewOf } from './route-kit.js';
import { createRecord, listOpenRecords, readRecordAt, replaceRecord, takenOverExams } from './store.js';

const GONE = 'That exam is no longer on the Dates tab, or is no longer booked. Reload the page.';
const NOT_THIS_ONE = 'That record has another exam day, so nothing was moved. Pick another record, or a new one.';

export class AlreadyMovedError extends AuthoredError {
  constructor() {
    super('That exam was moved here already, so nothing was changed. Reload the page to see its record.', {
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

/** A booked exam of the Dates tab, with its id, or null. */
function bookedPlan(doc) {
  const plan = doc ? { id: doc.id, ...storedPlan(doc) } : null;
  return plan && plan.status === 'booked' && plan.date && plan.name ? plan : null;
}

/** GET: the booked exams still on the Dates tab only, soonest first, each with the records it could go to. */
export async function examsToMove(ctx) {
  const [docs, taken, records] = await Promise.all([
    listPlans(ctx.store, 'exams'),
    takenOverExams(ctx.store),
    listOpenRecords(ctx.store),
  ]);
  const items = docs
    .map(bookedPlan)
    .filter((plan) => plan && !taken.has(plan.id))
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name))
    .map((plan) => {
      const open = records.filter((record) => couldBe(record, plan));
      const { id, name, date, startTime, endTime, timeZone, place, voucherId } = plan;
      return {
        id,
        name,
        date,
        startTime,
        endTime,
        timeZone,
        place,
        hasVoucher: Boolean(voucherId),
        suggestedId: likely(open, plan),
        records: open
          .map((record) => ({ id: record.id, etag: record._etag ?? null, name: record.name ?? '', examDate: record.dates?.examDate ?? null }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
    });
  return reply(200, { ok: true, items });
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
    // The Dates tab's exams go to the owner's Outlook, so this one keeps going.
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

/** POST { planId, recordId?, etag? }: move one exam into that record, or into a new one. */
export async function moveExam(ctx, request, context, user) {
  const body = await readBody(request);
  if (!isPlanId('exams', body.planId)) throw new Refusal(404, 'NOT_FOUND', GONE);
  const [plan, taken] = await Promise.all([
    readPlan(ctx.store, 'exams', body.planId).then(bookedPlan),
    takenOverExams(ctx.store),
  ]);
  if (taken.has(body.planId)) throw new AlreadyMovedError();
  if (!plan) throw new Refusal(404, 'NOT_FOUND', GONE);
  const doc = body.recordId
    ? await intoRecord(ctx, plan, { id: idOf({ params: { id: body.recordId } }), etag: readEtag(body), user, context })
    : await intoNewRecord(ctx, plan, { user, context });
  return reply(200, { ok: true, item: await viewOf(ctx, doc) });
}
