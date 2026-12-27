/**
 * The headings of an article written in markdown, for the "In this article"
 * list beside it and for the anchors the list points at. Both sides use
 * `headingId`, so a link and its heading cannot drift apart.
 */

/** The words of a heading without their markdown marks. */
function plainText(markdown) {
  return markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~]+/g, '')
    .replace(/\s+#+\s*$/, '')
    .trim();
}

/** The anchor for a heading: lower case words joined by hyphens. */
export function headingId(text) {
  const words = String(text)
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return words ? `part-${words}` : undefined;
}

/**
 * The main headings (`#` and `##`) of a markdown body, in order, each once.
 * Lines inside a code block are code, not headings.
 */
export function articleHeadings(body) {
  const found = new Map();
  let inCode = false;
  for (const line of String(body || '').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inCode = !inCode;
    const match = !inCode && /^#{1,2}\s+(\S.*)$/.exec(line);
    if (match) {
      const text = plainText(match[1]);
      const id = headingId(text);
      if (id && !found.has(id)) found.set(id, { id, text });
    }
  }
  return [...found.values()];
}

/**
 * The body without a first heading that only says the title again: the page
 * shows the title above it already.
 */
export function withoutRepeatedTitle(body, title) {
  const text = String(body || '');
  const match = /^\s*#{1,2}\s+(\S.*)(?:\n|$)/.exec(text);
  if (!match || headingId(plainText(match[1])) !== headingId(title)) return text;
  return text.slice(match[0].length).trimStart();
}
