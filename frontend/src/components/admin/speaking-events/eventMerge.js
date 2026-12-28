/**
 * Merging two entries for one event: the details each side holds, which side
 * is kept for each, and the one save that results. Pure; the writes are in
 * useEventMerge.js and the questions in MergeDialog.jsx.
 *
 * THE RESULT IS ALWAYS THE OWNER'S OWN ENTRY. When one side is the owner's it
 * is the one that is changed; two directory events become a new entry. It
 * names what it was merged from (`mergedFrom`), which is how the page knows
 * not to list the directory's copy again.
 *
 * THE OWNER'S NOTES FOR A DIRECTORY EVENT ARE NEVER COPIED. They are private,
 * and a talk's description is published once the talk is shown. They stay
 * where they are and show on the merged row (ManualRows.jsx), as its costs do.
 */
import { formatDay, isDay } from './applyModel';
import {
  cleanTechnologies,
  httpUrl,
  manualRowStatus,
  safeString,
  speakingStatusInfo,
} from './eventModel';
import { toInputDate } from '@/lib/speakingEvents';
import { DIRECTORY, TALK } from './eventDuplicates';

/** What the owner's status for a directory event is called on a talk. */
const TALK_STATUS = {
  interested: 'idea',
  applied: 'proposed',
  accepted: 'accepted',
  declined: 'declined',
  not_going: 'declined',
};

const text = (value) => safeString(value) || '';
const list = (value) => (Array.isArray(value) ? value : []);
const joinText = (a, b) => `${a}\n\n${b}`;
/**
 * The most a description and a list can hold (functions speaker-event-rules.js,
 * speaker-event-lists.js). A longer list is cut there without a word, so
 * "Keep both" is not offered for one that would not fit.
 */
const TEXT_MAX = 10_000;
const LIST_MAX = 50;
/** Two lists as one, each entry once. */
const joinLists = (a, b) => {
  const seen = new Map([...a, ...b].map((entry) => [JSON.stringify(entry), entry]));
  return [...seen.values()];
};
const names = (key) => (rows) => rows.map((row) => row[key] || row.url).join('\n');

/**
 * Every detail a merge asks about, in the order it asks. `join` marks one
 * where both sides can be kept; `required` one that cannot be left empty.
 */
export const MERGE_FIELDS = Object.freeze([
  { id: 'eventName', label: 'Name', required: true },
  { id: 'date', label: 'Date', show: (day) => (isDay(day) ? formatDay(day) : day) },
  { id: 'location', label: 'Where' },
  { id: 'eventUrl', label: 'Event page' },
  {
    id: 'cfpDeadline',
    label: 'Call for speakers closes',
    show: (day) => (isDay(day) ? formatDay(day) : day),
  },
  { id: 'status', label: 'Status', required: true, show: (id) => speakingStatusInfo(id).label },
  {
    id: 'display',
    label: 'Display',
    required: true,
    show: (shown) => (shown ? 'Visible' : 'Hidden'),
  },
  { id: 'description', label: 'Description', join: joinText },
  { id: 'topic', label: 'Topic' },
  { id: 'audience', label: 'Audience' },
  { id: 'technologies', label: 'Technologies', join: joinLists, show: (rows) => rows.join(', ') },
  { id: 'sessions', label: 'Sessions', join: joinLists, show: names('title') },
  { id: 'presentationUrl', label: 'Slides' },
  { id: 'eventImageUrl', label: 'Image' },
  { id: 'attendance', label: 'Attendance', show: String },
  { id: 'feedback', label: 'Feedback', join: joinText },
  { id: 'evidence', label: 'Evidence links', join: joinLists, show: names('label') },
]);

/** A stored talk's details, each as a save would send it; '' or [] or null for none. */
function talkDetails(stored) {
  return {
    eventName: text(stored.eventName) || text(stored.name),
    date: toInputDate(stored.date),
    location: text(stored.location),
    eventUrl: text(stored.eventUrl),
    cfpDeadline: toInputDate(stored.cfpDeadline),
    // What the page shows for it, which is worked out when none is stored.
    status: text(stored.status) || manualRowStatus(stored),
    display: stored.display === true,
    description: text(stored.description),
    topic: text(stored.topic),
    audience: text(stored.audience),
    technologies: cleanTechnologies(stored.technologies),
    sessions: list(stored.sessions),
    presentationUrl: text(stored.presentationUrl),
    eventImageUrl: text(stored.eventImageUrl),
    attendance: stored.attendance ?? null,
    feedback: text(stored.feedback),
    evidence: list(stored.evidence),
  };
}

/** A directory event's details, with what the owner saved for it. */
function directoryDetails(event) {
  return {
    eventName: event.title,
    date: isDay(event.startDate) ? event.startDate : '',
    location: [event.city, event.region, event.country].filter(Boolean).join(', '),
    eventUrl: httpUrl(event.url) || httpUrl(event.website) || '',
    cfpDeadline: isDay(event.callCloses) ? event.callCloses : '',
    status: TALK_STATUS[event.note?.status] ?? '',
    topic: event.tagline ?? '',
  };
}

export const entryDetails = (entry) =>
  entry.source === TALK ? talkDetails(entry.stored) : directoryDetails(entry.event);

