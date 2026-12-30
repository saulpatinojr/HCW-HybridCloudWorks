/**
 * cert-retirements/json-text.js: the words in a page's data, for a provider
 * whose pages arrive empty.
 *
 * Broadcom's certification pages hold no text of their own: the browser asks
 * the same site for the page's content as JSON and writes it in. So the
 * content is read there (`data` in pages.js), and everything after that is
 * the same as for any other page.
 */
import { readableText } from './dates.js';

/** Every piece of text in the data, in the order it stands there. */
function textsIn(data) {
  const texts = [];
  const left = [data];
  while (left.length) {
    const value = left.pop();
    if (typeof value === 'string') texts.push(value);
    else if (value && typeof value === 'object') left.push(...Object.values(value).reverse());
  }
  return texts;
}

/** The words a reader of the page sees, one line for each piece; empty when the answer is not JSON. */
export function textOfJson(body) {
  try {
    return textsIn(JSON.parse(body)).map(readableText).join('\n');
  } catch {
    return '';
  }
}
