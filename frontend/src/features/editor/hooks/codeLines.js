// Which lines of an article are inside code: a fenced sample (between two
// lines of ``` or ~~~) or a <module type="code"> block. A `#` at the start of
// such a line is a comment, not a heading. Pure text work, used by useSections.

// The opening tag as moduleParser.js reads it.
const BLOCK_TAG = /<module\s+type="(\w+)"(?:\s+align="[^"]*")?\s*>/g;
const BLOCK_END = '</module>';
// Up to three spaces, any list marks ("- ", "1. "), the fence mark, the rest.
const OPENING = /^( {0,3}(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*)(`{3,}|~{3,})(.*)$/;

/** The fence a line opens, or null. */
function openingFence(line) {
  const match = OPENING.exec(line);
  if (!match) return null;
  const [, before, mark, info] = match;
  // Backticks later on the same line make it inline code: ```like this```.
  if (mark[0] === '`' && info.includes('`')) return null;
  // On a list line the sample is indented as far as the item's text.
  const itemIndent = before.trim() ? before.length : 0;
  return { char: mark[0], length: mark.length, info: info.trim(), itemIndent };
}

function closesFence(line, { char, length, itemIndent }) {
  const mark = line.trim();
  return (
    mark.length >= length &&
    mark === char.repeat(mark.length) &&
    line.length - line.trimStart().length <= itemIndent + 3
  );
}

/** True for an opening with a language name that `fence` would take as its own text. */
function isAnotherOpening(line, fence) {
  const other = openingFence(line);
  return Boolean(other?.info) && other.char === fence.char && other.length >= fence.length;
}

/** The last line of a fence that has no closing mark (see fenceEnd). */
function unclosedFenceEnd(lines, start) {
  const next = lines.findIndex((line, i) => i > start && (!line.trim() || /^#{2,6}\s/.test(line)));
  return (next === -1 ? lines.length : next) - 1;
}

/**
 * The last line of the fence opened on line `start`. `blockEnd` is the last
 * line of the block the fence is in, or -1; a fence never goes past it.
 *
 * Markdown runs a fence with no closing mark to the end of the text. Here it
 * stops at the next empty line or `##` heading, because the split runs on each
 * key press: the sections below must not jump into the box while a sample is
 * being typed. Another opening before any closing mark means the same thing.
 */
function fenceEnd(lines, start, fence, blockEnd) {
  for (let i = start + 1; i < lines.length; i += 1) {
    if (closesFence(lines[i], fence) || i === blockEnd) return i;
    if (blockEnd === -1 && isAnotherOpening(lines[i], fence)) break;
  }
  return unclosedFenceEnd(lines, start);
}

/** The last line of the fence that line `index` opens; the line itself when it opens none. */
function fenceEndFrom(lines, index, blockEnd) {
  const fence = openingFence(afterTags(lines[index]));
  return fence ? fenceEnd(lines, index, fence, blockEnd) : index;
}

/** The block a line leaves open: its type and its last line; null when none. */
function openBlock(lines, index) {
  const tag = [...lines[index].matchAll(BLOCK_TAG)].at(-1);
  if (!tag || lines[index].includes(BLOCK_END, tag.index)) return null;
  const end = lines.findIndex((line, i) => i > index && line.includes(BLOCK_END));
  return end === -1 ? null : { type: tag[1], end };
}

/** The part of a line after the last block tag on it. */
function afterTags(line) {
  const tag = [...line.matchAll(BLOCK_TAG)].at(-1);
  const opened = tag ? tag.index + tag[0].length : 0;
  const closed = line.includes(BLOCK_END) ? line.lastIndexOf(BLOCK_END) + BLOCK_END.length : 0;
  return line.slice(Math.max(opened, closed));
}

/**
 * For each line, whether it is inside code. The line that opens the code is
 * not counted, since it can never be a heading.
 *
 * @param {string[]} rawLines the article cut at each "\n"
 * @returns {boolean[]}
 */
export function codeLineFlags(rawLines) {
  const lines = rawLines.map((line) => line.replace(/\r$/, ''));
  const flags = lines.map(() => false);
  let blockEnd = -1;
  let index = 0;

  while (index < lines.length) {
    if (index >= blockEnd) blockEnd = -1;
    const block = blockEnd === -1 ? openBlock(lines, index) : null;
    if (block) blockEnd = block.end;

    const end = block?.type === 'code' ? blockEnd : fenceEndFrom(lines, index, blockEnd);
    flags.fill(true, index + 1, end + 1);
    // A block's last line is read again: another block can open after its tag.
    index = end > index && end === blockEnd ? end : end + 1;
  }
  return flags;
}
