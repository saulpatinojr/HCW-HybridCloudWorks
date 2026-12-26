/**
 * content-workflow-http.js — the content workflow write RPCs at the
 * frontend's route names. Registration only; semantics in
 * lib/content-workflow.js.
 */
import { httpRoute } from '../lib/auth/http-route.js';
import { getDefaultGuard } from '../lib/auth/default-guard.js';
import {
  readDoc,
  queryDocs,
  patchDoc,
  upsertDoc,
  deleteDoc,
  deleteDocIfMatch,
  replaceDocIfMatch,
} from '../lib/cosmos-client.js';
import { createContentWorkflowHandlers } from '../lib/content-workflow.js';
import { withArticleAudioCleanup } from '../lib/article-audio/cleanup.js';
import { createDashboardStatsMaintainer } from '../lib/triggers/dashboard-stats.js';
import { deleteBlob, getContainerClient } from '../lib/blob-storage.js';
import { deleteInterviewAssets } from '../lib/interviews/admin.js';

/**
 * The workflow RPCs over the live store and the default guard, built on each
 * call, with the dashboard counters moved on a delete the change feed never
 * delivers.
 */
const handlers = () =>
  createContentWorkflowHandlers({
    guard: getDefaultGuard(),
    // deleteDocIfMatch: deleteContentItem deletes under the read's ETag.
    // queryDocs: cleanLegacyStatusLabels lists the pieces it would change.
    store: { readDoc, queryDocs, patchDoc, upsertDoc, deleteDocIfMatch },
    // T-324: the change feed never sees a delete; move the dashboard counters here.
    onContentDeleted: withArticleAudioCleanup({ getContainerClient, deleteBlob }, (contentId) =>
      createDashboardStatsMaintainer({
        store: { readDoc, upsertDoc, replaceDocIfMatch, deleteDoc, patchDoc },
      }).applyTransition({ contentId, afterData: null })
    ),
    // ADR 0040, D10: an interview's recording and transcripts go with it.
    onInterviewDeleted: (doc, context) =>
      deleteInterviewAssets({ blobs: { deleteBlob, getContainerClient }, log: context }, doc),
  });

for (const name of [
  'saveEditorDraft',
  'unpublishContentToInspected',
  'deleteContentItem',
  'saveContentSchedule',
  'unscheduleContent',
  'softDeleteLivePage',
  'requestContentInspection',
  'resetContentReviewState',
  'cleanLegacyStatusLabels',
]) {
  httpRoute(name, {
    methods: ['POST'],
    authLevel: 'anonymous',
    route: name,
    handler: (request, context) => handlers()[name](request, context),
  });
}
