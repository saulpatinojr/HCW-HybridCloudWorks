/**
 * cert-tracker/fail.js: **Record a fail** (#2436, T4a, design section 3).
 *
 * Adds the attempt with the first day a retake is allowed, marks the voucher
 * it used, and sets `failed`. The retake is a new attempt on the same record,
 * which the owner moves back to studying or scheduled with an ordinary save.
 */
import { nextRecord } from './model.js';
import { checkScheduled, fieldsAfter, readFail } from './results.js';
import { AUDIT_ACTIONS, audit, lastLoggedFields, nowIso, today } from './route-kit.js';
import { readRecordAt, replaceRecord } from './store.js';

/** @returns {Promise<{ doc: object }>} the stored record after the fail */
export async function failRecord(ctx, { id, etag, body, user, context }) {
  const current = await readRecordAt(ctx.store, id, etag, (record) => checkScheduled(record, 'failed'));
  const { examDate, retakeFrom, voucherId } = readFail(body, { record: current, today: today(ctx) });
  const attempt = { id: `a_${ctx.uuid()}`, examDate, result: 'failed', retakeFrom, voucherId };
  const next = nextRecord({ current, fields: fieldsAfter(current, attempt), user, nowIso: nowIso(ctx) });
  const doc = await replaceRecord(ctx.store, next, etag);
  await audit(ctx, AUDIT_ACTIONS.failed, { user, context, doc: next, fields: lastLoggedFields(next) });
  return { doc };
}
