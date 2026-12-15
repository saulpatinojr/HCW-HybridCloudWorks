/**
 * The guards around an agent key's schedule and publish (ADR 0050): the
 * store that pins every write to the version the checks read, and the
 * pipeline's own read of the post, checked again, so a post that went live,
 * stopped being a blog post, was deleted or was edited after the approval is
 * never published. Split from publishing.js to keep each file small.
 */

import { normalizePublishTarget } from '../cms/publish-targets.js';
import { isPreconditionFailed } from '../cosmos-precondition.js';
import { AuthoredError } from '../http/error-response.js';
import { isInterviewTarget } from '../interviews/publish-gate.js';
import { isPublicDocument, isSoftDeleted } from '../public-read-rules.js';

const targetOf = (doc) => normalizePublishTarget(doc.publishTarget, doc.type || doc.contentType);

/**
 * A blog post by every field the pipeline reads: its resolved target is blog,
 * and neither its type nor its target is an interview (the pipeline's own
 * test, publish-pipeline.js publishGates), so an interview whose target says
 * blog is still an interview.
 */
export const isAgentBlogPost = (doc) =>
  targetOf(doc) === 'blog' && !isInterviewTarget(doc.type) && !isInterviewTarget(doc.publishTarget);

/**
 * The store the schedule route writes through: it reads the document the
 * checks read, and every write carries that document's `_etag`, so a lost
 * race is a 412 the caller turns into a conflict instead of an approval.
 */
export function pinnedTo(store, doc) {
  // `approvedEtag` is the version the approval wrote, so the publish can
  // refuse a post someone edited after it was approved.
  const race = { lost: false, approvedEtag: null };
  return {
    race,
    store: {
      ...store,
      readDoc: async () => doc,
      async patchDoc(container, id, updates, options = {}) {
        try {
          const written = await store.patchDoc(container, id, updates, { ...options, ifMatch: doc._etag });
          if (container === 'content' && typeof written?._etag === 'string') race.approvedEtag = written._etag;
          return written;
        } catch (error) {
          if (isPreconditionFailed(error)) race.lost = true;
          throw error;
        }
      },
    },
  };
}

/** The sentence for a post that went live between the approval and the publish. */
export const WENT_LIVE = 'This post went live while it was being published. An agent key cannot republish a live page.';

/** The sentence for a post that stopped being a blog post between the approval and the publish. */
export const NO_LONGER_BLOG =
  'This post changed while it was being published and is no longer a blog post an agent key may publish. Read it again.';

/** The sentence for a post someone edited between the approval and the publish. */
export const EDITED_AFTER_APPROVAL =
  'This post was edited after it was approved, so it was not published. It stays approved; read it again and publish the version you checked.';

/** Why the pipeline's read of the post must stop, as an authored error, or null. */
function changedForThePipeline(doc) {
  if (doc.Live === true || isPublicDocument(doc)) return new AuthoredError(WENT_LIVE, { code: 'WENT_LIVE', status: 409 });
  if (isSoftDeleted(doc) || !isAgentBlogPost(doc)) {
    return new AuthoredError(NO_LONGER_BLOG, { code: 'NO_LONGER_BLOG', status: 409 });
  }
  return null;
}

/**
 * The pipeline's read of this post, checked again: a post that became
 * public, was deleted or stopped being a blog post after the approval is
 * refused (an authored error the pipeline answers with), so the pipeline
 * never republishes it or publishes it under another target. Other reads
 * pass through.
 */
export function recheckedRead(store, contentId, approvedEtag) {
  return async (container, id, partitionKey) => {
    const doc = await store.readDoc(container, id, partitionKey);
    if (container !== 'content' || id !== contentId) return doc;
    // Gone since the approval: refused like a post that stopped being a blog
    // post, not answered as an approved post the pipeline could not find.
    if (!doc) throw new AuthoredError(NO_LONGER_BLOG, { code: 'NO_LONGER_BLOG', status: 409 });
    const stop = changedForThePipeline(doc);
    if (stop) throw stop;
    // Only the exact version the approval wrote may be published.
    if (doc._etag !== approvedEtag) {
      throw new AuthoredError(EDITED_AFTER_APPROVAL, { code: 'EDITED_AFTER_APPROVAL', status: 409 });
    }
    return doc;
  };
}
