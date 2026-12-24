/**
 * The selectors `html.js` reads, such as `h2, li` or `meta[name="description"]`.
 * Only the forms this app uses; anything else is refused out loud.
 */
import { attrOf, isElement } from './html-tree.js';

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
export function compile(selector) {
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
