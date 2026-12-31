/**
 * compare-text.js: is the text of one record also in another? Pure: no
 * store, no clock.
 *
 * Text is compared as words. Formatting, HTML tags, letter case and
 * punctuation are ignored, because the same article may be stored once as
 * Markdown and once as HTML. The description of a picture counts as words and
 * its address is ignored, because pictures were moved to new addresses. The
 * addresses of links are compared apart from the words (`addressesOf`).
 *
 * The patterns pass over as little as they can. What only looks like a tag or
 * a link is read as words: a word too many makes a record "not a copy",
 * while a word passed over could hide text that is nowhere else.
 * A word counts as found when it sits in a run of five words that the other
 * record also has, in the same order.
 */

/** How many words in a row must be the same for them to count as found. */
export const RUN = 5;

const HTML_TAGS =
  'a|article|aside|b|blockquote|body|br|button|cite|code|dd|del|details|div|dl|dt|em|figcaption|figure|footer|h[1-6]|head|header|hr|html|i|iframe|img|ins|kbd|li|link|main|mark|meta|nav|ol|p|picture|pre|s|section|small|source|span|strong|sub|summary|sup|svg|table|tbody|td|tfoot|th|thead|time|title|tr|u|ul|video';

/** Real attributes only (`name="value"`), so `<b then ... >` in a sentence is not taken for a tag. */
const ATTRIBUTES = String.raw`(?:\s{1,20}[\w:-]{1,60}=(?:"[^"<>]{0,2000}"|'[^'<>]{0,2000}'|[^\s"'<>=]{1,2000})){0,30}`;

/** The address of a link: no spaces, and with a `/`, `#`, `.` or `:` in it, so `list[a](b)` is not one. */
const LINK_ADDRESS = String.raw`<?(?=[^()\s]{0,1000}[/#.:])[^()\s]{1,1000}(?:\([^()\s]{0,200}\)[^()\s]{0,200})?`;

/** A script written without spaces between words: each character is then compared like a word. */
const UNSPACED = String.raw`[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]`;

/** A plain web address. It ends where a script without spaces begins, so a sentence after it is still read. */
const WEB_ADDRESS = String.raw`https?:\/\/(?:(?!${UNSPACED})[^\s<>"')\]])+`;

/**
 * One token at a time. Only the last kind is a word; the others are read so
 * they can be passed over: an HTML tag, the address of a Markdown link, a
 * plain web address, a character written as `&name;`, and the number that
 * starts a line of a numbered list.
 */
const TOKEN = new RegExp(
  [
    String.raw`<\/?(?:${HTML_TAGS})${ATTRIBUTES}\s{0,20}\/?>`,
    String.raw`\]\(${LINK_ADDRESS}\)`,
    WEB_ADDRESS,
    String.raw`&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z]{2,10});`,
    String.raw`^[ \t]*\d{1,4}[.)][ \t]`,
    String.raw`(${UNSPACED}|(?:(?!${UNSPACED})[\p{L}\p{N}])+)`,
  ].join('|'),
  'gimu'
);

/** The title in `[text](address "title")`: words, so it is taken out of the brackets. */
const LINK_TITLE = new RegExp(String.raw`(\]\(${LINK_ADDRESS})[ \t]{1,5}"([^"\n]{0,500})"\)`, 'giu');
const MARKDOWN_PICTURE = new RegExp(String.raw`!\[([^[\]\n]{0,1000})\]\((${LINK_ADDRESS})\)`, 'giu');
const HTML_PICTURE = new RegExp(String.raw`<img${ATTRIBUTES}\s{0,20}\/?>`, 'giu');
const ALT = /\balt=(?:"([^"]*)"|'([^']*)'|([^\s"'<>=]+))/i;
const SRC = /\bsrc=(?:"([^"]*)"|'([^']*)'|([^\s"'<>=]+))/i;

const attributeOf = (tag, pattern) => pattern.exec(tag)?.slice(1).find((value) => value !== undefined) ?? '';

/** The text with each picture replaced by its description. */
const picturesAsWords = (text) =>
  text
    .replace(LINK_TITLE, '$1) $2 ')
    .replace(MARKDOWN_PICTURE, ' $1 ')
    .replace(HTML_PICTURE, (tag) => ` ${attributeOf(tag, ALT)} `);

const PICTURE_FILE = /\.(?:png|jpe?g|gif|webp|svg|avif)$/i;
const isPictureFile = (address) => PICTURE_FILE.test(address.split(/[?#]/, 1)[0]);

/** Every plain web address in a text, without the punctuation that follows it. */
const webAddressesIn = (text) =>
  [...text.matchAll(new RegExp(WEB_ADDRESS, 'giu'))].map(([address]) =>
    address.toLowerCase().replaceAll('&amp;', '&').replace(/[.,;:!?*_`/]{1,20}$/, '')
  );

/** The web addresses a text links to: not those of pictures. */
export const addressesOf = (text) => webAddressesIn(picturesAsWords(text)).filter((address) => !isPictureFile(address));

/** The addresses of the pictures in a text, however each is written. */
export function picturesOf(text) {
  const plain = text.replace(LINK_TITLE, '$1)');
  return [
    ...[...plain.matchAll(MARKDOWN_PICTURE)].map((match) => match[2]),
    ...[...plain.matchAll(HTML_PICTURE)].map(([tag]) => attributeOf(tag, SRC) || tag),
    ...webAddressesIn(text).filter(isPictureFile),
  ].map((address) => address.toLowerCase());
}

const UNSPACED_CHARACTER = new RegExp(UNSPACED, 'gu');

/** Five words between spaces, or five characters of a script without spaces. A date, an id or an address is neither. */
export const isSentence = (text) =>
  text.trim().split(/\s+/, RUN).length >= RUN || (text.match(UNSPACED_CHARACTER)?.length ?? 0) >= RUN;

/** The words of a text, in order, lower case. */
export function wordsOf(value) {
  const words = [];
  for (const match of picturesAsWords(String(value ?? '').normalize('NFKC')).matchAll(TOKEN)) {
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
