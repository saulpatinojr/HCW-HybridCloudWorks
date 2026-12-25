/**
 * markdown.js — an article read the way the site reads it: the same Markdown
 * reader react-markdown and remark-gfm use, so a link here is a link there.
 */
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { MODULE_TAG_REGEX } from '../../cms/content-modules.js';

const EXTENSIONS = [gfm()];
// The transforms turn plain words into links after reading, and those have no
// place in the text. links.js looks for addresses in plain words itself.
const MDAST_EXTENSIONS = gfmFromMarkdown().map((extension) => ({ ...extension, transforms: [] }));

/** Every node of `text`, outer ones first, each with `start` and `end` in the text. */
export function nodesOf(text) {
  const nodes = [];
  const waiting = [fromMarkdown(text, { extensions: EXTENSIONS, mdastExtensions: MDAST_EXTENSIONS })];
  while (waiting.length) {
    const node = waiting.pop();
    nodes.push({ ...node, start: node.position.start.offset, end: node.position.end.offset });
    if (node.children) waiting.push(...node.children.toReversed());
  }
  return nodes;
}

/** `text` with each `{ start, end, text }` put in; one inside another is left out. */
export function withEdits(text, edits) {
  let out = '';
  let last = 0;
  for (const edit of edits.toSorted((a, b) => a.start - b.start || b.end - a.end)) {
    if (edit.start < last) continue;
    out += text.slice(last, edit.start) + edit.text;
    last = edit.end;
  }
  return out + text.slice(last);
}

/** The body with `onText` run on what is outside the content blocks and `onBlock(raw, type, content)` on each block. */
export function mapBody(body, onText, onBlock) {
  let out = '';
  let last = 0;
  for (const match of body.matchAll(new RegExp(MODULE_TAG_REGEX.source, MODULE_TAG_REGEX.flags))) {
    out += onText(body.slice(last, match.index)) + onBlock(match[0], match[1], match[3]);
    last = match.index + match[0].length;
  }
  return out + onText(body.slice(last));
}

const CODE = new Set(['code', 'inlineCode']);

/** The body without its code samples, for checks on the writing. */
export function withoutCode(body) {
  const strip = (text) =>
    withEdits(
      text,
      nodesOf(text)
        .filter((node) => CODE.has(node.type))
        .map((node) => ({ ...node, text: '' }))
    );
  return mapBody(body, strip, (raw, type) => (type === 'code' ? '' : raw));
}
