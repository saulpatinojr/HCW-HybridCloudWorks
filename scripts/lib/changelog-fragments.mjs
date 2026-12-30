/**
 * Changelog fragments: the rules, with no file or git access (changelog-gather.mjs has that).
 *
 * A fragment is one changelog entry in a file of its own, `changelog.d/<slug>.<section>.md`. Every pull
 * request used to add its entry at the top of the same section of CHANGELOG.md, so two open pull requests
 * collided on that file even when they shared no code. A file each cannot collide. The entries are moved
 * into CHANGELOG.md later, all at once ("gathered"), by one command in a pull request of its own.
 *
 * changelog.d/README.md is the page for people; this file is what the check and the gather both use, so
 * the two cannot disagree about what a fragment is or where its text goes.
 */

export const FOLDER = 'changelog.d';
export const CHANGELOG = 'CHANGELOG.md';
/** The one file in the folder that is not an entry. */
export const README = 'README.md';
export const UNRELEASED = '## [Unreleased]';

/** Section word in a file name → its heading in CHANGELOG.md, in Keep a Changelog's order. */
export const SECTIONS = Object.freeze({
  added: 'Added',
  changed: 'Changed',
  deprecated: 'Deprecated',
  removed: 'Removed',
  fixed: 'Fixed',
  security: 'Security',
});

const SECTION_WORDS = Object.keys(SECTIONS);
const NAME = /^([a-z0-9][a-z0-9-]*)\.([a-z]+)\.md$/;
/** The four lines git writes where two changes collide (the last is the three-way form's). */
const CONFLICT_MARKER = /^(?:<{7}|={7}|>{7}|\|{7})(?: |$)/;

const toLines = (text) => String(text ?? '').replace(/\r\n/g, '\n').split('\n');

/** `<slug>.<section>.md` → its two parts, or null when the name has another shape. */
export function parseName(fileName) {
  const match = NAME.exec(fileName);
  return match ? { slug: match[1], section: match[2] } : null;
}

/** True for a name the gather would take: the right shape and a known section. */
export function isFragmentName(fileName) {
  const parsed = parseName(fileName);
  return parsed !== null && SECTION_WORDS.includes(parsed.section);
}

function nameProblems(fileName) {
  const parsed = parseName(fileName);
  if (!parsed) {
    return [
      `is not named <slug>.<section>.md (lower-case letters, digits and hyphens, then one of ${SECTION_WORDS.join(', ')}), for example fix-login-redirect.fixed.md`,
    ];
  }
  if (!SECTION_WORDS.includes(parsed.section)) {
    return [`names the section "${parsed.section}", which is not one of ${SECTION_WORDS.join(', ')}`];
  }
  return [];
}

/** What is wrong with one line after the first, or null. Blank lines are fine. */
function lineProblem(line, number) {
  if (line.trim() === '' || line.startsWith('  ')) return null;
  if (line.startsWith('- ')) return `line ${number} starts a second entry; one file holds one entry`;
  return `line ${number} is not part of the entry: every line after the first starts with two spaces`;
}

function bodyProblems(lines) {
  const markers = lines.flatMap((line, index) => (CONFLICT_MARKER.test(line) ? [index + 1] : []));
  if (markers.length > 0) {
    return [`has a merge conflict marker on line ${markers.join(', ')}; resolve the conflict first`];
  }
  const problems = [];
  if (!lines[0].startsWith('- **')) {
    problems.push('must start with "- **" (one bullet whose first sentence is in bold), as entries in CHANGELOG.md do');
  }
  lines.slice(1).forEach((line, index) => {
    const problem = lineProblem(line, index + 2);
    if (problem) problems.push(problem);
  });
  return problems;
}

/** Everything wrong with one fragment file, as sentences that follow its path. Empty when it is fine. */
export function fragmentProblems(fileName, text) {
  const names = nameProblems(fileName);
  const lines = toLines(text);
  if (lines.every((line) => line.trim() === '')) return [...names, 'is empty'];
  return [...names, ...bodyProblems(lines)];
}

/** A fragment's text as the lines that go into CHANGELOG.md: no blank line at either end, no trailing spaces. */
export function entryLines(text) {
  const lines = toLines(text).map((line) => line.trimEnd());
  while (lines.length > 0 && lines[0] === '') lines.shift();
  while (lines.length > 0 && lines.at(-1) === '') lines.pop();
  return lines;
}

/** The entries of one section, by file name, so the result never depends on the order the files were read in. */
function sectionEntries(fragments, word) {
  return fragments
    .filter((fragment) => parseName(fragment.name)?.section === word)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap((fragment) => entryLines(fragment.text));
}

/**
 * Where entries go. CHANGELOG.md has one `## [Unreleased]` heading with the same `### Added`, `### Fixed`...
 * headings repeated under it, newest group first. New entries belong to the first group, which ends at the
 * first `###` heading that repeats one already seen (or at the next `## ` heading, or the end of the file).
 */
