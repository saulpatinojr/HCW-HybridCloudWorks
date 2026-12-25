/**
 * links.js — takes out every web address the owner did not choose.
 *
 * The writer is told to add no links, but a web page it reads can ask for one,
 * and an address can carry private words away in its query. So nothing is
 * trusted: links, pictures, reference definitions, HTML tags, bare addresses
 * and the addresses inside content blocks are all checked against the text the
 * owner already had. Code samples stay as they are: the site shows them as
 * plain text, and a command without its address does not work.
 *
 * Taking one thing out can join its neighbours into another, so the text is
 * read again until nothing is left to take out.
 */
import { AuthoredError } from '../../http/error-response.js';
import { comparableUrl } from '../../ai/research.js';
import { linksInDraft } from '../deep-review/sources.js';
import { mapBody, nodesOf, withEdits } from './markdown.js';

const MAX_ROUNDS = 12;

/** `(…addresses)` of a judge: true when the owner's own text already held one of these spellings. */
function chosenIn(original) {
  const known = new Set(linksInDraft(original).map(comparableUrl).filter(Boolean));
  return (...spellings) =>
    spellings.some((value) => {
      const url = String(value || '').trim();
      return Boolean(url) && (known.has(comparableUrl(url)) || original.includes(url));
    });
}

const TAG = /<\/?(?:a|img|iframe|video|audio|source|script|style|object|embed|link|form|svg|base|meta)\b[^>]*>?/gi;
const ADDRESS_IN_TAG = /(?:href|src|srcset|poster|action|data|content)\s*=\s*["']?([^"'\s>]+)/gi;
const BARE = /(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi;

/** The name of the site alone: it still reads in a sentence, and is not a link. */
const siteOf = (address) =>
  address
    .replace(/^[a-z][a-z0-9+.-]*:/i, '')
    .replace(/^\/+/, '')
    .split(/[/?#]/)[0]
    .replace(/^.*@/, '')
    .replace(/^(?:www\.)+/i, '');

/** Plain words with the addresses in them cut to the name of the site. */
const withoutBare = (words, isChosen) =>
  words.replace(BARE, (raw) => {
    const end = /[.,;:!?*_~`]*$/.exec(raw)[0];
    const address = raw.slice(0, raw.length - end.length);
    return isChosen(address) ? raw : siteOf(address) + end;
  });

function mayStay(tag, isChosen) {
  if (tag.startsWith('</') || isChosen(tag)) return true;
  const addresses = [...tag.matchAll(ADDRESS_IN_TAG)].map((match) => match[1]);
  return addresses.length > 0 && addresses.every((address) => isChosen(address));
}

/**
 * HTML whose tags may all stay, as it is; otherwise its words alone. Taking out
 * just the one tag could leave the halves of another round it, so no angle
 * bracket is left at all.
 */
function withoutTags(html, isChosen) {
  if ((html.match(TAG) || []).every((tag) => mayStay(tag, isChosen))) return html;
  return html.split(/<[^<>]*>/).join(' ').split(/[<>]/).join('').trim();
}

const escaped = (words) => words.replace(/[\\`*_[\]<>&#|~!]/g, String.raw`\$&`);

/** The words of a link, as they were written. */
const wordsOf = (node, text) =>
  node.children.length ? text.slice(node.children[0].position.start.offset, node.children.at(-1).position.end.offset) : '';

/** What each kind of node becomes, given its own text. The same text back means it may stay. */
const REPLACEMENTS = {
  link(node, { raw, text, isChosen }) {
    if (isChosen(node.url, raw)) return raw;
    // `[words](address)` leaves its words; an address on its own leaves the name of the site.
    return raw.startsWith('[') ? wordsOf(node, text) : siteOf(node.url);
  },
  image: (node, { raw, isChosen }) => (isChosen(node.url) ? raw : ''),
  definition: (node, { raw, isChosen }) => (isChosen(node.url) ? raw : ''),
  html: (node, { raw, isChosen }) => withoutBare(withoutTags(raw, isChosen), isChosen),
  text(node, { raw, isChosen }) {
    const words = withoutBare(node.value, isChosen);
    if (words === node.value) return raw;
    // An address can be spelled with codes (`https&colon;`), so the words are written out plainly.
    return raw === node.value ? words : escaped(words);
  },
};

/** One reading of a piece of Markdown. */
function cleanText(text, isChosen) {
  const edits = [];
  for (const node of nodesOf(text)) {
    const raw = text.slice(node.start, node.end);
    const replaced = REPLACEMENTS[node.type]?.(node, { raw, text, isChosen }) ?? raw;
    if (replaced !== raw) edits.push({ ...node, text: replaced });
  }
  return withEdits(text, edits);
}

const ADDRESS_KEYS = new Set(['imageUrl', 'videoUrl', 'url', 'src', 'href', 'link']);

/** Every text in a block's data cleaned; an address of its own that was not chosen becomes ''. */
function cleanData(value, key, isChosen) {
  if (typeof value === 'string') {
    if (!ADDRESS_KEYS.has(key)) return cleanText(value, isChosen);
    return isChosen(value) ? value : '';
  }
  if (Array.isArray(value)) return value.map((entry) => cleanData(entry, key, isChosen));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, cleanData(entry, name, isChosen)]));
}

const dataOf = (content) => {
  try {
    const data = JSON.parse(content);
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
};

/** Blocks that are nothing without an address: what is left of one, or null when nothing is. */
const NEEDS_ADDRESS = {
  picture: (data) => (data.imageUrl ? data : null),
  video: (data) => (data.videoUrl ? data : null),
  links(data) {
    const links = (Array.isArray(data.links) ? data.links : []).filter((link) => link?.url);
    return links.length ? { ...data, links } : null;
  },
};

function cleanBlock(raw, type, content, isChosen) {
  if (type === 'code') return raw;
  const data = dataOf(content);
  if (!data) return raw.replace(content, () => cleanText(content, isChosen));
  const cleaned = cleanData(data, '', isChosen);
  const left = NEEDS_ADDRESS[type] ? NEEDS_ADDRESS[type](cleaned) : cleaned;
  if (!left) return '';
  // Written again only when something changed, so the owner's own layout stays.
  return JSON.stringify(left) === JSON.stringify(data) ? raw : raw.replace(content, () => JSON.stringify(left));
}

/**
 * `body` without any address that `original`, the owner's own text, did not
 * already hold.
 *
 * @param {string} body
 * @param {string} [original]
 */
export function withoutUnchosenLinks(body, original = '') {
  const isChosen = chosenIn(String(original));
  let text = String(body);
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const next = mapBody(
      text,
      (words) => cleanText(words, isChosen),
      (raw, type, content) => cleanBlock(raw, type, content, isChosen)
    );
    if (next === text) return text;
    text = next;
  }
  throw new AuthoredError('The writer sent back links that could not be taken out. Your draft was not changed. Try again.');
}
