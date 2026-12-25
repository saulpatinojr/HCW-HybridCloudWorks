// Which lines of an article are inside code: a fenced sample (between two
// lines of ``` or ~~~) or a <module type="code"> block. A `#` at the start of
// such a line is a comment, not a heading. Pure text work, used by the
// Editor's sections (useSections.js) and the TL;DR move (contentDraft.js).
// The server's TL;DR move has a shorter reading of its own
// (functions/src/lib/cms/tldr-section.js); tldrMirror.test.js compares them.

// The opening tag as moduleParser.js reads it.
const BLOCK_TAG = /<module\s+type="(\w+)"(?:\s+align="[^"]*")?\s*>/g;
const BLOCK_END = '</module>';
// The indent, any list marks ("- ", "1. "), then the rest of the line.
const LINE_START = /^( *)((?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*)/;
const FENCE_MARK = /^(`{3,}|~{3,})(.*)$/;

/**
 * How far the text of the list item around a line is indented: what `line`
 * itself sets when it is a list line, else `before`, the answer for the line
 * above it. A line at the left edge ends the list.
 */
function itemIndentAt(line, before) {
  const [start, indent, marks] = LINE_START.exec(line);
  if (indent.length > before + 3) return before;
  if (marks) return start.length;
  return line.trim() && !indent ? 0 : before;
}

/**
 * The fence a line opens, or null. It may stand up to three spaces in from
 * the left edge, or from the text of the list item it is in.
 */
function openingFence(line, itemIndent) {
  const [start, indent] = LINE_START.exec(line);
  const match = FENCE_MARK.exec(line.slice(start.length));
  if (!match || indent.length > itemIndent + 3) return null;
  const [, mark, info] = match;
  // Backticks later on the same line make it inline code: ```like this```.
  if (mark[0] === '`' && info.includes('`')) return null;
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
  const other = openingFence(line, fence.itemIndent);
  return Boolean(other?.info) && other.char === fence.char && other.length >= fence.length;
}

/** The last line of a fence that has no closing mark (see fenceEnd). */
function unclosedFenceEnd(lines, start) {
  const next = lines.findIndex((line, i) => i > start && (!line.trim() || /^#{2,6}\s/.test(line)));
  return (next === -1 ? lines.length : next) - 1;
}

/** True for a `##` heading with an empty line above it. */
function startsSection(lines, index) {
  return /^#{2,6}\s/.test(lines[index]) && !lines[index - 1].trim();
}

/**
 * The last line of the fence opened on line `start`, and whether it has no
 * closing mark. `blockEnd` is the last line of the block the fence is in, or
 * -1; a fence never goes past it.
 *
 * Markdown runs a fence with no closing mark to the end of the text. Here it
 * stops at the next empty line or `##` heading, because the split runs on each
 * key press: the sections below must not jump into the box while a sample is
 * being typed. Another opening before any closing mark means the same thing,
 * and so does a new section when `careful` (see codeLineFlags).
 */
function fenceEnd(lines, start, fence, { blockEnd, careful }) {
  for (let i = start + 1; i < lines.length; i += 1) {
    if (closesFence(lines[i], fence) || i === blockEnd) return { end: i, unclosed: false };
    const cutOff = isAnotherOpening(lines[i], fence) || (careful && startsSection(lines, i));
    if (blockEnd === -1 && cutOff) break;
  }
  return { end: unclosedFenceEnd(lines, start), unclosed: true };
}

/** The last block tag on a line. One named in inline code (`<module …>`) is text. */
function lastTag(line) {
  return [...line.matchAll(BLOCK_TAG)]
    .filter((tag) => line.slice(0, tag.index).split('`').length % 2 === 1)
    .at(-1);
}

/** The block a line leaves open: its type and its last line; null when none. */
function openBlock(lines, index) {
  const tag = lastTag(lines[index]);
  if (!tag || lines[index].includes(BLOCK_END, tag.index)) return null;
  const end = lines.findIndex((line, i) => i > index && line.includes(BLOCK_END));
  return end === -1 ? null : { type: tag[1], end };
}

/** The part of a line after the last block tag on it. */
function afterTags(line) {
  const tag = lastTag(line);
  const opened = tag ? tag.index + tag[0].length : 0;
  const closed = line.includes(BLOCK_END) ? line.lastIndexOf(BLOCK_END) + BLOCK_END.length : 0;
  return line.slice(Math.max(opened, closed));
}

/** One reading of the lines: which are code, and whether a fence was left open. */
function readLines(lines, careful) {
  const flags = lines.map(() => false);
  let anyUnclosed = false;
  let blockEnd = -1;
  let itemIndent = 0;
  let index = 0;

  while (index < lines.length) {
    if (index >= blockEnd) blockEnd = -1;
    const block = blockEnd === -1 ? openBlock(lines, index) : null;
    if (block) blockEnd = block.end;

    let end = index;
    if (block?.type === 'code') {
      end = blockEnd;
    } else {
      const rest = afterTags(lines[index]);
      itemIndent = itemIndentAt(rest, itemIndent);
      const fence = openingFence(rest, itemIndent);
      if (fence) {
        let unclosed;
        ({ end, unclosed } = fenceEnd(lines, index, fence, { blockEnd, careful }));
        anyUnclosed ||= unclosed;
      }
    }

    flags.fill(true, index + 1, end + 1);
    // A block's last line is read again: another block can open after its tag.
    index = end > index && end === blockEnd ? end : end + 1;
  }
  return { flags, anyUnclosed };
}

/**
 * For each line, whether it is inside code. The line that opens the code is
 * not counted, since it can never be a heading.
 *
 * A fence left open means the marks may be paired wrongly: a ``` just typed
 * takes the opening mark of a plain sample further down as its end. The lines
 * are then read again, and no fence may run into a new section.
 *
 * @param {string[]} rawLines the article cut at each "\n"
 * @returns {boolean[]}
 */
export function codeLineFlags(rawLines) {
  const lines = rawLines.map((line) => line.replace(/\r$/, ''));
  const { flags, anyUnclosed } = readLines(lines, false);
  return anyUnclosed ? readLines(lines, true).flags : flags;
}
