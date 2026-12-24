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
 * The parts directly inside a node. A `<template>` keeps what is inside it in
 * a separate holder (`content`), which is read as its inside here.
 */
const kids = (node) => (node.content ? node.content.childNodes : node.childNodes) || [];

const isElement = (node) => typeof node.tagName === 'string';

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

/** Every element under `root`, in reading order. */
function elementsUnder(root) {
  const found = [];
  const left = [...kids(root)].reverse();
  while (left.length) {
    const node = left.pop();
    if (isElement(node)) found.push(node);
    const inside = kids(node);
    for (let i = inside.length - 1; i >= 0; i -= 1) left.push(inside[i]);
  }
  return found;
}

/** The text inside a node: every piece of text under it, joined. Comments are not text. */
function textOf(start) {
  const pieces = [];
  const left = [start];
  while (left.length) {
    const node = left.pop();
    if (node.nodeName === '#text') pieces.push(node.value);
    else if (node.nodeName !== '#comment') {
      const inside = kids(node);
      for (let i = inside.length - 1; i >= 0; i -= 1) left.push(inside[i]);
    }
  }
  return pieces.join('');
}

const attrOf = (node, name) => node.attrs?.find((attr) => attr.name === name)?.value;

/**
 * One simple selector, such as `meta[name="description"]`, `.ad` or `#content`:
 * an optional tag name (or `*`), then any number of `.class`, `#id` and
 * `[name="value"]` parts.
 */
const SIMPLE = /^(\*|[a-z][a-z0-9-]*)?((?:\.[\w-]+|#[\w-]+|\[[\w:-]+="[^"\]]*"\])*)$/i;
const PART = /\.([\w-]+)|#([\w-]+)|\[([\w:-]+)="([^"\]]*)"\]/g;

/**
 * The attributes a `[name="value"]` part may name. Each of these is compared
 * exactly, capitals included, apart from `type`. Any other name is refused:
 * HTML compares some values without regard to capitals (`rel`, `lang`,
 * `http-equiv` and more), and a part that got that wrong would find nothing
 * and say nothing.
 */
const EXACT_ATTRIBUTES = new Set(['name', 'property', 'itemprop', 'role', 'class', 'id']);

/** Turns one simple selector into a test of an element. */
function compileSimple(text, whole) {
  const match = SIMPLE.exec(text);
  if (!match || !text) throw new Error(`loadHtml does not read the selector "${whole}"`);
  const tag = match[1] && match[1] !== '*' ? match[1].toLowerCase() : null;
  const tests = [];
  for (const [, cls, id, name, value] of match[2].matchAll(PART)) {
    if (cls) tests.push((el) => (attrOf(el, 'class') || '').split(/\s+/).includes(cls));
    else if (id) tests.push((el) => attrOf(el, 'id') === id);
    // A `type` is compared without regard to capitals, as HTML says it is
    // (`TYPE="Application/LD+JSON"` is the same type); every other value is exact.
    else if (name.toLowerCase() === 'type')
      tests.push((el) => attrOf(el, 'type')?.toLowerCase() === value.toLowerCase());
    else if (EXACT_ATTRIBUTES.has(name.toLowerCase()))
      tests.push((el) => attrOf(el, name.toLowerCase()) === value);
    else throw new Error(`loadHtml does not read the selector "${whole}"`);
  }
  return (el) => (!tag || el.tagName === tag) && tests.every((test) => test(el));
}

/**
 * Turns a selector into a test of an element. It reads a list separated by
 * commas, each entry one simple selector or several separated by spaces
 * ("an `article` inside a `main`"). Anything else (`>`, `+`, `:first-child`,
 * `[href]`) is refused out loud, so a selector this file cannot read never
 * quietly finds nothing. A value in quotes cannot hold a space, a comma or a
 * `]`: the list is split on those first, so such a selector is refused too.
 */
function compile(selector) {
  const entries = selector.split(',').map((entry) => {
    const steps = entry.trim().split(/\s+/).map((step) => compileSimple(step, selector));
    const last = steps.pop();
    if (!steps.length) return last;
    return (el) => {
      if (!last(el)) return false;
      // The nearest holder that matches each step, working outwards.
      let step = steps.length - 1;
      for (let up = el.parentNode; up && step >= 0; up = up.parentNode) {
        if (isElement(up) && steps[step](up)) step -= 1;
      }
      return step < 0;
    };
  });
  return (el) => entries.some((entry) => entry(el));
}

/** A list of elements found in a page, with the few things this app does to one. */
class Found {
  constructor(nodes) {
    this.nodes = nodes;
    this.length = nodes.length;
  }

  toArray() {
    return [...this.nodes];
  }

  /** Calls `fn(index, element)` for each, as the callers already do. */
  each(fn) {
    this.nodes.forEach((node, index) => fn(index, node));
    return this;
  }

  first() {
    return new Found(this.nodes.slice(0, 1));
  }

  /** The text of every element in the list, joined. */
  text() {
    return this.nodes.map(textOf).join('');
  }

  /** The HTML inside the first element, or null when the list is empty. */
  html() {
    return this.length ? serialize(this.nodes[0]) : null;
  }

  /**
   * With one argument, the first element's attribute (undefined when absent);
   * with two, sets it on each, as text. To take one away, use `removeAttr`.
   */
  attr(name, value) {
    if (value === undefined) return this.length ? attrOf(this.nodes[0], name) : undefined;
    for (const node of this.nodes) {
      const held = node.attrs.find((attr) => attr.name === name);
      if (held) held.value = String(value);
      else node.attrs.push({ name, value: String(value) });
    }
    return this;
  }

  removeAttr(name) {
    for (const node of this.nodes) node.attrs = node.attrs.filter((attr) => attr.name !== name);
    return this;
  }

  /**
   * Takes every element in the list out of the page, with what is inside it.
   * Each holder is rewritten once, however many of its parts go.
   */
  remove() {
    const going = new Set(this.nodes);
    const holders = new Set(this.nodes.map((node) => node.parentNode).filter(Boolean));
    for (const holder of holders) {
      holder.childNodes = holder.childNodes.filter((child) => !going.has(child));
    }
    for (const node of this.nodes) node.parentNode = null;
    return this;
  }

  /**
   * Takes every element in the list out of the page and leaves what was inside
   * it in its place. The parts themselves move up, never a copy of them.
   */
  unwrap() {
    const going = new Set(this.nodes);
    const holders = new Set();
    for (const node of this.nodes) {
      if (node.parentNode && !going.has(node.parentNode)) holders.add(node.parentNode);
    }
    for (const holder of holders) {
      const kept = [];
      const left = [...holder.childNodes].reverse();
      while (left.length) {
        const child = left.pop();
        if (!going.has(child)) {
          child.parentNode = holder;
          kept.push(child);
          continue;
        }
        const inside = kids(child);
        for (let i = inside.length - 1; i >= 0; i -= 1) left.push(inside[i]);
        inside.length = 0;
        child.parentNode = null;
      }
      holder.childNodes = kept;
    }
    return this;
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
