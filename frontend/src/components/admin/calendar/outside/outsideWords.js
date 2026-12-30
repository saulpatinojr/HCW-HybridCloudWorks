/**
 * What another calendar is told about a Calendar item: the words of
 * functions/src/lib/outlook-calendar/blocks.js, repeated here so the opened
 * item can say them. outsideWords.test.js holds the two to each other.
 */

/** What can go out, in the order the page lists it. `look` is the item's own shape and colour. */
export const SENDS = Object.freeze(
  [
    [
      'talks',
      'Talks you’ve accepted',
      'They take your time.',
      'Speaking: the event’s name',
      'cal-k-talk cal-s-busy',
    ],
    [
      'holds',
      'Talks you’ve applied for',
      'Held until you hear back, with no name.',
      'Hold: speaking',
      'cal-k-talk cal-s-hold',
    ],
    ['exams', 'Exams', 'With the time you booked.', 'Exam: its name', 'cal-k-exam cal-s-busy'],
    [
      'endings',
      'Certifications and vouchers',
      'The day they run out. The day stays open.',
      'Reminder: its name runs out',
      'cal-k-out cal-s-flag',
    ],
    [
      'retirements',
      'Certifications that retire',
      'A week before the last day to take one. The day stays open.',
      'Reminder: its name is retiring',
      'cal-k-out cal-s-flag',
    ],
    [
      'calls',
      'Calls for speakers',
      'The day they close. The day stays open.',
      'Reminder: the event’s name, call for speakers closes',
      'cal-k-out cal-s-flag',
    ],
    [
      'events',
      'Events you attend',
      'Every day you’re there.',
      'Attending: the event’s name',
      'cal-k-trip cal-s-busy',
    ],
  ].map(([id, title, about, says, look]) => ({ id, title, about, says, look }))
);

const talkWords = ({ title, meta }) => {
  if (['accepted', 'delivered'].includes(meta.talkStatus)) return ['talks', `Speaking: ${title}`];
  return meta.talkStatus === 'proposed' ? ['holds', 'Hold: speaking'] : null;
};

const WORDS = Object.freeze({
  speaking: talkWords,
  opportunity: talkWords,
  exam: ({ title }) => ['exams', `Exam: ${title}`],
  voucher: ({ title }) => ['endings', `Reminder: ${title}`],
  certification: ({ title }) => [
    'endings',
    `Reminder: ${
      title.startsWith('Expires: ')
        ? `${title.slice('Expires: '.length)} runs out`
        : title.replace(/^Renew: /, 'renew ')
    }`,
  ],
  'cert-retirement': ({ title }) => ['retirements', `Reminder: ${title}`],
  'cfp-deadline': ({ title }) => [
    'calls',
    `Reminder: ${title.replace(/^CFP deadline: /, '')}, call for speakers closes`,
  ],
  attend: ({ title, status, meta }) =>
    ['registered', 'attending', 'attended'].includes(status) && meta.part === 'event'
      ? ['events', `Attending: ${title}`]
      : null,
});

/** The words an item goes out with, or null when it stays here. */
export function outsideWords(item, send = {}) {
  if (item.meta?.inHcwOnly) return null;
  const words = Object.hasOwn(WORDS, item.kind)
    ? WORDS[item.kind]({ ...item, meta: item.meta || {} })
    : null;
  return words && send[words[0]] !== false ? words[1] : null;
}
