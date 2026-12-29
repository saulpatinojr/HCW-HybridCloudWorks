/**
 * How a dated thing looks on every calendar of the site: a shape says whether
 * the time is taken, a colour says what kind of thing it is. The classes are
 * in styles/calendar.css. The Admin Calendar has a filter for each group.
 */

/** The groups, in the order their filters stand. `label` is a filter's word, `one` a single item's. */
export const LOOK_GROUPS = Object.freeze(
  [
    ['talk', 'Talks', 'Talk'],
    ['meet', 'Booked with you', 'Booked with you'],
    ['exam', 'Exams', 'Exam'],
    ['out', 'Runs out or closes', 'Runs out or closes'],
    ['trip', 'Events you attend', 'Event you attend'],
    ['note', 'Reminders', 'Reminder'],
    ['site', 'Goes live', 'Goes live on your site'],
  ].map(([id, label, one]) => ({ id, label, one }))
);

/** Which group each Calendar kind is in. One not named here is something the site does. */
const GROUP_OF = Object.freeze({
  speaking: 'talk',
  opportunity: 'talk',
  booking: 'meet',
  exam: 'exam',
  'cfp-deadline': 'out',
  certification: 'out',
  'cert-retirement': 'out',
  voucher: 'out',
  renewal: 'out',
  ambassador: 'out',
  attend: 'trip',
  'attend-deadline': 'note',
  alert: 'note',
});

/** Held, not taken: an idea or a proposal, and an event the owner may go to. */
const HELD = Object.freeze(['pending', 'proposed', 'idea', 'interested', 'submitted']);
/** Not going ahead, so it takes no time. */
const OFF = Object.freeze(['declined', 'cancelled']);

export const groupOfKind = (kind) => (Object.hasOwn(GROUP_OF, kind) ? GROUP_OF[kind] : 'site');

/** `busy`, `hold`, `flag` or `quiet` for a Calendar item. */
export function shapeOf(item) {
  const group = groupOfKind(item?.kind);
  if (group === 'out' || group === 'note') return 'flag';
  if (group === 'site' || OFF.includes(item?.status)) return 'quiet';
  return HELD.includes(item?.status) ? 'hold' : 'busy';
}

/** The classes for one item: its group's colour and its shape. */
export function lookOf(item) {
  const shape = shapeOf(item);
  const group = shape === 'quiet' ? 'site' : groupOfKind(item?.kind);
  return `cal-k-${group} cal-s-${shape}`;
}
