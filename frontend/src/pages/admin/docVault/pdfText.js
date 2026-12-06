/**
 * Text the standard PDF fonts can draw (Latin-1 only), for the Doc Vault's
 * "Download .pdf" (pdfExport.js).
 */

/**
 * Characters the standard PDF fonts lack, written as their plain equivalents.
 * Written as escapes, so no invisible space hides in the source.
 */
const PLAIN_EQUIVALENTS = new Map([
  ['\u2018', "'"],
  ['\u2019', "'"],
  ['\u201a', "'"],
  ['\u2032', "'"],
  ['\u201c', '"'],
  ['\u201d', '"'],
  ['\u201e', '"'],
  ['\u2033', '"'],
  ['\u2013', '-'],
  ['\u2014', '-'],
  ['\u2212', '-'],
  ['\u2026', '...'],
  ['\u2022', '\u00b7'],
  ['\u20ac', 'EUR'],
  ['\u2122', '(TM)'],
  ['\u00a0', ' '],
  ['\u202f', ' '],
  ['\u2009', ' '],
  ['\t', '    '],
]);
const NEEDS_EQUIVALENT = new RegExp(`[${[...PLAIN_EQUIVALENTS.keys()].join('')}]`, 'g');

/**
 * Text the standard PDF fonts can draw: Latin-1 only. A character with a
 * plain equivalent becomes it; any other is "?", so a reader sees that
 * something was there.
 */
export function toPdfText(text) {
  return String(text ?? '')
    .normalize('NFC')
    .replace(NEEDS_EQUIVALENT, (c) => PLAIN_EQUIVALENTS.get(c))
    .replace(/[^\x20-\x7e\xa1-\xff]/gu, '?');
}
