/**
 * What the Setup tab knows without asking anyone: the words for each state,
 * the line over the picture, and which keys it lists. Pure, so every word can
 * be tested without a page.
 *
 * A card's `state` is one of:
 *   on        connected and working
 *   off       not connected yet
 *   needs     it was connected and stopped, or one more step is the owner's
 *   busy      a sign-in is under way
 *   reading   still being asked for
 *   later     the server is older than this page
 *   failed    the state could not be read
 */
import { tabHref } from '../tabs';

export const SETUP_ADDRESS = tabHref('setup');

/** Each state as StatusBadge reads one. */
export const CARD_STATUS = Object.freeze({
  on: { id: 'on', label: 'Connected', tone: 'ok' },
  off: { id: 'off', label: 'Not connected', tone: 'off' },
  needs: { id: 'needs', label: 'Needs you', tone: 'warn' },
  busy: { id: 'busy', label: 'Connecting', tone: 'muted' },
  reading: { id: 'reading', label: 'Checking', tone: 'muted' },
  later: { id: 'later', label: 'Not ready yet', tone: 'muted' },
  failed: { id: 'failed', label: 'Not checked', tone: 'warn' },
});

const names = new Intl.ListFormat('en-US', { type: 'conjunction' });

function hubLine(cards, on) {
  const stopped = cards.filter((card) => card.state === 'needs');
  if (stopped.length) {
    const [need, say] =
      stopped.length === 1 ? ['needs', 'Its card says'] : ['need', 'Their cards say'];
    return `${names.format(stopped.map((card) => card.name))} ${need} you. ${say} what to do.`;
  }
  if (on === cards.length) return 'Nothing here needs you.';
  return 'Press Connect, sign in, and you’re back here. There is nothing to download.';
}

/** The heading and the line beside the picture. */
export function hubWords(cards) {
  if (cards.some((card) => card.state === 'reading')) {
    return { title: 'Checking your connections', line: 'This takes a few seconds.' };
  }
  const on = cards.filter((card) => card.state === 'on').length;
  let title = `${on} of ${cards.length} are connected`;
  if (on === cards.length) title = 'Everything is connected';
  if (on === 0) title = 'Nothing is connected yet';
  return { title, line: hubLine(cards, on) };
}

/**
 * The services whose key is pasted, in the order the tab shows them. Every
 * other key is on the Keys tab. `about` is what the key is for, in a few
 * words; `tool` marks a key that comes from a program and not from a page.
 */
export const KEY_ROWS = Object.freeze([
  { id: 'publer', about: 'Posts to your social accounts' },
  { id: 'linkie', about: 'Your link page' },
  { id: 'podbean', about: 'Your podcast' },
  { id: 'anthropic', about: 'Writes drafts and checks sources' },
  { id: 'elevenlabs', about: 'Voices for articles and lessons' },
  { id: 'community-days', about: 'Events that want speakers' },
  { id: 'plaud', about: 'Turns your uploaded audio into text' },
  { id: 'bee', about: 'Your voice notes', tool: true },
]);

const KEY_STATUS = Object.freeze({
  live: { id: 'live', label: 'Works', tone: 'ok' },
  pending: { id: 'pending', label: 'Saved, waiting', tone: 'warn' },
  failing: { id: 'failing', label: 'Refused', tone: 'bad' },
  never: { id: 'never', label: 'No key yet', tone: 'off' },
});

/** Worst first: a service with two values stands where its worse one does. */
const WORST = ['failing', 'never', 'pending', 'live'];

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** The register's date for a key that works but is due, as a status; null when nothing is due. */
function dueStatus(secrets, credentials) {
  const due = (credentials ?? []).find(
    (credential) =>
      secrets.includes(credential.name) && ['overdue', 'due-soon'].includes(credential.state)
  );
  if (!due) return null;
  if (due.state === 'overdue') return { id: 'overdue', label: 'Past its date', tone: 'warn' };
  const at = new Date(due.expiresAt ?? NaN);
  const label = Number.isNaN(at.getTime()) ? 'Due soon' : `Replace by ${DAY.format(at)}`;
  return { id: 'due-soon', label, tone: 'warn' };
}

/**
 * One line of the Keys list: the service, its keys as `cms/secrets` answers
 * them, and where it stands.
 */
export function keyRow(row, service, secrets, credentials) {
  const items = (service.secrets ?? [])
    .map((name) => secrets.find((item) => item.secret === name))
    .filter(Boolean);
  const state = WORST.find((one) => items.some((item) => item.state === one)) ?? 'never';
  const status = (state === 'live' && dueStatus(service.secrets, credentials)) || KEY_STATUS[state];
  return { ...row, name: service.name, service, items, status, empty: state === 'never' };
}
