/**
 * community-days/collector.js: the community events the owner marked on
 * Speaking › Events to apply to, as a Calendar source. Until this the
 * Calendar showed only talks typed on the Speaking page, so an event the
 * owner had marked was missing from it.
 *
 * Two kinds, read from the owner's own note on each event (notes.js), which
 * keeps the event's days after it has left the directory:
 *  - `cfp-deadline`: the day the call for speakers closes, for an event
 *    marked Interested. Once applied, that day no longer matters.
 *  - `opportunity`: the event's days, for one marked Applied or Accepted.
 *
 * An event that is also a talk on the Speaking page is left to that talk, so
 * it is on the Calendar once. Notes, costs and the estimate are never read.
 */
import { PER_SOURCE_LIMIT, inWindow, item, toInstant } from '../calendar/items.js';
import { ADMIN_CONFIG_PARTITION } from '../cosmos-client.js';
import { CONTAINER, NOTE_DOC_TYPE, eventSnapshot } from './notes.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const HREF = '/admin/speaking?tab=apply';

/** A talk's words for each mark, so both read the same on the Calendar. */
const STATUS = Object.freeze({
  applied: { status: 'pending', label: 'PENDING', talkStatus: 'proposed' },
  accepted: { status: 'approved', label: 'APPROVED', talkStatus: 'accepted' },
});

const nameKey = (value) => String(value ?? '').trim().toLowerCase();

function overlaps(start, end, { from, to }) {
  return Date.parse(start.iso) < to.getTime() && Date.parse(end.iso) + DAY_MS > from.getTime();
}

function itemsOf(note, window, talks) {
  const event = eventSnapshot(note.event);
  if (!event || talks.has(`${nameKey(event.title)}|${event.startDate}`)) return [];
  const common = { href: HREF, sourceId: note.id, sourceCollection: CONTAINER };
  if (note.status === 'interested') {
    const closes = toInstant(event.callCloses);
    if (!closes || !inWindow(closes, window.from, window.to)) return [];
    return [
      item({
        ...common,
        id: `opportunity:${note.id}:cfp`,
        kind: 'cfp-deadline',
        title: `CFP deadline: ${event.title}`,
        start: closes.iso,
        allDay: true,
        status: 'deadline',
        meta: { deadline: 'cfp', talkStatus: null, label: 'PENDING' },
      }),
    ];
  }
  const start = toInstant(event.startDate);
  const end = toInstant(event.endDate);
  if (!STATUS[note.status] || !overlaps(start, end, window)) return [];
  const { status, label, talkStatus } = STATUS[note.status];
  return [
    item({
      ...common,
      id: `opportunity:${note.id}`,
      kind: 'opportunity',
      title: event.title,
      start: start.iso,
      end: end.iso > start.iso ? end.iso : null,
      allDay: true,
      status,
      meta: { label, talkStatus, location: [event.city, event.region, event.country].filter(Boolean).join(', ') || null },
    }),
  ];
}

/** The marked events in the window that are not already talks. */
export async function collectOpportunities({ store, from, to }) {
  const notes = await store.queryDocs(
    CONTAINER,
    `SELECT TOP ${PER_SOURCE_LIMIT} c.id, c.status, c.event FROM c WHERE c.configScope = @scope AND c.docType = @type AND c.status IN ('interested', 'applied', 'accepted')`,
    [
      { name: '@scope', value: ADMIN_CONFIG_PARTITION },
      { name: '@type', value: NOTE_DOC_TYPE },
    ],
    { partitionKey: ADMIN_CONFIG_PARTITION }
  );
  if (!Array.isArray(notes) || notes.length === 0) return [];
  // Every dated talk, not the window's: an event that runs into the window started before it.
  const rows = await store.queryDocs(
    'speakerevents',
    `SELECT TOP ${PER_SOURCE_LIMIT} c.eventName, c.name, c.date FROM c WHERE IS_STRING(c.date)`,
    []
  );
  const talks = new Set((rows || []).map((row) => `${nameKey(row.eventName || row.name)}|${String(row.date).slice(0, 10)}`));
  return notes.flatMap((note) => itemsOf(note, { from, to }, talks));
}
