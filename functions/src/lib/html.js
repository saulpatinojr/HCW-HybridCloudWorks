/**
 * The one way this app turns HTML text into something it can search.
 *
 * It is cheerio's `load` with two limits on the result. A page nested
 * thousands of levels deep, or with a huge number of parts, can crash or
 * stall the package cheerio reads pages with, `domutils` (Dependabot alerts
 * 197 to 201). The fix is in domutils 4.1, which cheerio 1.2.0 cannot use,
 * and the advisory's advice until then is to limit both. Pages from outside
 * and visitors' submissions come through here, so the limits cannot be left
 * to each caller. `html.test.js` keeps every other file from loading cheerio.
 *
 * What is over a limit is cut off, not refused: the rest of the page is still
 * worth reading, and an article or exam guide is far below both numbers.
 *
 * The limits do not make every page quick. Reading the page comes first, and
 * a call that reads the same text once per level can still take seconds, so a
 * caller with outside HTML also limits how many bytes it takes in.
 */
import { load } from 'cheerio';

/** Levels of nesting kept. Chrome stops nesting at 512 as well. */
export const MAX_DEPTH = 512;
/** Parts of a page kept: elements, pieces of text and comments together. Taking
 * twice as many out of a page one by one took 16 seconds. */
export const MAX_NODES = 50_000;

/**
 * Characters read of a fragment (a piece of HTML, not a page). The parser is
 * far slower on a fragment: 2 MB of small elements took it 24 seconds.
 */
export const MAX_FRAGMENT_CHARS = 400_000;

/** Drops all but the first `keep` children of a node. */
function cut(node, keep) {
  node.children.length = keep;
  if (keep) node.children[keep - 1].next = null;
}

/**
 * Cuts a parsed page down to the limits, in reading order. A loop with its
 * own list of open nodes, never a function that calls itself: that is what
 * overflows on a deep page.
 */
function limitTree(root) {
  const open = [{ node: root, next: 0 }];
  let seen = 0;
  while (open.length) {
    const top = open.at(-1);
    const { children } = top.node;
    if (top.next >= children.length) {
      open.pop();
    } else if (seen >= MAX_NODES) {
      // Each node still open is cut in turn as the list empties.
      cut(top.node, top.next);
      open.pop();
    } else {
      const child = children[top.next];
      top.next += 1;
      seen += 1;
      if (!child.children?.length) continue;
      if (open.length >= MAX_DEPTH) cut(child, 0);
      else open.push({ node: child, next: 0 });
    }
  }
}

/** Same arguments and result as cheerio's `load`. */
export function loadHtml(html, options, isDocument) {
  const fragment = isDocument === false && typeof html === 'string';
  const $ = load(fragment ? html.slice(0, MAX_FRAGMENT_CHARS) : html, options, isDocument);
  limitTree($.root()[0]);
  return $;
}
