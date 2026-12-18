import { postJSON } from '@/lib/api';

export async function unpublishToInspected(contentId, currentStatus, reviewNotes) {
  return postJSON('unpublishContentToInspected', {
    contentId,
    currentStatus,
    reviewNotes,
  });
}

export async function requestContentInspection(contentId) {
  return postJSON('requestContentInspection', { contentId });
}

export async function saveContentSchedule({
  contentId,
  instantPublish = true,
  scheduledPublishDate = null,
  publishTarget = null,
}) {
  return postJSON('saveContentSchedule', {
    contentId,
    instantPublish,
    scheduledPublishDate,
    publishTarget,
  });
}

export async function resetContentReviewState(contentId) {
  return postJSON('resetContentReviewState', { contentId });
}

/**
 * The clean-up for the old `Status` label on published pieces
 * (functions/src/lib/content-workflow/legacy-status.js). Without `apply` it
 * is a dry run: it lists what it would change and writes nothing.
 */
export async function cleanLegacyStatusLabels({ apply = false } = {}) {
  return postJSON('cleanLegacyStatusLabels', apply ? { apply: true } : {});
}
