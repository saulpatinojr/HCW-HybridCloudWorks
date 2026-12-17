/**
 * Signs that a piece's text is a copy of somebody else's web page rather
 * than an article.
 *
 * Why this exists: on 2026-12-17 nine live articles were found to be copies.
 * Six stored the frame of a vendor's "updates" page (its filter and sort
 * controls, "0 Updates found", no article text at all); three were a vendor's
 * post copied whole, still ending with the feed's "The post … appeared first
 * on …" line. The word-count rule did not stop them, because a page frame
 * can be long, and nothing looked at what the words were.
 *
 * Two signs, kept apart because they are different faults:
 *
 *   - `page-furniture`: several of the controls a web page draws around its
 *     content, each standing alone on its own line or in its own block
 *     (a paragraph, a list item), the way a copied page lays them out. A sentence that mentions a
 *     control ("press Save filters, then Clear filters") is not a match,
 *     because the label is not the whole line. Three different controls is
 *     the bar.
 *   - `syndicated-post`: the text ends with the line a feed adds under a
 *     syndicated post. The text above it is another site's article.
 *
 * Pure: no store, no network, no imports. The weekly page audit in
 * frontend/scripts reads this file too, so both judge a page the same way;
 * keep it free of imports so that script can load it. Every step is one
 * pass over the text: this runs on each save, on text a caller chose, so
 * nothing here may take longer on a body built to be slow.
 */

/**
 * Labels of the controls a listing page draws: filters, sorting, result
 * counts, cookie bars. Lower case. A line matches when, without its list
 * marker and a leading count ("0 updates found"), it is exactly one of these.
 */
export const PAGE_FURNITURE_PHRASES = Object.freeze([
  'save filters',
  'clear filters',
  'apply filters',
  'newest to oldest',
  'oldest to newest',
  'updates found',
  'please update your selections',
  'skip to main content',
  'accept all cookies',
  'manage cookies',
  'load more results',
]);

const FURNITURE = new Set(PAGE_FURNITURE_PHRASES);

/** How many different furniture phrases make a body a page frame. */
export const PAGE_FURNITURE_MINIMUM = 3;

/** A control's label is short; a longer line is prose and is not looked at. */
const LONGEST_FURNITURE_LINE = 60;

/** How much of the end of a text the feed's closing line is looked for in. */
const FOOTER_WINDOW = 600;

/**
 * The feed's closing line, at the very end of the text: "The post <title>
 * appeared first on <site>." Both gaps are bounded and the text handed in is
 * at most FOOTER_WINDOW long.
 */
const SYNDICATED_FOOTER = /\bthe post\b.{1,300}?\bappeared first on\b.{1,200}$/s;

/**
 * Tags that sit inside a sentence. Their text stays on the line around it,
 * so "Press <button>Save filters</button>, then …" is one line of prose and
 * not a control standing alone, while a line that is nothing but such tags
 * (buttons side by side) is a row of controls. Every other tag (a paragraph,
 * a list item, a division) starts a new line.
 */
const INLINE_TAGS = new Set([
  'a', 'abbr', 'b', 'button', 'cite', 'code', 'em', 'i', 'kbd', 'label', 'mark', 'q', 's',
  'samp', 'small', 'span', 'strong', 'sub', 'sup', 'u', 'var',
]);

/** The name of the tag whose inside (between `<` and `>`) is given: "/Button class=x" → "button". */
function tagName(inside) {
  let start = 0;
  if (inside.charCodeAt(0) === 47) start = 1;
  let end = start;
  while (end < inside.length && end - start < 12) {
    const ch = inside.charCodeAt(end) | 32;
    const letterOrDigit = (ch >= 97 && ch <= 122) || (ch >= 48 && ch <= 57);
    if (!letterOrDigit) break;
    end += 1;
  }
  return inside.slice(start, end).toLowerCase();
}

/** True when the character at `at` can follow a `<` that opens a tag: a letter, "/" then a letter, or "!". */
function startsTag(source, at) {
  let ch = source.charCodeAt(at);
  if (ch === 33) return true;
  if (ch === 47) ch = source.charCodeAt(at + 1);
  const lower = ch | 32;
  return lower >= 97 && lower <= 122;
}

/** Left where an inline tag stood; never in the text itself (it is removed from the source first). */
const INLINE_MARK = '\u0001';

/**
 * The text without its tags: a tag that sits inside a sentence leaves
 * INLINE_MARK, and any other becomes a line break, so each block's text is a line of its
 * own. One pass: a `<` followed by what can start a tag opens a possible
 * tag, a `>` closes it, and a second such `<` before any `>` means the first
 * was only a character of the text and is kept. A `<` in "a < 3 > b" opens
 * nothing.
 */
