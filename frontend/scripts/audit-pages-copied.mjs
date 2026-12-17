/**
 * The copied-text check of audit-published-pages.mjs, in its own file so the
 * entry stays a crawl: is a page's text a copy of another site's page?
 * Pure functions, no browser; audit-published-pages.test.js calls them
 * through the entry's re-export.
 */
// The same rule the publish step uses, so the audit and the publish gate
// call the same pages a copy. That file has no imports of its own.
import { findCopiedSourceSignsIn } from '../../functions/src/lib/cms/copied-source.js';

/** Every piece of text inside a parsed JSON value, however deep. */
function textsIn(value, out = []) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) for (const item of value) textsIn(item, out);
  else if (value && typeof value === 'object')
    for (const item of Object.values(value)) textsIn(item, out);
  return out;
}

/**
 * The copied-text signs on a page, each named once: from the text a visitor
 * reads, and from each field of the record the page carries in its source
 * (the `data-prerendered-seed` attribute, as JSON). Six live articles showed
 * a two-line summary while a stored field was another site's page frame
 * (2026-12-17), so the visible text alone is not enough. A seed that is not
 * JSON is passed over; the visible text is still judged.
 */
export function copiedSourceOf(mainText, seedJson) {
  let seedTexts = [];
  try {
    seedTexts = seedJson ? textsIn(JSON.parse(seedJson)) : [];
  } catch {
    seedTexts = [];
  }
  return findCopiedSourceSignsIn([mainText, ...seedTexts]).map((sign) => sign.kind);
}
