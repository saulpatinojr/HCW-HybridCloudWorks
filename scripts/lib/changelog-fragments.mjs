/**
 * Changelog fragments: the rules, with no file or git access (changelog-gather.mjs has that).
 *
 * A fragment is one changelog entry in a file of its own, `changelog.d/<slug>.<section>.md`. Every pull
 * request used to add its entry at the top of the same section of CHANGELOG.md, so two open pull requests
 * collided on that file even when they shared no code. A file each cannot collide. The entries are moved
 * into CHANGELOG.md later, all at once ("gathered"), by one command in a pull request of its own.
 *
 * changelog.d/README.md is the page for people; this file is what the check and the gather both use, so
 * the two cannot disagree about what a fragment is or where its text goes. The rules are in three small
 * files under changelog/, one for each job, and this file only hands them on:
 *
 *   entry-files.mjs   an entry file's name, what it may hold, and its text as lines
 *   gather-text.mjs   where a section is in CHANGELOG.md's text, and the text with the entries added
 *   edit-rules.mjs    whether a change's edit to CHANGELOG.md is a gather, a correction, or a typed entry
 */

export * from './changelog/entry-files.mjs';
export * from './changelog/gather-text.mjs';
export * from './changelog/edit-rules.mjs';