function tagsToLineBreaks(source) {
  const out = [];
  let from = 0;
  let open = -1;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source.charCodeAt(i);
    if (ch === 60) {
      // Only what can start a tag: "<p", "</p", "<!--". "a < 3" is text.
      open = startsTag(source, i + 1) ? i : -1;
    } else if (ch === 62 && open !== -1) {
      out.push(source.slice(from, open));
      out.push(INLINE_TAGS.has(tagName(source.slice(open + 1, Math.min(i, open + 14)))) ? INLINE_MARK : '\n');
      from = i + 1;
      open = -1;
    }
  }
  out.push(source.slice(from));
  return out.join('');
}

/** Spare spaces removed from one piece of a line. */
const tidy = (piece) => piece.replace(/[ \t]+/g, ' ').trim();

/**
 * The lines of a text, lower case, with tags and non-breaking spaces
 * removed. Each line is the pieces of text between its inline tags, so
 * "<button>Save filters</button><button>Clear filters</button>" is one line
 * of two pieces and "Press <button>Save filters</button> now" one line of
 * three.
 *
 * @returns {string[][]} lines, each a list of its non-empty pieces
 */
function plainLines(body) {
  return tagsToLineBreaks(String(body || '').replaceAll(INLINE_MARK, ' '))
    .replace(/&(?:nbsp|#160|#xa0);|\u00a0/gi, ' ')
    .toLowerCase()
    .split(/[\r\n]+/)
    .map((line) => line.split(INLINE_MARK).map(tidy).filter(Boolean))
    .filter((pieces) => pieces.length > 0);
}

/**
 * The control labels on one line. A line counts only when every piece of it
 * is a control's label: three buttons side by side are three controls, and
 * a sentence that names a button has other words in it and is none.
 */
function controlsOn(pieces) {
  const labels = pieces.map(controlLabel);
  return labels.every((label) => FURNITURE.has(label)) ? labels : [];
}

/** A line without its list marker and a leading count: "*   0 updates found" → "updates found". */
function controlLabel(line) {
  if (line.length > LONGEST_FURNITURE_LINE) return '';
  return line
    .replace(/^(?:[-*+•] ?)+/, '')
    .replace(/^\d{1,6} /, '')
    .trim();
}

/**
 * The signs found in one text, as `{ kind, detail }` rows; an empty list when
 * it shows neither. `detail` names what was matched from the fixed list above
 * and never quotes the text, so it is safe to show in a refusal.
 *
 * @param {string} body one field's text (HTML or markdown)
 * @returns {{ kind: 'page-furniture' | 'syndicated-post', detail: string }[]}
 */
export function findCopiedSourceSigns(body) {
  const lines = plainLines(body);
  if (lines.length === 0) return [];
  const signs = [];
  const furniture = new Set();
  for (const pieces of lines) {
    for (const label of controlsOn(pieces)) furniture.add(label);
  }
  if (furniture.size >= PAGE_FURNITURE_MINIMUM) {
    signs.push({ kind: 'page-furniture', detail: [...furniture].slice(0, 5).join(', ') });
  }
  const ending = lines
    .slice(-12)
    .map((pieces) => pieces.join(' '))
    .join(' ')
    .slice(-FOOTER_WINDOW);
  if (SYNDICATED_FOOTER.test(ending)) {
    signs.push({
      kind: 'syndicated-post',
      detail: 'ends with a feed\'s "The post … appeared first on …" line',
    });
  }
  return signs;
}

/**
 * The signs across several texts, each kind once (the first found). A piece
 * keeps its text in more than one field, and the page a visitor sees may be
 * built from a short one while a longer one holds the copy, so every field
 * that can hold text is looked at, not only the one the word count reads.
 *
 * @param {unknown[]} texts field values; anything that is not text is passed over
 */
export function findCopiedSourceSignsIn(texts) {
  const byKind = new Map();
  for (const text of texts) {
    if (typeof text !== 'string') continue;
    for (const sign of findCopiedSourceSigns(text)) {
      if (!byKind.has(sign.kind)) byKind.set(sign.kind, sign);
    }
  }
  return [...byKind.values()];
}

/** One plain sentence per sign, for the owner. */
export function describeCopiedSourceSign(sign) {
  if (sign.kind === 'page-furniture') {
    return `The text is a copy of a web page's controls, not an article (found: ${sign.detail}). Replace it with the article itself.`;
  }
  return `The text is another site's post copied whole (it ${sign.detail}). Write it in your own words and link the source, or do not publish it.`;
}

/** True when a report's signs include a page frame: the sign no bypass may pass. */
export function hasPageFurniture(signKinds) {
  return Array.isArray(signKinds) && signKinds.includes('page-furniture');
}
