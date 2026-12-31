/**
 * outlook-calendar/blocks.js: which Calendar items leave the site, and in
 * what words. Everything an outside calendar is ever told is built here.
 *
 * HCW keeps the detail; another calendar only needs to know that the time is
 * taken (the owner's calendar design, approved 2026-12-28). So a block is a
 * short title, a day or hours, and whether the time is busy. No place, no
 * session, no notes, no link, no cost. A talk that was only applied for says
 * nothing about where: `Hold: speaking`.
 *
 * Not sent at all: ideas, anything declined, a trip's flights and dinners,
 * an event's own reminders, the owner's alerts, everything the site
 * publishes by itself, and an item its source marks `inHcwOnly` (the Cert
 * tracker's dates, except an exam whose Outlook box the owner ticked).
 */

/** What the owner can switch on and off, in the order the page lists it. All on to begin with. */
export const GROUPS = Object.freeze(['talks', 'holds', 'exams', 'endings', 'retirements', 'calls', 'events']);
export const SEND_ALL = Object.freeze(Object.fromEntries(GROUPS.map((group) => [group, true])));

/** The Calendar sources a block can come from (calendar/collectors.js COLLECTORS). */
export const SOURCES = Object.freeze(['speaking', 'opportunity', 'certification', 'cert-retirement', 'exam', 'cert-tracker', 'attend']);

const DAY_MS = 24 * 60 * 60 * 1000;
const TITLE_MAX = 200;
/** An hour, for a talk or an exam that has a start and no end. */
const HOUR_MS = 60 * 60 * 1000;

const busy = (group, subject) => ({ group, subject, showAs: 'busy' });
const hold = { group: 'holds', subject: 'Hold: speaking', showAs: 'tentative' };
const reminder = (group, subject) => ({ group, subject: `Reminder: ${subject}`, showAs: 'free' });

/** A talk typed on Speaking, or an event marked on Events to apply to: both carry the talk's own status. */
function talkWords({ title, meta }) {
  if (['accepted', 'delivered'].includes(meta.talkStatus)) return busy('talks', `Speaking: ${title}`);
  return meta.talkStatus === 'proposed' ? hold : null;
}

/** An event the owner attends, on its own days; its trip and its reminder lines stay in HCW. */
function eventWords({ title, status, meta }) {
  const going = ['registered', 'attending', 'attended'].includes(status);
  return going && meta.part === 'event' ? busy('events', `Attending: ${title}`) : null;
}

/** The Calendar's `Expires: name` and `Renew: name`, as a sentence. */
const certificationWords = (title) =>
  title.startsWith('Expires: ') ? `${title.slice('Expires: '.length)} runs out` : title.replace(/^Renew: /, 'renew ');

const WORDS = Object.freeze({
  speaking: talkWords,
  opportunity: talkWords,
  exam: ({ title }) => busy('exams', `Exam: ${title}`),
  voucher: ({ title }) => reminder('endings', title),
  certification: ({ title }) => reminder('endings', certificationWords(title)),
  // `DevOps Engineer Expert (AZ-400) is retiring`, a week before the last day.
  'cert-retirement': ({ title }) => reminder('retirements', title),
  'cfp-deadline': ({ title }) => reminder('calls', `${title.replace(/^CFP deadline: /, '')}, call for speakers closes`),
  attend: eventWords,
});

const dayOf = (iso) => iso.slice(0, 10);

/** When a block is: whole days (the end is the day after the last one), or two instants. */
function spanOf({ start, end, allDay }) {
  if (allDay) {
    const last = Date.parse(`${dayOf(end || start)}T00:00:00.000Z`);
    return { allDay: true, start: dayOf(start), end: dayOf(new Date(last + DAY_MS).toISOString()) };
  }
  return { allDay: false, start, end: end || new Date(Date.parse(start) + HOUR_MS).toISOString() };
}

/** The block one Calendar item becomes, or null when it stays in HCW. */
export function blockOf(item) {
  if (item.meta?.inHcwOnly) return null;
  const words = Object.hasOwn(WORDS, item.kind) ? WORDS[item.kind]({ ...item, meta: item.meta || {} }) : null;
  if (!words) return null;
  return { id: item.id, ...words, subject: words.subject.slice(0, TITLE_MAX), ...spanOf(item) };
}

/** Every block that should be on the outside calendar, by the item's id. */
export function blocksOf(items, send = SEND_ALL) {
  return new Map(
    items
      .map(blockOf)
      .filter((block) => block && send[block.group] !== false)
      .map((block) => [block.id, block])
  );
}
