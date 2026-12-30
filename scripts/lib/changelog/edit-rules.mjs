/**
 * Is a change's edit to CHANGELOG.md one of the kinds allowed? No file or git access.
 * lib/changelog-fragments.mjs says what an entry file is for.
 */
import { CHANGELOG, FOLDER, README, toLines } from './entry-files.mjs';
import { gatherInto } from './gather-text.mjs';

/** How many entries a changelog holds: its top-level bullets, written with any of Markdown's three marks. */
export function countEntries(text) {
  return toLines(text).filter((line) => /^[-*+] /.test(line)).length;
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
