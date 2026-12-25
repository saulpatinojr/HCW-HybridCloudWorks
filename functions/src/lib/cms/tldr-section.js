/**
 * Moves an article's TL;DR section to its end. Runs on every Editor save and
 * on forged drafts. The browser does the same before it saves
 * (frontend/src/lib/contentDraft.js), and tldrMirror.test.js there holds the
 * two together. Two differences are meant: only the browser adds a TL;DR
 * section to an article that has none, and a sample with no closing mark runs
 * to the end of the text here, as Markdown says, while the Editor stops it
 * early because it reads text that is still being typed.
 */
const CODE_BLOCK = /<module\s+type="code"[^>]{0,200}>(?!.*<\/module>)/;
const BLOCK_TAG = /<module\s[^>]{0,200}>|<\/module>/g;
const BLOCK_END = '</module>';
// The indent, any list marks ("- ", "1. "), a fence mark, the language.
const LINE = /^([ \t]*)((?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*)(?:(`{3,}|~{3,})(.*))?/;

/** How far the text of the list item around a line is indented; 0 outside a list. */
function itemAfter(line, item) {
  const [, indent, marks] = LINE.exec(line);
  if (marks && indent.length <= item + 3) return indent.length + marks.length;
  return line.trim() && !indent ? 0 : item;
}

/** The sample a line opens, or null. Marks further in than three spaces are plain text. */
function sampleOpenedBy(line, item) {
  const [, indent, , mark, language] = LINE.exec(line);
  if (!mark || indent.length > item + 3) return null;
  // Backticks later on the same line make it inline code: ```like this```.
  return mark[0] === '`' && language.includes('`') ? null : { mark, item };
}

function closes(line, { mark, item }) {
  const [, indent, marks, found, after] = LINE.exec(line);
  return Boolean(found?.startsWith(mark)) && !after && !marks && indent.length <= item + 3;
}

/**
 * For each line, whether it is inside a sample or a code block. The line that
 * opens it is not counted, since it can never be a heading.
 */
export function codeLineFlags(lines) {
  const lastEnd = lines.findLastIndex((line) => line.includes(BLOCK_END));
  let sample = null;
  let inBlock = false;
  let item = 0;

  return lines.map((raw, index) => {
    const wasCode = Boolean(sample) || inBlock;
    if (inBlock && !raw.includes(BLOCK_END)) return true;
    // Inline code goes first, so a tag named in a sentence is not taken for one.
    const text = raw.trimEnd().replace(/`[^`]+`/g, '`x`');
    inBlock = !sample && index < lastEnd && CODE_BLOCK.test(text);
    // The tags go too: a mark with </module> after it still closes a sample.
    const line = text.replace(BLOCK_TAG, '').trimEnd();
    if (sample) {
      if (closes(line, sample)) sample = null;
    } else if (!inBlock) {
      item = itemAfter(line, item);
      sample = sampleOpenedBy(line, item);
    }
    return wasCode;
  });
}

export function getHeadingMatch(line = '') {
  const match = String(line).match(/^(#{1,6})\s+(.+?)\s*$/);
  if (!match) return null;
  return { level: match[1].length, title: match[2].trim() };
}

/** The heading on each line, or null. A `#` line inside code is a comment. */
export function headingsOf(lines) {
  const inCode = codeLineFlags(lines);
  return lines.map((line, index) => (inCode[index] ? null : getHeadingMatch(line)));
}

export function moveTldrSectionToEnd(markdown = '') {
  const source = String(markdown || '');
  if (!source.trim()) return source;

  const lines = source.split('\n');
  const headings = headingsOf(lines);
  let startIndex = -1;
  let headingLevel = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const heading = headings[index];
    if (heading && /^tl;?dr\b/i.test(heading.title)) {
      startIndex = index;
      headingLevel = heading.level;
      break;
    }
  }

  if (startIndex < 0) return source;

  let endIndex = lines.length;
  for (let index = startIndex + 1; index < lines.length; index += 1) {
    const heading = headings[index];
    if (heading && heading.level <= headingLevel) {
      endIndex = index;
      break;
    }
  }

  const before = lines.slice(0, startIndex).join('\n').trimEnd();
  const section = lines.slice(startIndex, endIndex).join('\n').trim();
  const after = lines.slice(endIndex).join('\n').trim();

  if (!section) return source;

  return [before, after, section].filter(Boolean).join('\n\n').trim();
}

export function ensureTldrSectionAtEnd(markdown = '') {
  const source = String(markdown || '').trim();
  if (!source) return '';
  return moveTldrSectionToEnd(source);
}
