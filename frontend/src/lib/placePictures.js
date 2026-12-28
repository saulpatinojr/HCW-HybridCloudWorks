/**
 * Puts an article's mini pictures into its text (Drafts).
 *
 * The site's image maker draws them with the cover and says which words each
 * one belongs to (functions/src/lib/cover-style/kit/form.js `after`). A
 * picture beside the text goes above that paragraph, so the two stand side by
 * side; a full-width one goes under it. A picture already in the text, or
 * whose words are no longer there, is left out. Pure text work, so it is
 * tested without a page.
 */
import { insertBlockAt } from './insertBlock';
import { MAX_MODULES, moduleDataToString, parseModulesFromMarkdown } from './moduleParser';

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Where these words are in `body`, however its lines are broken; -1 when they are not. */
function placeOf(body, words) {
  const parts = String(words || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(escaped);
  return parts.length ? body.search(new RegExp(parts.join('\\s+'))) : -1;
}

/** `body` with `block` above the paragraph at `offset`: after the one before it, or at the top. */
function putAbove(body, offset, block) {
  const gap = body.slice(0, offset).trimEnd()
    ? body.slice(0, offset).search(/\n[ \t]*\n(?![\s\S]*\n[ \t]*\n)/)
    : -1;
  return gap === -1
    ? `${moduleDataToString(block)}\n\n${body}`
    : insertBlockAt(body, gap, block).text;
}

/** The pictures that can still be placed in `body`. */
export function picturesToPlace(body, pictures) {
  return (Array.isArray(pictures) ? pictures : []).filter(
    ({ imageUrl, after }) => imageUrl && !body.includes(imageUrl) && placeOf(body, after) !== -1
  );
}

/**
 * @param {string} body
 * @param {{ imageUrl: string, after: string, align: string, caption?: string }[]} pictures
 * @returns {{ text: string, placed: number }}
 */
export function placePictures(body, pictures) {
  let text = String(body ?? '').replace(/\r\n?/g, '\n');
  const room = MAX_MODULES - parseModulesFromMarkdown(text).modules.length;
  let placed = 0;
  for (const { imageUrl, after, align, caption } of picturesToPlace(text, pictures).slice(
    0,
    Math.max(0, room)
  )) {
    const at = placeOf(text, after);
    const block = { type: 'picture', align, imageUrl, caption: caption || '' };
    text = align === 'all' ? insertBlockAt(text, at, block).text : putAbove(text, at, block);
    placed += 1;
  }
  return { text, placed };
}
