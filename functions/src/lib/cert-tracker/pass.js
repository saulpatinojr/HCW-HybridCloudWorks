/**
 * cert-tracker/pass.js: **Mark as passed** (#2436, T4a, design section 3).
 *
 * In this order, so a press that is cut short can simply be made again:
 *   1. everything sent is checked, and a record already passed is refused;
 *   2. the Certifications entry is created or updated, hidden
 *      (pass-certification.js);
 *   3. the renewal record is started, when the owner left it ticked and the
 *      entry has a renewal day still to come (on a renewal, only a new day
 *      given now counts). Its id is worked out from this record's, so it is
 *      made once;
 *   4. this record is marked passed, under the version the page read. It is
 *      written last because a passed record cannot be passed again.
 *
 * The passed record stays closed; the renewal is a record of its own.
 */
import { isAuthoredError } from '../http/error-response.js';
import { validateFields } from './fields.js';
import { newRecord, nextRecord, recordId } from './model.js';
import { fixedUuid, saveCertificationFor } from './pass-certification.js';
import { PassInterruptedError, checkScheduled, fieldsAfter, readPass } from './results.js';
import { AUDIT_ACTIONS, audit, lastLoggedFields, nowIso, today } from './route-kit.js';
import { createRecord, readRecordAt, replaceRecord } from './store.js';

const isConflict = (error) => isAuthoredError(error) && error.code === 'CONFLICT';

/**
 * The day the renewal record is for. On a renewal only a day given now counts:
 * the entry still carries the one just renewed, which is still to come when
 * the exam was passed early.
 */
const renewalDayAfter = (record, { choices, certification }) =>
  record.kind === 'renewal' ? choices.renewalDate : certification.renewalDate;

/** The renewal record of a passed one, or null when none is wanted or its renewal day is not known. */
async function startRenewal(ctx, record, { choices, certification, user, context }) {
  if (!choices.startRenewal || !certification) return null;
  const due = renewalDayAfter(record, { choices, certification });
  if (!due || due <= choices.examDate) return null;
  const { name, vendor, examCode } = record;
  const fields = validateFields({ kind: 'renewal', name, vendor, examCode, certificationId: certification.id }, { uuid: ctx.uuid });
  const id = recordId(fixedUuid('renewal', record.id));
  const doc = { ...newRecord({ id, fields, user, nowIso: nowIso(ctx) }), previousId: record.id };
  try {
    await createRecord(ctx.store, doc);
  } catch (error) {
    // An earlier press made it already: that one is the renewal record.
    if (isConflict(error)) return id;
    throw error;
  }
  await audit(ctx, AUDIT_ACTIONS.created, { user, context, doc });
  return id;
}

/** What the pass did, kept on the record. The two offers are stamped because the dialog's last screen shows them once. */
const transitionOf = (record, { at, certification, renewalId }) => ({
  passedAt: at,
  certificationAction: certification?.action ?? 'skipped',
  renewalId,
  notionSuggestedAt: record.notionUrl ? at : null,
  ambassadorOfferedAt: record.ambassadorProgramId ? at : null,
});

/** The last step: this record passed, or a plain sentence when another write got in first. */
async function writePassed(ctx, next, etag) {
  try {
    return await replaceRecord(ctx.store, next, etag);
  } catch (error) {
    if (isConflict(error)) throw new PassInterruptedError();
    throw error;
  }
}

/**
 * @returns {Promise<{ choose: object[] } | { doc: object }>} `choose` when more
 *   than one Certifications entry matches and nothing was written
 */
export async function passRecord(ctx, { id, etag, body, user, context }) {
  const current = await readRecordAt(ctx.store, id, etag, (record) => checkScheduled(record, 'passed'));
  const choices = readPass(body, { record: current, today: today(ctx) });
  const certification = choices.saveCertification
    ? await saveCertificationFor(ctx, current, { choices, user, context })
    : null;
  if (certification?.choose) return { choose: certification.choose };
  const renewalId = await startRenewal(ctx, current, { choices, certification, user, context });

  const { examDate, voucherId } = choices;
  const attempt = { id: `a_${ctx.uuid()}`, examDate, result: 'passed', retakeFrom: null, voucherId };
  const at = nowIso(ctx);
  const fields = {
    ...fieldsAfter(current, attempt),
    certificationId: certification?.id ?? current.certificationId ?? null,
    transition: transitionOf(current, { at, certification, renewalId }),
  };
  const next = nextRecord({ current, fields, user, nowIso: at });
  const doc = await writePassed(ctx, next, etag);
  await audit(ctx, AUDIT_ACTIONS.passed, { user, context, doc: next, fields: lastLoggedFields(next) });
  return { doc };
}
