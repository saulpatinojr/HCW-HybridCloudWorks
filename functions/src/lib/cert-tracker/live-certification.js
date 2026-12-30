/**
 * cert-tracker/live-certification.js: the linked Certifications record, read
 * live each time a tracker record is answered (#2436, design "Read live,
 * never copied").
 *
 * The Certifications page owns a certification once it is earned: its name,
 * issuer, dates and whether the site displays it. The tracker keeps only the
 * record's id (`certificationId`) and reads these fields from it on every
 * answer. Nothing is written back, and nothing is copied into the tracker
 * record, so the two cannot drift ("A record is kept once", .claude/CLAUDE.md).
 */
import { toCalendarDate } from '../admin-crud/cert-values.js';

export const CERTIFICATIONS = 'certifications';

/** The fields the `certification` block carries, and nothing else of the record. */
export const LIVE_FIELDS = Object.freeze(['name', 'issuer', 'issueDate', 'expDate', 'renewalDate', 'display']);

/** The most linked records one list or deadlines answer reads renewal days for. */
export const MAX_RENEWAL_READS = 500;

/** A stored value as one name: trimmed text, or the first such text of a list (older records keep a list). */
function firstName(value) {
  for (const item of Array.isArray(value) ? value : [value]) {
    if (typeof item === 'string' && item.trim()) return item.trim();
  }
  return '';
}

/** The `certification` block from a Certifications document. */
export function toCertificationBlock(doc) {
  return {
    id: doc.id,
    name: firstName(doc.name ?? doc.Name),
    issuer: firstName(doc.issuer),
    issueDate: toCalendarDate(doc.issueDate ?? doc.issue_date),
    expDate: toCalendarDate(doc.expDate),
    renewalDate: toCalendarDate(doc.renewalDate),
    display: doc.display === true,
  };
}

/** The linked record's block, or null when there is no link or the record is gone. */
export async function readLiveCertification(store, certificationId) {
  if (!certificationId) return null;
  const doc = await store.readDoc(CERTIFICATIONS, certificationId, certificationId);
  return doc ? toCertificationBlock(doc) : null;
}

const RENEWAL_QUERY = `SELECT TOP ${MAX_RENEWAL_READS} c.id, c.renewalDate FROM c WHERE ARRAY_CONTAINS(@ids, c.id)`;

/**
 * The renewal day of each linked Certifications record, in one query.
 * A record that is gone has no entry.
 *
 * @returns {Promise<Map<string, string|null>>}
 */
export async function readRenewalDates(store, certificationIds) {
  const ids = [...new Set(certificationIds.filter(Boolean))].slice(0, MAX_RENEWAL_READS);
  if (ids.length === 0) return new Map();
  const rows = await store.queryDocs(CERTIFICATIONS, RENEWAL_QUERY, [{ name: '@ids', value: ids }]);
  return new Map((Array.isArray(rows) ? rows : []).map((row) => [row.id, toCalendarDate(row.renewalDate)]));
}
