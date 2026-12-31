/**
 * compare-text.js: is the text of one record also in another? Pure: no
 * store, no clock.
 *
 * Text is compared as words only. Formatting, HTML tags, letter case and
 * punctuation are ignored, and so are the addresses of links and pictures,
 * because the same article may be stored once as Markdown and once as HTML.
 * A word counts as found when it sits in a run of five words that the other
 * record also has, in the same order.
 */

/** How many words in a row must be the same for them to count as found. */
export const RUN = 5;

const HTML_TAGS =
  'a|article|aside|b|blockquote|body|br|button|cite|code|dd|del|details|div|dl|dt|em|figcaption|figure|footer|h[1-6]|head|header|hr|html|i|iframe|img|ins|kbd|li|link|main|mark|meta|nav|ol|p|picture|pre|s|section|small|source|span|strong|sub|summary|sup|svg|table|tbody|td|tfoot|th|thead|time|title|tr|u|ul|video';

/**
 * One token at a time. Only the last two kinds are words; the others are read
 * so they can be passed over: an HTML tag, a Markdown picture, the address
 * of a Markdown link, a plain web address, a character written as `&name;`,
 * and the number that starts a line of a numbered list.
 */
const TOKEN = new RegExp(
  [
    String.raw`<\/?(?:${HTML_TAGS})\b[^<>]*>`,
    String.raw`!\[[^\]\n]{0,500}\]\([^)\n]{0,2000}\)`,
    String.raw`\]\([^)\n]{0,2000}\)`,
    String.raw`https?:\/\/[^\s<>"')\]]+`,
    String.raw`&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z]{2,10});`,
    String.raw`^[ \t]*\d{1,4}[.)][ \t]`,
    String.raw`([\p{L}\p{N}]+)`,
  ].join('|'),
  'gimu'
);

/** The words of a text, in order, lower case. */
export function wordsOf(value) {
  const words = [];
  for (const match of String(value ?? '').normalize('NFKC').matchAll(TOKEN)) {
    if (match[1]) words.push(match[1].toLowerCase());
  }
  return words;
}

/** Every run of `RUN` words in the given lists of words, as a set. */
export function runsOf(lists) {
  const runs = new Set();
  for (const words of lists) {
    for (let at = 0; at + RUN <= words.length; at += 1) runs.add(words.slice(at, at + RUN).join(' '));
  }
  return runs;
}

/** How many of `words` are not in any run that `runs` holds. */
export function wordsNotIn(words, runs) {
  let missing = 0;
  let foundUpTo = 0;
  for (let at = 0; at < words.length; at += 1) {
    const inRun = at + RUN <= words.length && runs.has(words.slice(at, at + RUN).join(' '));
    if (inRun) foundUpTo = at + RUN;
    if (at >= foundUpTo) missing += 1;
  }
  return missing;
}

/** A title or a short name as one line of its words, for comparing; '' when it has none. */
export const nameKey = (value) => (typeof value === 'string' ? wordsOf(value).join(' ') : '');
