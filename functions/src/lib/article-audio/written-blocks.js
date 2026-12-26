/**
 * written-blocks.js — the code and tables of a Markdown body, found and
 * replaced by what the caller says in their place (ADR 0056). Used by
 * spoken-text.js. Pure.
 */
const FENCE = /^\s*(?:>\s?)*(`{3,}|~{3,})(.*)$/;

/** Every fenced code block replaced by what `code()` says; one never closed runs to the end. */
export function withoutFences(body, code) {
  const kept = [];
  let fence = null;
  for (const line of body.split(/\r?\n/)) {
    const mark = FENCE.exec(line);
    if (fence) {
      // It ends at the same mark, at least as long, with nothing after it.
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null;
    } else if (mark) {
      fence = mark[1];
      kept.push(code());
    } else kept.push(line);
  }
  return kept.join('\n');
}

/** Tags that say a body is HTML, where an indented line is only an indented line. */
const HTML_BLOCK = /<(p|div|h[1-6]|ul|ol|table|section|article)\b/i;
const INDENTED = /^(?: {4}|\t)\s*\S/;

/** Code marked by four spaces: after an empty line, and not the rest of a list item. */
export function withoutIndentedCode(body, code) {
  if (HTML_BLOCK.test(body)) return body;
  const kept = [];
  let inCode = false;
  let inList = false;
  let afterGap = true;
  for (const line of body.split('\n')) {
    const empty = !line.trim();
    const indented = INDENTED.test(line);
    if (!empty && !indented) {
      inCode = false;
      inList = /^\s*(?:[-*+]|\d+[.)])\s/.test(line);
    }
    if (indented && !inCode && afterGap && !inList) {
      inCode = true;
      kept.push(code());
    } else if (!inCode) kept.push(line);
    afterGap = empty;
  }
  return kept.join('\n');
}

/** Inline code with its angle brackets as entities, so `List<string>` is not taken for a tag. */
export const guardInlineCode = (body) =>
  body.replace(/`([^`\n]{1,300})`/g, (_all, inner) => `\`${inner.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}\``);

const TABLE_RULE = /^[\s|:-]+$/;
const isTableRule = (line) => TABLE_RULE.test(line) && line.includes('|') && line.includes('--');

/** Every Markdown table (a header line, a line of dashes, then rows) replaced by what `table()` says. */
export function withoutTables(body, table) {
  const lines = body.split('\n');
  const kept = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].includes('|') && isTableRule(lines[i + 1] ?? '')) {
      kept.push(table());
      i += 1;
      while ((lines[i + 1] ?? '').includes('|')) i += 1;
    } else kept.push(lines[i]);
  }
  return kept.join('\n');
}
