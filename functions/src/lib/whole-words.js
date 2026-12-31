/**
 * whole-words.js — an expression that finds a keyword as a whole word
 * (#2476). Used by the Second Brain's tag table and by the news categories,
 * so both read a text the same way. Nothing here does I/O.
 *
 * `a|b` is one keyword with two forms. A form's plural is found too ("agent"
 * finds "agents"). A form of several words is found with any run of spaces,
 * hyphens or slashes between them. A word counts only as a whole word,
 * whatever its capitals, so "ai" is found in "AI agents" and never in
 * "maintain"; and the ending of a web address is not a word (the "ai" of
 * "claude.ai").
 */
const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** @param {string} keyword in lower case, its forms parted by `|` */
export function wholeWord(keyword) {
  const forms = keyword.split('|').map((form) => form.split(' ').map(escape).join('[\\s/-]+'));
  return new RegExp(`(?<![\\p{L}\\p{N}]|[\\p{L}\\p{N}]\\.)(?:${forms.join('|')})s?(?![\\p{L}\\p{N}])`, 'iu');
}
