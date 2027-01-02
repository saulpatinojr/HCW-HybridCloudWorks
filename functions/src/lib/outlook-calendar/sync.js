/**
 * outlook-calendar/sync.js: makes the HCW calendar in Outlook say what the
 * site's own Calendar says, and nothing more.
 *
 * ONE WAY. The site is read, Outlook is written. Nothing in Outlook ever
 * changes a record here. A block the owner renamed or deleted there is put
 * back at the next check; anything else on that calendar is left alone,
 * because only events carrying this site's mark are touched (microsoft.js).
 *
 * NO MEMORY OF ITS OWN. Each run reads the blocks that should be there
 * (blocks.js) and the ones that are, and fixes the difference. So a run that
 * stopped half way, or a calendar that was deleted, is put right by the next
 * one without anything to repair.
 *
 * NEVER DELETES ON A GUESS. If one source of the Calendar could not be read,
 * its blocks look missing; that run adds and changes, and removes nothing.
 *
 * WHAT IS OVER STAYS. A run looks at what ends after yesterday began, and at
 * nothing older, on both sides by the same clock (`endsAfter`). The site keeps
 * a talk by its day where it is held and Outlook keeps an instant, and those
 * can be different days: 7 PM in Dallas is already tomorrow in UTC. Compared
 * by day, that talk looked deleted here a day after it was held, and was
 * taken out of Outlook, which tells the work address it is cancelled.
 *
 * WHEN. After a save on an admin page (the page asks), and every 15 minutes
 * on the tick of `platformJobSweeper` (functions/jobs-sweeper.js), which
 * also catches changes made by email, by a timer or on another device. A
 * lease keeps two runs apart.
 */
import { createHash, randomUUID } from 'node:crypto';
import { COLLECTORS } from '../calendar/collectors.js';
import { collectCalendar } from '../calendar.js';
import { authoredMessage, errorCode } from '../http/error-response.js';
import { DEFAULT_TIME_ZONE } from '../wall-time.js';
import { SOURCES, blocksOf } from './blocks.js';
import { attendeesOf } from './invites.js';
import { MARK, SignedOutError, createGraph } from './microsoft.js';
import { SIGNED_OUT, changeConnection } from './store.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Yesterday (UTC), so today is whole in every time zone, to thirteen months ahead. */
export const BACK_DAYS = 1;
export const AHEAD_DAYS = 400;
/** Days read at once when the site is read further back (itemsFor). */
const PART_DAYS = 31;
export const LEASE_MS = 3 * 60_000;
/** The most changes one run makes; the next run does the rest. */
export const MAX_CHANGES = 150;

const dayOf = (date) => date.toISOString().slice(0, 10);
const timeAt = (dateTime, timeZone) => ({ dateTime, timeZone });

/** True for a block, or an event found in Outlook, that ends after `from`. The end of whole days is the day after the last one. */
export const endsAfter = ({ allDay, end }, from) => (allDay ? end.slice(0, 10) > dayOf(from) : Date.parse(end) > from.getTime());

/**
 * The site's blocks that a run compares with `found`: what ends after `from`.
 * A block that is over is compared too while its event is not (an evening talk
 * that lost its hours, say), so the event is changed and not taken out.
 */
function stillOn(blocks, found, from) {
  const there = new Set(found.map(({ mark }) => idIn(mark)));
  return [...blocks.values()].filter((block) => there.has(block.id) || endsAfter(block, from));
}

/**
 * The Calendar items a run compares with `found`. The site is read from a day
 * before `from`, because an evening's day on the site is the day before its
 * instant. When something that is still on in Outlook is not in that answer,
 * the days before it are read too, back to the first such start: a conference
 * cut short after the fact is over on the site by then, and not read it would
 * look deleted. That is a second read, a part at a time, because a source
 * answers a limited number of records and older ones must not take the place
 * of current ones. A talk moved to days before it was to begin is still
 * taken out. An event without an end is never removed, so nothing is read for
 * it.
 */
