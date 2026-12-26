/**
 * The voice reads the body this page shows (ADR 0056): the server's choice
 * (functions/src/lib/article-audio/spoken-text.js) against normalizeArticle.
 */
import { expect, it } from 'vitest';
import { articleBodyFor } from '../../../../functions/src/lib/article-audio/spoken-text.js';
import { normalizeArticle } from './blogPostModel';

const FIELDS = ['blogDraft', 'Content', 'content', 'postContent'];

it('is the same text for every mix of body fields', () => {
  for (let mask = 1; mask < 2 ** FIELDS.length; mask += 1) {
    const doc = { type: 'blog' };
    FIELDS.forEach((field, i) => {
      if (mask & (1 << i)) doc[field] = `text of ${field}`;
    });
    // `postContent` alone is a body the page says is missing; there is nothing else to read.
    const shown = normalizeArticle(doc).body || doc.postContent;
    expect(articleBodyFor(doc), JSON.stringify(doc)).toBe(shown);
  }
});
