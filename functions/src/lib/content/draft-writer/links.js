/**
 * links.js — takes out every web address the owner did not choose.
 *
 * The writer is told to add no links, but a web page it reads can ask for one,
 * and an address can carry private words away in its query. So nothing is
 * trusted: links, pictures, reference definitions, HTML tags, bare addresses
 * and the addresses inside content blocks are all checked against the text the
 * owner already had. Code samples are left as they are.
 *
 * Read by a scanner and not one large pattern, so that odd text costs a fixed
 * amount of work: every search here looks a bounded distance ahead.
 */
import { MODULE_TAG_REGEX } from '../../cms/content-modules.js';
import { comparableUrl } from '../../ai/research.js';
import { linksInDraft } from '../deep-review/sources.js';

const MAX_LABEL_CHARS = 2000;
const MAX_TARGET_CHARS = 2000;
const MAX_OPEN_LABELS = 20;

/** `(url)` of a judge: true when the owner's own text already held that address. */
function chosenIn(original) {
  const known = new Set(linksInDraft(original).map(comparableUrl).filter(Boolean));
  return (value) => {
    const url = String(value || '').trim();
    return Boolean(url) && (known.has(comparableUrl(url)) || original.includes(url));
  };
}

/** Where a link's `( … )` ends, from its opening bracket: brackets inside it balance, and it is one paragraph. */
function targetEnd(text, start) {
  const limit = Math.min(text.length, start + MAX_TARGET_CHARS);
  let depth = 0;
  for (let i = start; i < limit; i += 1) {
    const char = text[i];
    if (char === '\\') i += 1;
    else if (char === '(') depth += 1;
    else if (char === ')') {
      depth -= 1;
      if (depth === 0) return i;
    } else if (char === '\n' && text[i + 1] === '\n') return -1;
    else if (char === '"' && /\s/.test(text[i - 1])) {
      // A title in quotes may hold a bracket of its own.
      const close = text.slice(i + 1, limit).indexOf('"');
      if (close >= 0) i += close + 1;
    }
  }
  return -1;
}

const addressOf = (target) => {
  const text = target.trim();
  return text.startsWith('<') ? text.slice(1).split('>')[0] : text.split(/\s/)[0];
};

/** Inline links and pictures: an unchosen link becomes its words, an unchosen picture goes. */
function withoutInlineLinks(text, isChosen) {
  let out = '';
  const open = [];
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '\\') {
      out += text.slice(i, i + 2);
      i += 1;
    } else if (char === '`') {
      const end = text.slice(i + 1, i + 1 + MAX_LABEL_CHARS).indexOf('`');
      const code = end < 0 ? '`' : text.slice(i, i + end + 2);
      out += code;
      i += code.length - 1;
    } else if (char === '[') {
      open.push({ at: out.length, image: out.endsWith('!') });
      if (open.length > MAX_OPEN_LABELS) open.shift();
      out += char;
    } else if (char === ']' && open.length) {
      const label = open.pop();
      const end = text[i + 1] === '(' && out.length - label.at <= MAX_LABEL_CHARS ? targetEnd(text, i + 1) : -1;
      if (end < 0) {
        out += char;
        continue;
      }
      const raw = text.slice(i, end + 1);
      i = end;
      if (isChosen(addressOf(raw.slice(2, -1)))) {
        out += raw;
        continue;
      }
      const words = label.image ? '' : out.slice(label.at + 1);
      out = out.slice(0, label.image ? label.at - 1 : label.at) + words;
    } else out += char;
  }
  return out;
}