async function itemsFor(found, { read, from, to }) {
  const near = new Date(from.getTime() - DAY_MS);
  const { items, warnings } = await read(near, to);
  const known = new Set(items.map(({ id }) => id));
  const starts = found.filter(({ mark, start, end }) => start && end && !known.has(idIn(mark))).map(({ start }) => Date.parse(start) - DAY_MS);
  const first = Math.min(near.getTime(), ...starts);
  for (let end = near.getTime(); end > first; end -= PART_DAYS * DAY_MS) {
    const older = await read(new Date(Math.max(first, end - PART_DAYS * DAY_MS)), new Date(end));
    warnings.push(...older.warnings);
    // What the first read answered stands.
    for (const item of older.items) if (!known.has(item.id)) known.add(item.id) && items.push(item);
  }
  return { items, warnings };
}

/** A block as an Outlook event. No reminder rings: HCW has its own. */
export function eventOf(block, invite) {
  const attendees = attendeesOf(block, invite);
  const { allDay, start, end } = block;
  const event = {
    subject: block.subject,
    showAs: block.showAs,
    isAllDay: allDay,
    start: allDay ? timeAt(`${start}T00:00:00`, DEFAULT_TIME_ZONE) : timeAt(start.replace(/Z$/, ''), 'UTC'),
    end: allDay ? timeAt(`${end}T00:00:00`, DEFAULT_TIME_ZONE) : timeAt(end.replace(/Z$/, ''), 'UTC'),
    isReminderOn: false,
    responseRequested: false,
    attendees,
  };
  const print = createHash('sha256').update(JSON.stringify(event)).digest('hex').slice(0, 16);
  return { ...event, singleValueExtendedProperties: [{ id: MARK, value: `${print} ${block.id}` }] };
}

const markOf = (event) => event.singleValueExtendedProperties[0].value;
const idIn = (mark) => mark.slice(mark.indexOf(' ') + 1);

/** True when an event is still as this site sent it. */
const asSent = (found, wanted) =>
  found.mark === markOf(wanted) &&
  found.subject === wanted.subject &&
  found.showAs === wanted.showAs &&
  found.isAllDay === wanted.isAllDay;

/**
 * What to change so that `found` becomes `wanted`. Two events for one item
 * keep the first. `mayRemove` is false when a source could not be read. An
 * event whose end Outlook did not give (null) is never removed, not even as a
 * second one.
 *
 * @param {Map<string, object>} wanted events by the item's id
 * @param {{ id: string, mark: string|null, end?: string|null }[]} found
 */
export function planChanges(wanted, found, mayRemove) {
  const create = new Map(wanted);
  const update = [];
  const remove = [];
  for (const event of found) {
    if (!event.mark) continue;
    const id = idIn(event.mark);
    const want = create.get(id);
    if (want) {
      create.delete(id);
      if (!asSent(event, want)) update.push([event.id, want]);
    } else if (event.end !== null && (mayRemove || wanted.has(id))) {
      remove.push(event.id);
    }
  }
  return { create: [...create.values()], update, remove };
}

/** The calendar to write to: the one made before, or a new one when it is gone. */
async function calendarFor(graph, store, connection) {
  if (connection.calendarId && (await graph.hasCalendar(connection.calendarId))) return connection.calendarId;
  const calendarId = await graph.makeCalendar();
  await changeConnection(store, (doc) => (doc.connectedAt === connection.connectedAt ? { calendarId } : null));
  return calendarId;
}

async function apply(graph, calendarId, plan) {
  const work = [
    ...plan.create.map((event) => () => graph.createEvent(calendarId, event)),
    ...plan.update.map(([id, event]) => () => graph.updateEvent(calendarId, id, event)),
    ...plan.remove.map((id) => () => graph.removeEvent(calendarId, id)),
  ];
  // One at a time: Outlook answers a burst of writes to one mailbox with "too many requests".
  for (const change of work.slice(0, MAX_CHANGES)) await change();
  return { changed: Math.min(work.length, MAX_CHANGES), more: work.length > MAX_CHANGES };
}

export function graphFor({ store, fetch, now, connection }) {
  return createGraph({
    fetch,
    connection,
    now,
    // Kept only while this is still the same sign-in: a Disconnect meanwhile stands.
    onTokens: (tokens) => changeConnection(store, (doc) => (doc.connectedAt === connection.connectedAt ? tokens : null)),
  });
}

