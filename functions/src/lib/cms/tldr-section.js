/**
 * Moves an article's TL;DR section to its end. Runs on every Editor save and
 * on forged drafts. The browser does the same before it saves
 * (frontend/src/lib/contentDraft.js), and tldrMirror.test.js there holds the
 * two together. One difference is meant: only the browser adds a TL;DR section
 * to an article that has none.
 */
import { codeLineFlags } from './code-lines.js';

export function getHeadingMatch(line = '') {
  const match = String(line).match(/^(#{1,6})\s+(.+?)\s*$/);
  if (!match) return null;
  return { level: match[1].length, title: match[2].trim() };
}

// The heading on each line, or null. A `#` line inside code is a comment.
function headingsOf(lines) {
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
