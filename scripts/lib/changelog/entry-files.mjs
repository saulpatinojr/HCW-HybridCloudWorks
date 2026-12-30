/**
 * A changelog entry file: its name, what it may hold, and its text as lines for CHANGELOG.md.
 * No file or git access. lib/changelog-fragments.mjs says what an entry file is for.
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

/** A text as its lines, whichever line endings it came with. */
export const toLines = (text) => String(text ?? '').replace(/\r\n/g, '\n').split('\n');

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
  } else if (!lines.join('\n').slice(4).includes('**')) {
    problems.push('opens its bold first sentence with "**" and never closes it; end that sentence with "**"');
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
