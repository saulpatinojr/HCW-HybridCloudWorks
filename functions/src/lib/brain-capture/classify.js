/**
 * brain-capture/classify.js — how the capture router decides what a capture
 * is about (#2476, Part A, slice one, step 2). Nothing here does I/O, and
 * nothing here calls a model: this pass is word matching against the
 * controlled tags (tag-registry.js), which costs nothing and can run on
 * every capture.
 *
 * The owner's admission model, in the order this file applies it:
 *
 *   - **Fits an existing tag** (strong evidence: at least two different
 *     words for the same tag) → `admit`, live as a private note.
 *   - **Middle confidence** (only one word points at a tag) → `propose`,
 *     held outside the graph with the tags it might have. Middle confidence
 *     holds; it never admits. A test pins that.
 *   - **Plausible new area** (real text, but no tag fits) → `propose`, with
 *     a few of its most frequent words as the area it might be.
 *   - **Genuinely useless** (fewer than MIN_USEFUL_WORDS words) → `drop`,
 *     with its reason, and it can be rescued.
 */
import { keywordHits } from './tag-registry.js';

/** A version for every decision, so a note can say which rules placed it. */
export const CLASSIFIER_VERSION = 'capture-rules-1';

/** The version when the words of a saved link's page were read too (page-words.js). */
export const PAGE_CLASSIFIER_VERSION = `${CLASSIFIER_VERSION}-page`;

/** Different keywords for one tag before a capture is admitted under it. */
export const ADMIT_MIN_HITS = 2;

/** Words with letters in them, below which a capture says too little to keep. */
export const MIN_USEFUL_WORDS = 3;

/** At most this many tags on an admitted note (MAX_TAGS.note in the vault convention). */
export const MAX_NOTE_TAGS = 5;

/** At most this many words offered as a proposed new area. */
export const MAX_PROPOSED_TERMS = 3;

const STOP_WORDS = new Set(
  (
    'about above after again also always another because before being below between both could does doing during each ' +
    'every first from have having here into itself just like made make many maybe might more most much must need needs never ' +
    'next only other over really same should since some still such than that their them then there these they thing ' +
    'things think this those through today very want were what when where which while will with without would your ' +
    'yours https http www com org net html'
  ).split(' '),
);

const wordsOf = (text) => String(text || '').normalize('NFKC').toLowerCase().match(/[\p{L}][\p{L}\p{N}'-]*/gu) || [];

/** An address's path with its % codes read; as it is written when they cannot be read. */
function readablePath(path) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** The words of a saved address: its host without the ending (".com", ".ai"), and its path. */
function addressWords(url) {
  if (!URL.canParse(url)) return '';
  const { hostname, pathname } = new URL(url);
  const host = hostname.split('.').slice(0, -1).join(' ');
  return `${host} ${readablePath(pathname)}`.replace(/[._/+-]+/g, ' ');
}

/** The text the classifier reads: the capture's words, for a saved web address the words of its host and path, and the words of its page when it was read. */
export const classifiableText = ({ text, url, pageWords }) =>
  [text || '', url && addressWords(url), pageWords].filter(Boolean).join('\n');

/** The most frequent long words, as the area a capture with no tag might be. */
function proposedTerms(text) {
  const counts = new Map();
  for (const word of wordsOf(text)) {
    if (word.length < 4 || STOP_WORDS.has(word)) continue;
    counts.set(word, (counts.get(word) || 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, MAX_PROPOSED_TERMS)
    .map(([word]) => word);
}

/**
 * The router's reading of one capture.
 *
 * @param {{ text: string, url?: string|null, pageWords?: string }} candidate
 * @returns {{ outcome: 'admit'|'propose'|'drop', reason: string, tags: string[], proposedTerms: string[], why: Record<string, string[]>, version: string }}
 */
export function classifyCandidate(candidate) {
  // A saved address's own words count too, so a link with a short note is not dropped.
  const { text, pageWords = '' } = candidate;
  const readable = classifiableText(candidate);
  const words = wordsOf(readable);
  const why = keywordHits(readable);
  const base = { tags: [], proposedTerms: [], why, version: pageWords ? PAGE_CLASSIFIER_VERSION : CLASSIFIER_VERSION };
  if (words.length < MIN_USEFUL_WORDS) return { ...base, outcome: 'drop', reason: 'not-useful', why: {} };
  const ranked = Object.entries(why).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const strong = ranked.filter(([, hits]) => hits.length >= ADMIT_MIN_HITS).map(([tag]) => tag);
  if (strong.length) return { ...base, outcome: 'admit', reason: 'fits-existing-tag', tags: strong.slice(0, MAX_NOTE_TAGS) };
  if (ranked.length)
    return { ...base, outcome: 'propose', reason: 'middle-confidence', tags: ranked.map(([tag]) => tag).slice(0, MAX_NOTE_TAGS) };
  return { ...base, outcome: 'propose', reason: 'new-area', proposedTerms: proposedTerms(`${text || ''}\n${pageWords}`) };
}
