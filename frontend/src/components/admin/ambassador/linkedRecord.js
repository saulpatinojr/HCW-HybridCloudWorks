/**
 * An evidence row that is a link to a record on another Page (a
 * certification, a talk, a live piece), as the server answers it: the
 * record's facts read live, and a `source` block that says how the read
 * went (functions/src/lib/ambassador/live-source.js).
 *
 * The record owns its facts, so the row's boxes for them are read-only and
 * are edited on the record's own Page. The row owns the filing (programs,
 * requirement, verification, notes, reach, its own files).
 *
 * A server from before this sends no `source` block. `linkedRecord` then
 * answers null and every screen behaves as it did: the boxes can be typed
 * in and the save sends them.
 */
import { evidenceSourceHref } from '@/lib/itemLinks';
import { sourceLabel } from './ambassadorModel';

const list = (value) => (Array.isArray(value) ? value : []);

/**
 * @param {object|null} item an evidence row
 * @returns {null | { found: boolean, owned: Set<string>, changed: boolean, links: object[],
 *   files: object[], href: string|null, page: string, filed: object|null }}
 */
export function linkedRecord(item) {
  const source = item?.source;
  if (!source || typeof source !== 'object' || !item.sourceId) return null;
  return {
    found: source.found === true,
    owned: new Set(source.found === true ? list(source.owned) : []),
    changed: source.changedSinceFiled === true,
    links: list(source.links).filter((link) => link?.url),
    files: list(source.files).filter((file) => file?.vault?.documentId),
    href: evidenceSourceHref(item),
    page: sourceLabel(item.sourceModule),
    filed: item.snapshot || null,
  };
}

/** The payload of a save without the fields that are the record's: they are not the row's to change. */
export function withoutRecordFields(payload, record) {
  if (!record) return payload;
  return Object.fromEntries(Object.entries(payload).filter(([key]) => !record.owned.has(key)));
}

/** "“Old title” (2026-03-02)": what the record said when the row was filed. */
export function filedWords(filed) {
  if (!filed?.title) return '';
  return `“${filed.title}”${filed.date ? ` (${filed.date})` : ''}`;
}
