/**
 * Moves an article's TL;DR section to its end. Runs on every Editor save and
 * on forged drafts. The browser does the same before it saves
 * (frontend/src/lib/contentDraft.js), and tldrMirror.test.js there holds the
 * two together. Two differences are meant: only the browser adds a TL;DR
 * section to an article that has none, and a sample with no closing mark runs
 * to the end of the text here, as Markdown says, while the Editor stops it
 * early because it reads text that is still being typed.
 */
import { MODULE_TAG_REGEX } from './content-modules.js';

const BLOCK_TAG = /<module\s[^>\n]{0,200}>|<\/module>/g;
// The indent and any list marks ("- ", "1. "), the fence mark, the language.
const FENCE = /^([ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*)(`{3,}|~{3,})(.*)$/;

/**
 * The text line for line, with code blocks emptied and the other block tags
 * taken out: a closing mark with </module> after it would not close a sample.
 * Inline code goes first, so a tag named in a sentence is not taken for one.
 */
function withoutBlocks(source) {
  return source
    .replace(/`[^`\n]+`/g, '`x`')
    .replace(MODULE_TAG_REGEX, (raw, type) =>
      type === 'code' ? '\n'.repeat(raw.split('\n').length - 1) : raw
    )
    .replace(BLOCK_TAG, '');
}

/** The sample that is open after `line`, or null. `open` is the one open before it. */
function sampleAfter(line, open) {
  const [, before, mark, after] = FENCE.exec(line.trimEnd()) ?? [];
  if (!mark) return open;
  // Backticks later on the same line make it inline code: ```like this```.
  if (!open) return mark[0] === '`' && after.includes('`') ? null : { mark, indent: before.length };
  const closes = !after && !before.trim() && mark.startsWith(open.mark) && before.length <= open.indent + 3;
  return closes ? null : open;
}

export function getHeadingMatch(line = '') {
  const match = String(line).match(/^(#{1,6})\s+(.+?)\s*$/);
  if (!match) return null;
  return { level: match[1].length, title: match[2].trim() };
}

/** The heading on each line, or null. A `#` line inside code is a comment. */
function headingsOf(source, lines) {
  let sample = null;
  return withoutBlocks(source)
    .split('\n')
    .map((line, index) => {
      const isText = !sample && line.trim();
      sample = sampleAfter(line, sample);
      return isText ? getHeadingMatch(lines[index]) : null;
    });
}

export function moveTldrSectionToEnd(markdown = '') {
  const source = String(markdown || '');
  if (!source.trim()) return source;

  const lines = source.split('\n');
  const headings = headingsOf(source, lines);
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
