/**
 * What the Agent vault page says about the vault (ADR 0057). No state, no
 * requests: the server's answer in, words out.
 */

/** The one folder the owner writes in here. The server and the lab host hold the same rule. */
export const OWNER_FOLDER = 'From Owner/';

/** Each agent's full name, by the name its folder has. */
const AGENT_NAMES = Object.freeze({
  Koda: 'Muse Koda',
  Claude: 'Claude Duet',
  Gemini: 'Google Gemini',
  Site: 'You, from this page',
});

export const agentName = (agent) => AGENT_NAMES[agent] ?? 'Unknown caller';

/** What an agent may do right now, as a status chip (StatusBadge's `status`). */
export function agentStatus({ writesOn }, { paused, writes }) {
  if (paused)
    return { id: 'paused', label: 'Paused', tone: 'warn', help: 'It cannot read or write.' };
  if (!writesOn || !writes) {
    return {
      id: 'read-only',
      label: 'Reading only',
      tone: 'off',
      help: 'It can read but not write.',
    };
  }
  return { id: 'on', label: 'Reading and writing', tone: 'ok', help: 'It can read and write.' };
}

/** A folder as the page names it: an agent's own folder by its full name. */
const folderName = (folder) =>
  folder
    .split('/')
    .map((part, index) =>
      index === 0 && Object.hasOwn(AGENT_NAMES, part) ? agentName(part) : part
    )
    .join(' / ');

/** "Koda/Logs/2026-12-29.md" as a name and the folder it is in. */
export function noteParts(path) {
  const cut = path.lastIndexOf('/');
  return {
    name: path.slice(cut + 1).replace(/\.md$/, ''),
    folder: cut < 0 ? 'Top folder' : folderName(path.slice(0, cut)),
  };
}

const FOUND_LIMIT = 50;

/**
 * The notes to list: the ones changed last, or, with a search, every note
 * whose name or folder holds it. `more` counts those left out.
 */
export function notesToShow({ paths, changed }, search) {
  const wanted = search.trim().toLowerCase();
  if (!wanted) return { notes: changed, more: 0 };
  const times = new Map(changed.map(({ path, modified }) => [path, modified]));
  const found = paths.filter((path) => path.toLowerCase().includes(wanted));
  return {
    notes: found.slice(0, FOUND_LIMIT).map((path) => ({ path, modified: times.get(path) ?? null })),
    more: Math.max(0, found.length - FOUND_LIMIT),
  };
}

/** The owner's own notes, by name. */
export const ownerNotes = (paths) =>
  paths.filter((path) => path.startsWith(OWNER_FOLDER)).sort((a, b) => a.localeCompare(b));

const switchWords = ({ paused, writes }) =>
  [
    paused === true && 'paused',
    paused === false && 'let back in',
    writes === true && 'allowed to write',
    writes === false && 'stopped from writing',
  ].filter(Boolean);

/** One line of the lab host's list: who, what happened, and why not. */
export function eventLine(event) {
  if (event.outcome === 'switched') {
    return {
      title: `${agentName(event.target)} was ${switchWords(event).join(' and ')}`,
      tone: 'off',
      chip: 'Switched',
    };
  }
  if (event.outcome === 'refused') {
    return { title: `${agentName(event.agent)} was refused`, tone: 'warn', chip: 'Refused' };
  }
  if (event.outcome === 'sent') {
    return { title: `${agentName(event.agent)} sent a change`, tone: 'ok', chip: 'Sent' };
  }
  return { title: 'Someone tried a key that is not allowed', tone: 'bad', chip: 'Refused' };
}

/** A name the server takes: letters or numbers first, then no slashes or odd marks. */
const PLAIN_NAME = /^[\p{L}\p{N}][^\\/\p{C}]*$/u;

/** What is wrong with a new note's name, or ''. */
export function nameProblem(name, paths) {
  const typed = name.trim();
  if (!typed) return '';
  if (typed.length > 120) return 'Use a shorter name.';
  if (!PLAIN_NAME.test(typed)) return 'Start with a letter or a number, and leave out slashes.';
  const path = pathForName(typed).toLowerCase();
  if (paths.some((known) => known.toLowerCase() === path))
    return 'You already have a note with this name.';
  return '';
}

/** Where a new note of this name goes. */
export const pathForName = (name) =>
  `${OWNER_FOLDER}${name.trim().normalize('NFC').replace(/\.md$/i, '')}.md`;