const DEFINITION = /^ {0,3}\[[^\]\n]{1,500}\]:[ \t]*(\S{1,2000})[^\n]*$/gm;
const TAG = /<\/?(?:a|img|iframe|video|audio|source|script|style|object|embed|link|form|svg|base|meta)\b[^>]{0,2000}>/gi;
const ADDRESS_IN_TAG = /(?:href|src|srcset|poster|action|data|content)\s*=\s*["']?([^"'\s>]+)/gi;
/** Code first, so an address inside it is stepped over. */
const BARE = /`[^`\n]{1,2000}`|<?\b(?:https?:\/\/|www\.)[^\s<>"')\]]{1,2000}>?/gi;

const siteOf = (address) => address.replace(/^<?(?:https?:\/\/)?(?:[^/@\s]*@)?(?:www\.)?/i, '').split(/[/?#:>]/)[0];

function cleanText(text, isChosen) {
  return withoutInlineLinks(text, isChosen)
    .replace(DEFINITION, (raw, target) => (isChosen(target.replace(/^<|>$/g, '')) ? raw : ''))
    .replace(TAG, (raw) => {
      if (raw.startsWith('</')) return raw;
      const addresses = [...raw.matchAll(ADDRESS_IN_TAG)].map((match) => match[1]);
      return addresses.length && addresses.every(isChosen) ? raw : '';
    })
    .replace(BARE, (raw) => {
      if (raw.startsWith('`')) return raw;
      const end = /[.,;:!?>]*$/.exec(raw)[0];
      const address = raw.slice(0, raw.length - end.length).replace(/^</, '');
      // The name of the site still reads in a sentence, and is not a link.
      return isChosen(address) ? raw : `${siteOf(address)}${end.replace('>', '')}`;
    });
}

const ADDRESS_KEYS = ['imageUrl', 'videoUrl', 'url', 'src', 'href', 'link'];

/** Every text in a block's data cleaned; an address of its own that was not chosen becomes ''. */
function cleanData(value, key, isChosen) {
  if (typeof value === 'string') {
    if (ADDRESS_KEYS.includes(key)) return isChosen(value) ? value : '';
    return cleanText(value, isChosen);
  }
  if (Array.isArray(value)) return value.map((entry) => cleanData(entry, key, isChosen));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([name, entry]) => [name, cleanData(entry, name, isChosen)]));
}

function cleanBlock(raw, type, content, isChosen) {
  let data;
  try {
    data = JSON.parse(content);
  } catch {
    data = null;
  }
  if (!data || typeof data !== 'object') return raw.replace(content, () => cleanText(content, isChosen));
  const cleaned = cleanData(data, '', isChosen);
  if (type === 'links') {
    cleaned.links = (Array.isArray(cleaned.links) ? cleaned.links : []).filter((link) => link?.url);
    if (!cleaned.links.length) return '';
  }
  // A picture or a video is nothing without its address.
  if ((type === 'picture' && !cleaned.imageUrl) || (type === 'video' && !cleaned.videoUrl)) return '';
  return raw.replace(content, () => JSON.stringify(cleaned));
}

/** The text in pieces, `{ code, text }`, split at fenced code samples of either mark and any indent. */
export function codeAndText(body) {
  const pieces = [];
  let fence = null;
  let lines = [];
  const close = (code) => {
    if (lines.length) pieces.push({ code, text: lines.join('\n') });
    lines = [];
  };
  for (const line of String(body).split('\n')) {
    const mark = /^\s{0,20}(`{3,}|~{3,})/.exec(line)?.[1];
    if (!fence && mark) {
      close(false);
      fence = mark;
      lines.push(line);
    } else if (fence && mark?.startsWith(fence) && !line.trim().slice(mark.length)) {
      lines.push(line);
      close(true);
      fence = null;
    } else lines.push(line);
  }
  // An unclosed fence is not trusted to be code: what follows it is checked as text.
  close(false);
  return pieces;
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
  return codeAndText(body)
    .map(({ code, text }) => {
      if (code) return text;
      let out = '';
      let last = 0;
      for (const match of text.matchAll(new RegExp(MODULE_TAG_REGEX.source, MODULE_TAG_REGEX.flags))) {
        out += cleanText(text.slice(last, match.index), isChosen) + cleanBlock(match[0], match[1], match[3], isChosen);
        last = match.index + match[0].length;
      }
      return out + cleanText(text.slice(last), isChosen);
    })
    .join('\n');
}
