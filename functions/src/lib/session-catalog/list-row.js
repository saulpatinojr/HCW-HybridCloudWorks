/**
 * session-catalog/list-row.js — an entry as one row of the Session Catalog's
 * list. Pure: no I/O and no logging. The whole entry is ./model.js toView.
 */
import { profileSummary } from './profile-view.js';

/** One row of the list: enough to find an entry, none of its long text. */
export function toSummary(doc) {
  return {
    catalogId: doc.id,
    title: doc.title ?? '',
    status: doc.status ?? 'primary',
    sessionFormat: doc.sessionFormat ?? null,
    level: doc.level ?? null,
    durations: Array.isArray(doc.durations) ? doc.durations : [],
    tracks: Array.isArray(doc.tracks) ? doc.tracks : [],
    version: doc.version ?? 1,
    updatedAt: doc.updatedAt ?? null,
    ...profileSummary(doc),
  };
}
