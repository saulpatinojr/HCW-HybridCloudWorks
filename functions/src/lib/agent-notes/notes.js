/**
 * agent-notes/notes.js — what a note is to the Agent Vault page (ADR 0057):
 * which paths it may name, and how a note's text becomes what the page shows.
 * It reads and writes nothing.
 */
import { createHash } from 'node:crypto';

/** The one folder this site may write in. The guard on the lab host holds the same rule. */
export const OWNER_FOLDER = 'From Owner/';

/** The agents, by the name their folder has. The page shows their full names. */
export const AGENTS = Object.freeze(['Koda', 'Claude']);

/** The agents that only read. They have no folder, no Now note and no switch for writing. */
const READERS = Object.freeze(['Gemini']);

/** The switches of each agent, by its name. */
const SWITCHES_OF = new Map([
  ...AGENTS.map((agent) => [agent, ['paused', 'writes']]),
  ...READERS.map((agent) => [agent, ['paused']]),
]);

/** Whether a request names one agent and only its switches, as true or false. */
export function isSwitchChange(agent, wanted) {
  const own = SWITCHES_OF.get(agent) ?? [];
  const names = Object.keys(wanted);
  return names.length > 0 && names.every((name) => own.includes(name) && typeof wanted[name] === 'boolean');
}

/** The longest note this page saves, in characters. */
export const MAX_NOTE_CHARS = 100_000;

/** A plain "Folder/Note.md" path, or null: the guard's own rule (rules.mjs cleanPath). */
export function cleanPath(value) {
  if (typeof value !== 'string' || value.length > 300 || !value.endsWith('.md')) return null;
  if (value !== value.normalize('NFC') || /[\\\p{C}]/u.test(value)) return null;
  const isBad = (part) => part === '' || part !== part.trim() || !/^[\p{L}\p{N}]/u.test(part);
  return value.split('/').some(isBad) ? null : value;
}

/** Changes whenever the note does, so a save can tell that someone else saved first. */
export const versionOf = (raw) => createHash('sha256').update(raw).digest('hex');

const unquoted = (value) => value.trim().replace(/^(["'])(.*)\1$/, '$2');

/** The one-line properties at a note's top (`agent: Koda`). Lists and nested ones are left out. */
function propertiesOf(block) {
  const pairs = block.split(/\r?\n/).map((line) => /^([\w-]+):[ \t]+(\S.*)$/.exec(line)).filter(Boolean);
  return Object.fromEntries(pairs.map(([, name, value]) => [name, unquoted(value)]));
}

/**
 * The properties at a note's top, read as the notes server reads them: a bare
 * `---`, then everything up to the next line that starts with `---`. When
 * that line holds more, all of it is text, so a save never drops a line the
 * page did not show.
 */
function topOf(raw) {
  const top = /^---\r?\n([\s\S]*?)(?<=\n)---(.*)(?:\r?\n|$)/.exec(raw);
  return top?.[2].trim() ? null : top;
}

/** A note as the page gets it: its text without the properties, those properties, and its version. */
export function presentNote(path, raw) {
  const top = topOf(raw);
  return {
    path,
    properties: top ? propertiesOf(top[1]) : {},
    body: (top ? raw.slice(top[0].length) : raw).replace(/^(?:[ \t]*\r?\n)+/, ''),
    version: versionOf(raw),
  };
}

const textOf = (value) => (typeof value === 'string' ? value : null);
const flagOf = (value) => (typeof value === 'boolean' ? value : null);

/** The guard's state, field by field, so nothing it adds later reaches the page unread. */
export function presentControl(state) {
  const agents = AGENTS.map((agent) => ({
    agent,
    paused: state.agents[agent]?.paused === true,
    writes: state.agents[agent]?.writes === true,
  }));
  // The guard names a reader only once the owner has given it a key.
  const readers = READERS.filter((agent) => state.agents[agent]).map((agent) => ({
    agent,
    paused: state.agents[agent].paused === true,
    writes: false,
    readsOnly: true,
  }));
  const recent = (Array.isArray(state.recent) ? state.recent : []).map((entry) => ({
    at: textOf(entry?.at),
    agent: textOf(entry?.agent),
    outcome: textOf(entry?.outcome),
    tool: textOf(entry?.tool),
    path: textOf(entry?.path),
    reason: textOf(entry?.reason),
    target: textOf(entry?.target),
    paused: flagOf(entry?.paused),
    writes: flagOf(entry?.writes),
  }));
  return { writesOn: state.writes, switchesKnown: state.switchesKnown !== false, agents: [...agents, ...readers], startedAt: textOf(state.startedAt), recent };
}