const isEmpty = (value) =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The details to show side by side: one row for each that either entry has.
 * `same` is true when there is nothing to choose; `options` are the sides
 * that can be kept, the first being the one chosen to begin with (the
 * owner's own when it has one).
 */
export function mergeRows(pair) {
  const a = entryDetails(pair.a);
  const b = entryDetails(pair.b);
  return MERGE_FIELDS.filter(({ id }) => !isEmpty(a[id]) || !isEmpty(b[id])).map((field) => {
    const values = { a: a[field.id], b: b[field.id] };
    const show = (value) => (isEmpty(value) ? '' : (field.show ?? String)(value));
    const sides = ['a', 'b'].filter((side) => !isEmpty(values[side]) || !field.required);
    const options = isEmpty(values.a) && sides.includes('b') ? [...sides].reverse() : sides;
    const joined =
      field.join && !isEmpty(values.a) && !isEmpty(values.b)
        ? field.join(values.a, values.b)
        : null;
    const both = joined !== null && joined.length <= (Array.isArray(joined) ? LIST_MAX : TEXT_MAX);
    if (both) values.both = joined;
    return {
      id: field.id,
      label: field.label,
      values,
      shown: { a: show(values.a), b: show(values.b) },
      same: same(values.a, values.b),
      options: both ? [...options, 'both'] : options,
    };
  });
}

/** What is chosen when the dialog opens. */
export const firstPicks = (rows) => Object.fromEntries(rows.map((row) => [row.id, row.options[0]]));

/** How an entry is remembered on the one it was merged into. */
export function mergedRef(entry) {
  const url = entry.source === DIRECTORY ? entry.event.url : entry.stored.eventUrl;
  return { source: entry.source, id: entry.id, title: entry.title, url: httpUrl(url) };
}

/** The save that lists a directory event on its own again beside `talk`. */
export const separateFrom = (talk, directoryId) => ({
  mergedFrom: list(talk.mergedFrom).filter(
    (ref) => !(ref.source === DIRECTORY && ref.id === directoryId)
  ),
});

/**
 * The status to store with an entry that has none, so that it keeps its row
 * on Events to apply to once the directory's is gone. Only for a
 * hidden one: any other may be on the site, and storing Idea would take it off.
 */
export const missingStatus = (stored) =>
  text(stored.status) || stored.display !== false ? {} : { status: manualRowStatus(stored) };

/** The last day the entry about to be deleted has and the kept one would not; a save cannot carry it. */
export function lostLastDay({ a, b }) {
  if (b.source !== TALK) return null;
  const day = toInputDate(b.stored.endDate);
  return isDay(day) && day !== toInputDate(b.stored.date) && day !== toInputDate(a.stored.endDate)
    ? formatDay(day)
    : null;
}

/** The references on `entries` and `more`, each once. */
function allRefs(entries, more) {
  const refs = [...entries.flatMap((entry) => list(entry.stored?.mergedFrom)), ...more];
  return [...new Map(refs.map((ref) => [`${ref.source}:${ref.id}`, ref])).values()];
}

/** The details chosen, as a save sends them; for a stored entry, only those that change. */
function chosenDetails(rows, picks, existing) {
  const data = {};
  for (const row of rows) {
    const pick = row.options.includes(picks[row.id]) ? picks[row.id] : row.options[0];
    const value = row.values[pick];
    if (!existing || !same(value, row.values.a)) data[row.id] = isEmpty(value) ? null : value;
  }
  if (data.eventName) data.name = data.eventName;
  // The map pin belongs to the old place; without one the map finds the new place itself.
  if ('location' in data && existing?.location_coords) data.location_coords = null;
  return data;
}

/** The "different event" answers of both entries, for one about to be deleted. */
function keptAnswers({ a, b }) {
  if (b.source !== TALK) return {};
  const apart = [...list(a.stored.notDuplicateOf), ...list(b.stored.notDuplicateOf)];
  return apart.length > 0 ? { notDuplicateOf: [...new Set(apart)] } : {};
}

/**
 * The save that merges a pair: which stored entry it changes (a new one for
 * two directory events), the version it was read at, and the fields. On an
 * entry that is already stored only what changed is sent, so a detail the
 * owner kept is not rewritten.
 */
export function mergeSave(pair, rows, picks) {
  const { a, b } = pair;
  const existing = a.source === TALK ? a.stored : null;
  const chosen = chosenDetails(rows, picks, existing);
  if (existing) {
    return {
      docId: a.id,
      etag: existing._etag ?? null,
      data: {
        ...missingStatus(existing),
        ...chosen,
        mergedFrom: allRefs([a, b], [mergedRef(b)]),
        ...keptAnswers(pair),
      },
    };
  }
  // Not on the site until the owner says so, as "Add an event" saves it. The
  // id is worked out from the events, so a second try cannot make a second entry.
  return {
    docId: `event-${[a.id, b.id].sort()[0]}`,
    etag: null,
    data: {
      status: 'idea',
      display: false,
      ...chosen,
      mergedFrom: allRefs([a, b], [mergedRef(a), mergedRef(b)]),
    },
  };
}
