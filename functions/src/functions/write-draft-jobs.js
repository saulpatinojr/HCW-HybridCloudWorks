/**
 * write-draft-jobs.js — the draft writer as a platform job.
 *
 * Writing an article takes a minute or more, so the Drafts page stores what it
 * wants on the draft (POST cms/drafts/{id}/writer), queues `write-draft` with
 * the draft's id through the generic `enqueueJob` route and polls it. The work
 * is lib/content/draft-writer/job.js. `editor`, the role that writes drafts.
 */
import { patchDoc, queryDocs, readDoc } from '../lib/cosmos-client.js';
import { generateJsonResponse, generateResearchedJsonResponse } from '../lib/ai/router.js';
import { registerJobType } from '../lib/jobs.js';
import { defaultForgeConfig } from '../lib/content/forge-config-default.js';
import { WRITE_DRAFT_JOB_TYPE } from '../lib/content/draft-writer/model.js';
import { runWriteDraftJob } from '../lib/content/draft-writer/job.js';

registerJobType(WRITE_DRAFT_JOB_TYPE, {
  role: 'editor',
  description: 'Write one draft from a web link, suggest a better version of it, or list pages it could name as references.',
  maxPayloadBytes: 512,
  timeoutMs: 15 * 60 * 1000,
  worker: (payload, { context, job, signal }) =>
    runWriteDraftJob(payload, {
      store: { readDoc, patchDoc, queryDocs },
      ai: { generateJsonResponse, generateResearchedJsonResponse },
      config: defaultForgeConfig,
      job,
      signal,
      log: context,
    }),
});