export function currentBlock(lines) {
  const start = lines.findIndex((line) => line.trimEnd() === UNRELEASED);
  if (start === -1) throw new Error(`${CHANGELOG} has no "${UNRELEASED}" heading, so there is nowhere to put entries.`);
  const headings = new Map();
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    const name = /^### (.+)$/.exec(lines[index])?.[1].trim();
    if (lines[index].startsWith('## ') || (name && headings.has(name))) {
      end = index;
      break;
    }
    if (name) headings.set(name, index);
  }
  return { start, end, headings };
}

/** The lines to put under a heading that exists, and where: after the heading and its blank line. */
function underHeading(lines, headingIndex, entries) {
  const blankAfter = lines[headingIndex + 1] === '';
  const at = headingIndex + (blankAfter ? 2 : 1);
  const closing = lines[at] === undefined || lines[at].startsWith('#') ? [''] : [];
  return { at, insert: [...(blankAfter ? [] : ['']), ...entries, ...closing] };
}

/** The lines for sections the first group does not have yet, added at its end, each under a new heading. */
function newSections(lines, end, missing) {
  const atFileEnd = end === lines.length && lines.at(-1) === '';
  const at = atFileEnd ? end - 1 : end;
  const insert = lines[at - 1] === '' ? [] : [''];
  for (const { heading, entries } of missing) insert.push(`### ${heading}`, '', ...entries, '');
  if (atFileEnd) insert.pop();
  return { at, insert };
}

/**
 * CHANGELOG.md's text with every fragment's entry added at the top of its section. `fragments` is a list of
 * `{ name, text }`. With no fragments the text comes back unchanged, byte for byte.
 */
export function gatherInto(changelog, fragments) {
  const lines = String(changelog).split('\n');
  const { end, headings } = currentBlock(lines);
  const edits = [];
  const missing = [];
  for (const [word, heading] of Object.entries(SECTIONS)) {
    const entries = sectionEntries(fragments, word);
    if (entries.length === 0) continue;
    if (headings.has(heading)) edits.push(underHeading(lines, headings.get(heading), entries));
    else missing.push({ heading, entries });
  }
  if (missing.length > 0) edits.push(newSections(lines, end, missing));
  // From the bottom up, so an insertion never moves the place of one still to be made.
  for (const edit of edits.sort((a, b) => b.at - a.at)) lines.splice(edit.at, 0, ...edit.insert);
  return lines.join('\n');
}

/** The first group under `## [Unreleased]` as it would read once the fragments are gathered. */
export function unreleasedPreview(changelog, fragments) {
  const lines = gatherInto(changelog, fragments).split('\n');
  const { start, end } = currentBlock(lines);
  return `${lines.slice(start, end).join('\n').trimEnd()}\n`;
}

/** How many entries a changelog holds: its top-level bullets. */
export function countEntries(text) {
  return toLines(text).filter((line) => line.startsWith('- ')).length;
}

const GATHER_COMMAND = 'node scripts/changelog-gather.mjs --gather';

/**
 * Is this change's edit to CHANGELOG.md one of the two kinds allowed?
 *
 *   1. The gather itself: fragment files were deleted, and the file is exactly what the gather writes from
 *      them. Checked by doing the gather again on the base, so a hand edit cannot ride along with it.
 *   2. A correction: a typo, a link, a redaction, a note. The number of entries did not go up.
 *
 * A change that only deletes a fragment and leaves CHANGELOG.md alone (a revert of a pull request whose
 * entry was never gathered) is fine too. Anything else is an entry added by hand, and the sentence
 * returned says what to do instead. `deleted` is the fragments removed by the change, as `{ name, text }`
 * with the text they had at the base.
 */
export function changelogEditProblems({ baseChangelog, headChangelog, deleted }) {
  if (headChangelog === baseChangelog) return [];
  if (deleted.length > 0) {
    if (headChangelog === gatherInto(baseChangelog, deleted)) return [];
    return [
      `${CHANGELOG} changed and ${deleted.length} file(s) left ${FOLDER}/, but ${CHANGELOG} is not what \`${GATHER_COMMAND}\` writes from those files. A gather is made by that command alone, on a branch of its own from main: run it there and commit what it changes, with no hand edit beside it.`,
    ];
  }
  const added = countEntries(headChangelog) - countEntries(baseChangelog);
  if (added <= 0) return [];
  return [
    `${CHANGELOG} gained ${added} entr${added === 1 ? 'y' : 'ies'} by hand. Take ${added === 1 ? 'it' : 'them'} out of ${CHANGELOG} and add each one as its own file, ${FOLDER}/<slug>.<section>.md (${FOLDER}/${README} has the steps). Entries are files so that two pull requests never edit the same lines.`,
  ];
}
