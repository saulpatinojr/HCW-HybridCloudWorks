/**
 * files.js — the owner's three writing guidelines: which files there are, what
 * a file must be before it is kept, and the pure changes to its record.
 *
 * The text is the owner's own and is private: it is in `admin_config`, one
 * document for each file, and never in this public repository (ADR 0060).
 * library.js reads and writes the documents.
 */
import { createHash } from 'node:crypto';
import { AuthoredError } from '../http/error-response.js';

/**
 * cosmos-client.js ADMIN_CONFIG_PARTITION, written again: the AI router reads
 * this file, and has to load without the database library (router.js, foot).
 * files.test.js holds the two together.
 */
export const GUIDELINE_PARTITION = 'admin_config';

/** The files, in the order they are read: how it sounds, how it adapts, what is good enough. */
export const GUIDELINE_FILES = Object.freeze({
  voice: Object.freeze({ docId: 'writing_guideline_voice', name: 'voice.md', purpose: 'How you sound, whoever you write for.' }),
  tone: Object.freeze({ docId: 'writing_guideline_tone', name: 'tone.md', purpose: 'How you adapt to the reader and the place.' }),
  content: Object.freeze({ docId: 'writing_guideline_content', name: 'content-guidelines.md', purpose: 'What makes a piece accurate, useful and ready to publish.' }),
});

export const GUIDELINE_IDS = Object.freeze(Object.keys(GUIDELINE_FILES));

/** About 7,000 words. A file is sent with every piece the site writes, so it has a ceiling. */
export const MAX_GUIDELINE_CHARS = 40_000;
export const KEPT_VERSIONS = 10;

/** A file, or a change to one, is refused. The sentence never repeats the file's text. */
export class GuidelineRefused extends AuthoredError {
  constructor(message, { status = 422, code = 'GUIDELINE_REFUSED' } = {}) {
    super(message, { status, code });
  }
}

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const FRONT_MATTER = /^---\n([\s\S]*?)\n---\n/;

/** The value of one line of the file's own header, or ''. */
function headerValue(text, key) {
  const [, header = ''] = text.match(FRONT_MATTER) || [];
  const line = header.split('\n').find((one) => one.startsWith(`${key}:`));
  return line ? line.slice(key.length + 1).trim().slice(0, 60) : '';
}

/** The text as it is kept: one kind of line ending, no byte order mark, one newline at the end. */
const tidy = (text) => `${text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim()}\n`;

/**
 * The text of a file, checked. A file whose own header names another of the
 * three is refused, because the two would then say the same thing twice.
 *
 * @param {string} id one of GUIDELINE_IDS
 * @param {unknown} raw
 * @returns {string}
 */
export function checkedText(id, raw) {
  const { name } = GUIDELINE_FILES[id];
  if (typeof raw !== 'string' || !raw.trim()) throw new GuidelineRefused(`${name} is empty. Nothing was changed.`);
  const text = tidy(raw);
  if (text.length > MAX_GUIDELINE_CHARS) {
    throw new GuidelineRefused(`${name} has ${text.length} characters and the most is ${MAX_GUIDELINE_CHARS}. Nothing was changed.`);
  }
  if (CONTROL.test(text)) throw new GuidelineRefused(`${name} is not a plain text file. Save it as Markdown and try again.`);
  if (text.includes('\uFFFD')) throw new GuidelineRefused(`${name} was not saved as UTF-8, so some letters in it are lost. Save it as UTF-8 and try again.`);
  if (!/^# \S/m.test(text)) throw new GuidelineRefused(`${name} needs a title line that starts with "# ". Nothing was changed.`);
  const says = headerValue(text, 'file').toLowerCase();
  const other = GUIDELINE_IDS.find((one) => one !== id && GUIDELINE_FILES[one].name === says);
  if (other) throw new GuidelineRefused(`That file says it is ${GUIDELINE_FILES[other].name}, not ${name}. Nothing was changed.`);
  return text;
}

/** A stored document as this module reads it: a missing or damaged one has no versions and nothing in use. */
export function asRecord(id, stored) {
  const versions = (Array.isArray(stored?.versions) ? stored.versions : []).filter(
    (one) => Number.isInteger(one?.version) && typeof one?.text === 'string' && one.text.trim()
  );
  const active = versions.some(({ version }) => version === stored?.active) ? stored.active : 0;
  return { id: GUIDELINE_FILES[id].docId, configScope: GUIDELINE_PARTITION, active, versions };
}

/** One version by its number, or a refusal. */
export function versionOf(record, version) {
  const found = record.versions.find((one) => one.version === version);
  if (!found) throw new GuidelineRefused('That version is not here any more.', { status: 404, code: 'GUIDELINE_NOT_FOUND' });
  return found;
}

/** The version the site writes with, or null. */
export const activeVersion = (record) => record.versions.find(({ version }) => version === record.active) ?? null;

const fingerprint = (text) => createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 12);

/** The changes the owner can make to a file's record. Each answers the next record. */
export const CHANGES = Object.freeze({
  /** Keep a new version and use it at once. The same text again keeps no second copy. */
  save: (record, { id, text, savedAt, savedBy }) => {
    const checked = checkedText(id, text);
    const print = fingerprint(checked);
    const same = record.versions.find((one) => one.fingerprint === print);
    if (same) return { ...record, active: same.version };
    const version = Math.max(0, ...record.versions.map((one) => one.version)) + 1;
    const added = { version, text: checked, fingerprint: print, label: headerValue(checked, 'version'), savedAt, savedBy };
    const versions = [added, ...record.versions].sort((a, b) => b.version - a.version).slice(0, KEPT_VERSIONS);
    return { ...record, active: version, versions };
  },
  /** Go back to a version that is still kept, or forward again. */
  use: (record, { version }) => ({ ...record, active: versionOf(record, version).version }),
  /** Write without this file. Its versions stay. */
  stop: (record) => ({ ...record, active: 0 }),
});
