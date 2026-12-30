/**
 * bee/hold-words.js — the owner's private list of words that keep a voice
 * note out of the Second Brain until the owner looks at it (ADR 0058).
 *
 * The words name employers and clients, so they live in the owner's own
 * partition of the Second Brain and never in this public repository. Until a
 * list has been saved once, nothing is collected at all: the owner says what
 * must stay out before anything comes in.
 *
 * A word matches whole words, whatever the capitals, accents or punctuation,
 * with an "s" or "'s" after it, "&" the same as "and", and written as one word
 * or two ("PayPal", "Pay Pal"). A short word is also matched when it was
 * written down letter by letter ("A C M E", "A.C.M.E."), which is how a name
 * made of initials often comes out of speech. Holding one note too many costs
 * a press; it cannot catch a name that was heard as another word.
 */
import { fail } from '../brain/model.js';

export const MAX_HOLD_WORDS = 200;
export const MAX_HOLD_WORD_LENGTH = 80;
/** Words up to this many letters are also matched when spelled out. */
const SPELLED_MAX = 6;
/** Words up to this many letters are also matched when written as two. */
const SPLIT_MAX = 24;

// Letters that do not come apart into a plain letter and a mark.
const PLAIN_LETTERS = { ł: 'l', ø: 'o', đ: 'd', ð: 'd', ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th', ı: 'i' };
const plain = (value) =>
  String(value)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[łøđðßæœþı]/g, (letter) => PLAIN_LETTERS[letter]);
/** A name's words, without a joining "and" or "&". */
const partsOf = (word) => {
  const all = plain(word).match(/[\p{L}\p{N}]+/gu) || [];
  const named = all.filter((part) => part !== 'and');
  return named.length ? named : all;
};

/** The list as it is stored: trimmed, without repeats, each with a letter or digit in it. */
export function validateHoldWords(input) {
  if (!Array.isArray(input) || input.length > MAX_HOLD_WORDS)
    fail(400, 'INVALID', `Hold words are a list of at most ${MAX_HOLD_WORDS}.`);
  const kept = new Map();
  for (const raw of input) {
    const word = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
    if (!word) continue;
    if (word.length > MAX_HOLD_WORD_LENGTH || partsOf(word).join('').length < 2)
      fail(400, 'INVALID', `Each hold word needs 2 to ${MAX_HOLD_WORD_LENGTH} characters, with letters or digits.`);
    const key = partsOf(word).join(' ');
    if (!kept.has(key)) kept.set(key, word);
  }
  if (!kept.size) fail(400, 'INVALID', 'Add at least one hold word: the name of an employer or client that must stay out.');
  return [...kept.values()];
}

const NOT_WORD = '[^\\p{L}\\p{N}]';
const BETWEEN_WORDS = `${NOT_WORD}+(?:and${NOT_WORD}+)?`;
// Written without spaces between words, so there is no edge of a word to look for.
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}]/u;

/** Every way the name may be written. Its letters and digits need no escaping. */
function waysToWrite(parts) {
  const letters = [...parts.join('')];
  const ways = [parts.join(BETWEEN_WORDS), letters.join('')];
  if (letters.length <= SPELLED_MAX) ways.push(letters.join(`${NOT_WORD}{1,2}`));
  // In two pieces of at least two letters each: "Pay Pal", but not "met a" for "Meta".
  if (letters.length <= SPLIT_MAX)
    for (let at = 2; at <= letters.length - 2; at++)
      ways.push(`${letters.slice(0, at).join('')}${NOT_WORD}{1,2}${letters.slice(at).join('')}`);
  return [...new Set(ways)].join('|');
}

function patternOf(word) {
  const ways = `(?:${waysToWrite(partsOf(word))})`;
  if (NO_SPACES.test(word)) return new RegExp(ways, 'u');
  return new RegExp(`(?<![\\p{L}\\p{N}])${ways}(?:${NOT_WORD}?s)?(?![\\p{L}\\p{N}])`, 'u');
}

/** The hold words found in any of the texts, as the owner wrote them. */
export function heldBy(words, ...texts) {
  const haystack = plain(texts.filter(Boolean).join('\n'));
  return words.filter((word) => patternOf(word).test(haystack));
}
