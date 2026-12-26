/** episode-status.js — the states a Listen & Learn chapter can be in. */

export const STATUS = {
  draft: 'draft',
  published: 'published',
  failed: 'failed',
  // Kept but off the site (ADR 0033 §4). The public reads select
  // `status = 'published'` in SQL, so an archived chapter leaves the site
  // with no change to any projection; `statusBeforeArchive` is what Restore
  // puts back.
  archived: 'archived',
};

