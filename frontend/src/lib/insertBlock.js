/**
 * Where a content block goes when it is added at the cursor (Drafts).
 *
 * A block tag has to stand on its own between two paragraphs, so the cursor's
 * place is moved to the end of the paragraph it is in, and never lands inside
 * another block or inside a fenced code sample. Pure text work, so it is
 * tested without a page.
 */
import { moduleDataToString } from './moduleParser';

const BLOCK = /<module\b[^>]*>[\s\S]*?<\/module>/g;
// An opening fence, its closing fence of the same mark, or the end of the text
// when the sample was never closed. Any indent, because a sample under a
// numbered step is indented with it.
const FENCE = /^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\1[`~]*[ \t]*$|$(?![\s\S]))/gm;

/** The end of the match of `pattern` that `offset` is inside, or `offset`. */
function endOfRangeAround(text, pattern, offset) {
  for (const match of text.matchAll(pattern)) {
    const end = match.index + match[0].length;
    if (offset > match.index && offset < end) return end;
  }
  return offset;
}

/** The end of the paragraph at `offset`; a cursor on an empty line stays put. */
function endOfParagraph(text, offset) {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  const newline = text.indexOf('\n', offset);
  const lineEnd = newline === -1 ? text.length : newline;
  if (!text.slice(lineStart, lineEnd).trim()) return offset;
  const rest = text.slice(offset);
  const gap = rest.search(/\n[ \t]*(?:\n|$)/);
  return gap === -1 ? text.length : offset + gap;
}

/** The place in `text`, at or after `offset`, where a block may stand. */
export function blockPlaceAt(text, offset) {
  let place = Math.max(0, Math.min(Number(offset) || 0, text.length));
  // The end of one range can be inside another (a sample that shows a block
  // tag), so this is repeated until the place no longer moves. Each step only
  // moves forward, so it ends.
  for (;;) {
    let next = endOfRangeAround(text, FENCE, place);
    next = endOfRangeAround(text, BLOCK, next);
    next = endOfParagraph(text, next);
    if (next === place) return place;
    place = next;
  }
}

/**
 * `text` with the block added at the cursor, with one empty line on each side.
 * @returns {{ text: string, cursor: number }} the new text and the place just after the block
 */
export function insertBlockAt(text, offset, block) {
  // A text box counts a Windows line ending as one character, so the text is
  // put in the same form as the cursor's place.
  const source = String(text ?? '').replace(/\r\n?/g, '\n');
  const place = blockPlaceAt(source, offset);
  const before = source.slice(0, place).trimEnd();
  const after = source.slice(place).replace(/^(?:[ \t]*\n)+/, '');
  const head = `${before ? `${before}\n\n` : ''}${moduleDataToString(block)}`;
  return { text: `${head}\n\n${after}`, cursor: head.length };
}
