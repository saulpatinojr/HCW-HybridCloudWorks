/**
 * The copied-page check (copied-source.js) applied to a whole content
 * document: which of its fields hold text, and the signs found in them.
 * Kept apart from content-quality.js, which scores a piece; this only says
 * where a piece's text is.
 */
import { findCopiedSourceSignsIn } from './copied-source.js';
import { getPublishContract } from './publish-contracts.js';

/** The fields a piece's main text may be in, in the order it is read. */
export const PRIMARY_BODY_FIELDS = Object.freeze(['postContent', 'blogDraft', 'content', 'Content']);

/**
 * The copied-page signs (copied-source.js) in a document, as `{ kind, detail }`
 * rows. Every field that can hold the piece's text is read, not only the one
 * the word count uses: six live pieces showed a short summary while a later
 * field held the copied page.
 *
 * @param {object} data the content document
 * @param {object} [contract] its publish contract; worked out from the document when not given
 */
export function copiedSourceSignsOf(data = {}, contract = null) {
  const used =
    contract || getPublishContract(data.publishTarget || data.type || data.contentType);
  // An interview keeps its text in its questions and answers, which no body
  // field holds until the publish step joins them.
  const qa = Array.isArray(data.qa) ? data.qa.flatMap((item) => [item?.q, item?.a]) : [];
  return findCopiedSourceSignsIn([
    ...[...used.bodyFields, ...PRIMARY_BODY_FIELDS].map((field) => data[field]),
    ...qa,
  ]);
}
