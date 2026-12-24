/**
 * The one way this app turns HTML text into something it can search.
 *
 * It reads the text with `parse5` (the HTML reader that follows the same rules
 * a browser does) and offers a small set of ways to look through the result:
 * the ones this app uses and no others. Until 2026-12-24 this was the `cheerio`
 * package. Cheerio brought in `domutils`, which a page nested thousands of
 * levels deep, or with a huge number of parts, could crash or stall (Dependabot
 * alerts 197 to 202); the fix was in a version cheerio could not use. Nothing
 * here depends on either package now, and `html.test.js` keeps them out.
 * The walking, the selectors and the list of found elements are in the three
 * `html-*.js` files beside this one; callers import only this file.
 *
 * Two limits on the result stay. Pages from outside and visitors' submissions
 * come through here, so the limits cannot be left to each caller. What is over
 * a limit is cut off, not refused: the rest of the page is still worth reading,
 * and an article or exam guide is far below both numbers.
 *
 * Every walk over a page in this file is a loop with its own list of what is
 * left to visit, never a function that calls itself: that is what overflows on
 * a deep page.
 *
 * The limits do not make every page quick. Reading the page comes first, so a
 * caller with outside HTML also limits how many bytes it takes in.
 */
import { parse, parseFragment, serialize } from 'parse5';
import { Found } from './html-found.js';
import { compile } from './html-select.js';
import { elementsUnder, kids, textOf } from './html-tree.js';

/** Levels of nesting kept. Chrome stops nesting at 512 as well. */
export const MAX_DEPTH = 512;
/** Parts of a page kept: elements, pieces of text and comments together. */
export const MAX_NODES = 50_000;

/**
 * Characters read of a fragment (a piece of HTML, not a page). The parser is
 * far slower on a fragment: 2 MB of small elements took it 24 seconds.
 */
export const MAX_FRAGMENT_CHARS = 400_000;

/**
 * Cuts a parsed page down to the limits, in reading order.
 */
function limitTree(root) {
  const open = [{ list: kids(root), next: 0 }];
  let seen = 0;
  while (open.length) {
    const top = open.at(-1);
    if (top.next >= top.list.length) {
      open.pop();
    } else if (seen >= MAX_NODES) {
      // Each level still open is cut in turn as the list empties.
      top.list.length = top.next;
      open.pop();
    } else {
      const inside = kids(top.list[top.next]);
      top.next += 1;
      seen += 1;
      if (!inside.length) continue;
      if (open.length >= MAX_DEPTH) inside.length = 0;
      else open.push({ list: inside, next: 0 });
    }
  }
}

/**
 * Reads HTML text. `isDocument === false` reads a piece of HTML and invents no
 * `<html>` or `<body>` around it; anything else reads a whole page. The second
 * argument is not used; it is kept so the callers did not have to change.
 *
 * The result is a function, `$`:
 *   - `$('h2, li')` finds elements (see `compile` for the selectors it reads);
 *   - `$(element)` and `$([element, ...])` wrap elements already found, and
 *     `$(null)` is an empty list;
 *   - `$.html()` is the whole page as HTML, `$.text()` its text, `$.root()` the
 *     top of the parsed page.
 * An element is parse5's own: `tagName`, and `attrs`, a list of `{ name, value }`.
 */
export function loadHtml(html, _options, isDocument) {
  const text = String(html ?? '');
  const root = isDocument === false ? parseFragment(text.slice(0, MAX_FRAGMENT_CHARS)) : parse(text);
  limitTree(root);

  const $ = (what) => {
    if (typeof what === 'string') return new Found(elementsUnder(root).filter(compile(what)));
    if (what instanceof Found) return what;
    if (what === null || what === undefined) return new Found([]);
    return new Found(Array.isArray(what) ? what : [what]);
  };
  $.html = () => serialize(root);
  $.text = () => textOf(root);
  $.root = () => root;
  return $;
}