async function runOnce({ store, fetch, now, log, collectors }, connection) {
  const graph = graphFor({ store, fetch, now, connection });
  const from = new Date(Date.parse(dayOf(now())) - BACK_DAYS * DAY_MS);
  const to = new Date(from.getTime() + AHEAD_DAYS * DAY_MS);
  const sources = Object.fromEntries(SOURCES.map((source) => [source, collectors[source]]));
  const calendarId = await calendarFor(graph, store, connection);
  const events = await graph.listEvents(calendarId);
  // From the whole calendar: an event that began long ago can still be on, and once it is called off or moved
  // nothing on the site says when it began. One whose end Outlook did not give is only matched (planChanges).
  const found = events.filter(({ mark, isAllDay, end }) => mark && (!end || endsAfter({ allDay: isAllDay, end }, from)));
  const read = (first, last) => collectCalendar({ store, from: first, to: last, collectors: sources, log });
  const { items, warnings } = await itemsFor(found, { read, from, to });
  const kept = stillOn(blocksOf(items, connection.send), found, from);
  const wanted = new Map(kept.map((block) => [block.id, eventOf(block, connection.invite)]));
  const plan = planChanges(wanted, found, warnings.length === 0);
  const { changed, more } = await apply(graph, calendarId, plan);
  return { count: wanted.size, changed, more };
}

/** Take the lease, or null when a run is under way or nothing is connected. */
async function claim(store, now) {
  const at = now().getTime();
  // Its own id, so two runs that start in the same millisecond know theirs apart.
  const lease = { by: randomUUID(), until: new Date(at + LEASE_MS).toISOString() };
  const doc = await changeConnection(store, (current) =>
    current.status === 'connected' && !(Date.parse(current.lease?.until || '') > at) ? { lease } : null
  );
  return doc.lease?.by === lease.by ? doc : null;
}

/**
 * One check. Never throws: what went wrong is kept on the document, where
 * the page says it, and the next run tries again. A sign-in that ended is
 * also said once through `notify`, because nothing goes out until the owner
 * connects again.
 *
 * @returns {Promise<{ ran: boolean, signedOut?: boolean, count?: number, changed?: number, error?: string|null }>}
 */
export async function syncOutlook({ store, fetch = globalThis.fetch, now = () => new Date(), log = {}, collectors = COLLECTORS, notify = null }) {
  let connection;
  try {
    connection = await claim(store, now);
  } catch (error) {
    log.warn?.(`[outlook-calendar] could not start (${errorCode(error)})`);
    return { ran: false };
  }
  if (!connection) return { ran: false };
  const same = (doc) => doc.connectedAt === connection.connectedAt;
  const finish = (updates) =>
    changeConnection(store, (doc) => (same(doc) ? { lease: undefined, ...updates } : null)).catch((error) =>
      log.warn?.(`[outlook-calendar] could not keep the result (${errorCode(error)})`)
    );
  const at = now().toISOString();
  try {
    const { count, changed, more } = await runOnce({ store, fetch, now, log, collectors }, connection);
    await finish({ last: { at, count, error: null } });
    log.log?.(`[outlook-calendar] checked, ${changed} change(s)${more ? ', more to do' : ''}`);
    return { ran: true, count, changed, error: null };
  } catch (error) {
    const signedOut = error instanceof SignedOutError;
    const sentence = authoredMessage(error, 'Your dates could not be sent just now. The next check tries again.');
    log.warn?.(`[outlook-calendar] stopped (${errorCode(error)})`);
    await finish({
      last: { at: connection.last?.at ?? null, count: connection.last?.count ?? null, error: sentence },
      ...(signedOut ? { ...SIGNED_OUT, status: 'signed-out' } : {}),
    });
    if (signedOut) {
      await notify?.({
        title: 'Outlook is signed out',
        message: 'Your talks and exams no longer go to your Outlook calendar. Open Calendar in the admin portal, then Your other calendars, and press Connect.',
        severity: 'warning',
        source: 'outlook_calendar',
      });
    }
    return { ran: true, signedOut, error: sentence };
  }
}
