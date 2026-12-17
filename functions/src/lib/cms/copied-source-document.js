/**
 * The copied-page check (copied-source.js) applied to a whole content
 * document: which of its fields hold text, and the signs found in them.
 * Kept apart from content-quality.js, which scores a piece; this only says
 * where a piece's text is.
 */
import { findCopiedSourceSignsIn } from './copied-source.js';
import { CONTRACTS } from './publish-contracts.js';

/** The fields a piece's main text may be in, in the order it is read. */
export const PRIMARY_BODY_FIELDS = Object.freeze(['postContent', 'blogDraft', 'content', 'Content']);

/**
 * Every field that holds text in any kind of piece (an article, a framework,
 * a design, a code page, an interview), each named once. The check reads all
 * of them whatever kind the document says it is: an older document can name
 * one kind and be published as another, and each route would otherwise pick
 * its own list and they could disagree.
 */
export const ALL_BODY_FIELDS = Object.freeze([
  ...new Set([
    ...PRIMARY_BODY_FIELDS,
    ...Object.values(CONTRACTS).flatMap((contract) => contract.bodyFields),
  ]),
]);

/**
 * The copied-page signs (copied-source.js) in a document, as `{ kind, detail }`
 * rows. Every field that can hold the piece's text is read, not only the one
 * the word count uses: six live pieces showed a short summary while a later
 * field held the copied page.
 *
 * @param {object} data the content document
 */
export function copiedSourceSignsOf(data = {}) {
  // An interview keeps its text in its questions and answers, which no body
  // field holds until the publish step joins them.
  const qa = Array.isArray(data.qa) ? data.qa.flatMap((item) => [item?.q, item?.a]) : [];
  return findCopiedSourceSignsIn([...ALL_BODY_FIELDS.map((field) => data[field]), ...qa]);
}
