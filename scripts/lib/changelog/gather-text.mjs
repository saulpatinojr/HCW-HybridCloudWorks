/**
 * Where entries go in CHANGELOG.md's text, and the text with them added. No file or git access.
 * lib/changelog-fragments.mjs says what an entry file is for.
 */
import { CHANGELOG, SECTIONS, UNRELEASED, entryLines, parseName } from './entry-files.mjs';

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
