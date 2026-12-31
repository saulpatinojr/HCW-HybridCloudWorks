/** The certifications that run out, soonest first, and where each is on a track of twelve months. */
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The certifications that have a last day, the first to run out first.
 *
 * @param {{ id: string, name: string, endsOn: string }[]} certs
 */
export const renewalRows = (certs) =>
  certs
    .filter((cert) => cert.endsOn)
    .sort((a, b) => a.endsOn.localeCompare(b.endsOn) || a.name.localeCompare(b.name));

const LONG = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' });
export const longDay = (day) => (day ? LONG.format(new Date(`${day}T00:00:00.000Z`)) : '');

/** The day a certification runs out, or ran out, and whether it needs a look. */
export function endWords(ends, today) {
  if (ends < today) return { words: `Ran out ${longDay(ends)}`, warn: true };
  return {
    words: `Runs out ${longDay(ends)}`,
    warn: Date.parse(ends) - Date.parse(today) < 90 * DAY_MS,
  };
}

/** The twelve months the track shows, from the month `today` is in. */
export function trackMonths(today) {
  const [year, month] = today.split('-').map(Number);
  return Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(year, month - 1 + i, 1)));
}

/** How far along the twelve months a day is, from 0 to 100. */
export function trackAt(day, today) {
  const [year, month] = today.split('-').map(Number);
  const from = Date.UTC(year, month - 1, 1);
  const to = Date.UTC(year + 1, month - 1, 1);
  const at = Date.parse(`${day}T00:00:00.000Z`);
  return Math.min(100, Math.max(0, ((at - from) / (to - from)) * 100));
}
