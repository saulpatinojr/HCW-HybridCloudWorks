/**
 * spoken-lines.js — lines of Markdown as sentences a voice can read: marks,
 * brackets and addresses off, one paragraph for each heading and list item
 * (ADR 0056). Used by spoken-text.js, after everything that is not prose has
 * been taken out. Pure.
 */
/** A sentence end, unless the words already have one. */
export const sentence = (value) => {
  const words = String(value ?? '').trim();
  return !words || /[.!?:;…]["”')\]]*$/.test(words) ? words : `${words}.`;
};

/** Markdown marks and brackets off one line that is already free of blocks. The lengths keep a line of open brackets from being slow. */
export function plainLine(line) {
  return line
    .replace(/!\[[^[\]]{0,500}\]\([^)]{0,2000}\)/g, '')
    .replace(/\[\^[^[\]]{1,100}\]:?/g, '')
    // The address may hold one pair of brackets of its own: `/Foo_(bar)`.
    .replace(/\[([^[\]]{0,500})\]\([^()]{0,2000}(?:\([^()]{0,500}\)[^()]{0,500})?\)/g, '$1')
    .replace(/\[([^[\]]{1,500})\]\[[^[\]]{0,200}\]/g, '$1')
    .replace(/<?\b(?:https?:\/\/|www\.)[^\s<>)]+>?/gi, '')
    .replace(/`+([^`]*)`+/g, '$1')
    .replace(/(\*\*\*|\*\*|~~)(?=\S)(.+?)\1/g, '$2')
    .replace(/(^|[\s(“"'])__(?=\S)(.+?)__(?=[\s.,;:!?)”"']|$)/g, '$1$2')
    .replace(/(^|[\s(“"'])[*_](?=\S)([^*_]+?)[*_](?=[\s.,;:!?)”"']|$)/g, '$1$2')
    .replace(/\\([\\`*_{}[\]()#+.!|~>-])/g, '$1')
    .replace(/[[\]{}]/g, ' ')
    .replace(/\p{Extended_Pictographic}\uFE0F?/gu, (mark) => (/[\d#*©®™]/u.test(mark) ? mark : ''))
    .replace(/\(\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,;:!?])/g, '$1')
    .trim();
}

const RULE_LINE = /^\s*([-*_=]\s*){3,}$/;
/** A link's address or a footnote's text, kept at the foot of the page. */
const SET_ASIDE = /^\s*\[[^\]]+\]:\s*\S/;
/** Read on a line whose runs of spaces are already one space, so neither pattern can be slow. */
const HEADING = /^ ?#{1,6} (\S.*)$/;
/** The closing marks of `## Title ##`; the # of "C#" has no space before it. */
const HEADING_END = / #+ ?$/;
/** `[!NOTE]` at the start of a call-out. */
const CALLOUT_MARK = /^ ?\[!\w{1,20}\] ?/;
const LIST_ITEM = /^\s*(?:[-*+]|(\d+)[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/;

/** The body's lines as paragraphs, each ending as a sentence; a heading and each list item stand alone. */
export function paragraphsOf(body) {
  const paragraphs = [];
  let open = [];
  const close = () => {
    const words = sentence(plainLine(open.join(' ')));
    if (/[\p{L}\p{N}]/u.test(words)) paragraphs.push(words);
    open = [];
  };
  for (const raw of body.split(/\r?\n/)) {
    // One space for many, the quote and call-out marks off, and no backslash that only breaks the line.
    const line = raw.replace(/\s+/g, ' ').replace(/^ ?(> ?)+/, '').replace(CALLOUT_MARK, '').replace(/\\ ?$/, '');
    const heading = HEADING.exec(line);
    const item = LIST_ITEM.exec(line);
    if (!line.trim() || RULE_LINE.test(line) || SET_ASIDE.test(line)) {
      close();
    } else if (heading || item) {
      close();
      open.push(heading ? heading[1].replace(HEADING_END, '') : `${item[1] ? `${item[1]}. ` : ''}${item[2]}`);
      if (heading) close();
    } else {
      open.push(line.trim());
    }
  }
  close();
  return paragraphs;
}
