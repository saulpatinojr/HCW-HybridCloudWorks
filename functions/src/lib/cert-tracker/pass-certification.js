/**
 * cert-tracker/pass-certification.js: the Certifications half of **Mark as
 * passed** (#2436, T4a, design section 3, step 2).
 *
 * Which entry a pass belongs to, in this order:
 *   1. on a renewal, the entry the record is linked to;
 *   2. the entry an earlier press of the same button made (its id is worked
 *      out from the tracker record's), so a second try after a lost race
 *      finds it instead of making another;
 *   3. an entry with the same issuer and exam code. More than one: nothing is
 *      written and the owner picks.
 * With none of these a new entry is made.
 *
 * NEVER PUBLIC. A new entry is made with `display: false`, and a change to an
 * existing one never names `display`, so a pass cannot put a certification on
 * the public site. The owner ticks Display on Certifications, as today.
 *
 * Every write goes through the Certifications page's own rules and save code
 * (admin-crud/certifications.js), not a second copy of them.
 */
import { createHash } from 'node:crypto';

import { checkNewCertification, validateCertification } from '../admin-crud/certification-rules.js';
import { storeCertificationPatch, storeNewCertification } from '../admin-crud/certifications.js';
import { toCalendarDate } from '../admin-crud/cert-values.js';
import { certificationCode, certificationTechnology } from '../ambassador/import-readers.js';
import { isLostWriteRace } from '../cosmos-precondition.js';
import { fail } from './checks.js';
import { CERTIFICATIONS, toCertificationBlock } from './live-certification.js';
import { PassInterruptedError } from './results.js';

/** The most entries with one exam code a pass looks at. */
export const MATCHES_READ = 20;

/** An id that is always the same for one tracker record and one purpose, so a repeated press finds the first result. */
export function fixedUuid(purpose, recordId) {
  const hex = createHash('sha256').update(`${purpose}:${recordId}`).digest('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join('-');
}

const lower = (value) => String(value ?? '').trim().toLowerCase();

const MATCH_QUERY = `SELECT TOP ${MATCHES_READ} * FROM c WHERE LOWER(TRIM(c.code)) = @code OR LOWER(TRIM(c.Code)) = @code`;

/**
 * The entries with the record's issuer and exam code. Older entries keep the
 * issuer as a list and the code as `Code`; the Ambassador import's own readers
 * read both. A record with no vendor or no exam code matches none.
 */
export async function matchingCertifications(store, record) {
  const code = lower(record.examCode);
  const issuer = lower(certificationTechnology({ issuer: record.vendor }));
  if (!code || !issuer) return [];
  const rows = await store.queryDocs(CERTIFICATIONS, MATCH_QUERY, [{ name: '@code', value: code }]);
  return (Array.isArray(rows) ? rows : []).filter(
    (doc) => lower(certificationCode(doc)) === code && lower(certificationTechnology(doc)) === issuer
  );
}

/** The entry this pass belongs to: `{ existing }` (null for none), or `{ choose }` when the owner has to pick. */
async function entryFor(store, record, { ownId, chosenId }) {
  const linkedId = record.kind === 'renewal' ? record.certificationId : null;
  for (const id of [linkedId, ownId].filter(Boolean)) {
    const known = await store.readDoc(CERTIFICATIONS, id, id);
    if (known) return { existing: known };
  }
  const matches = await matchingCertifications(store, record);
  if (chosenId) {
    const picked = matches.find((doc) => doc.id === chosenId);
    if (!picked) fail('That entry is no longer on Certifications under this exam code. Reload the record and try again.');
    return { existing: picked };
  }
  if (matches.length > 1) return { choose: matches.map(toCertificationBlock) };
  return { existing: matches[0] ?? null };
}

/** What a pass writes to the entry: the day it was earned, and the two later days when the owner gave them. */
const earnedFields = ({ examDate, expDate, renewalDate }) => ({
  issueDate: examDate,
  ...(expDate ? { expDate } : {}),
  ...(renewalDate ? { renewalDate } : {}),
});

/** The value of a certification check, or a refusal saying why, before anything is written. */
function accepted(checked) {
  if (checked.error) fail(`Certifications would not take this, so nothing was saved: ${checked.error}.`);
  return checked.value;
}

async function updateEntry(ctx, existing, { days, user, context }) {
  const expires = toCalendarDate(existing.expDate);
  if (!days.expDate && expires && expires < days.issueDate) {
    fail('The entry on Certifications ran out before this exam day. Give its new expiry day.');
  }
  const value = accepted(validateCertification(days, existing));
  try {
    return { action: 'updated', doc: await storeCertificationPatch(ctx, { existing, value, user, context }) };
  } catch (error) {
    if (isLostWriteRace(error)) throw new PassInterruptedError();
    throw error;
  }
}

async function createEntry(ctx, record, { id, days, user, context }) {
  const value = accepted(
    checkNewCertification({
      name: record.name,
      ...(record.vendor ? { issuer: record.vendor } : {}),
      ...(record.examCode ? { code: record.examCode } : {}),
      ...days,
      // Active, as a new entry made on the page is, and hidden, which is what differs.
      certState: true,
      display: false,
    })
  );
  const doc = await storeNewCertification(ctx, { id, value, user, context });
  return { action: 'created', doc };
}

/**
 * Create or update the hidden entry for a pass.
 *
 * @returns {Promise<{ choose: object[] } | { action: 'created'|'updated', id: string, renewalDate: string|null }>}
 */
export async function saveCertificationFor(ctx, record, { choices, user, context }) {
  const ownId = fixedUuid('certification', record.id);
  const { existing, choose } = await entryFor(ctx.store, record, { ownId, chosenId: choices.chosenId });
  if (choose) return { choose };
  const write = { days: earnedFields(choices), user, context };
  const { action, doc } = existing
    ? await updateEntry(ctx, existing, write)
    : await createEntry(ctx, record, { ...write, id: ownId });
  return { action, id: doc.id, renewalDate: toCalendarDate(doc.renewalDate) };
}
