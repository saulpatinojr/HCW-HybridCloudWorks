/**
 * article-audio-jobs.js — making an article's audio as a platform job
 * (ADR 0056). A long article is several minutes of requests, so the page
 * queues it through the generic `enqueueJob` route. `publisher`, like every
 * route of the feature: it spends credits on something meant for the public
 * site. The work is lib/article-audio/job.js.
 */
import { createDoc, patchDoc, queryDocs, readDoc, replaceDocIfMatch, upsertDoc } from '../lib/cosmos-client.js';
import { deleteBlob, uploadBlob } from '../lib/blob-storage.js';
import { getCostEstimate, modelForTask } from '../lib/ai/router.js';
import { registerJobType } from '../lib/jobs.js';
import { ARTICLE_AUDIO_JOB_TYPE } from '../lib/article-audio/model.js';
import { runArticleAudioJob } from '../lib/article-audio/job.js';

registerJobType(ARTICLE_AUDIO_JOB_TYPE, {
  role: 'publisher',
  description: 'Read one live article aloud in the chosen voice and keep the audio privately until it is put live.',
  maxPayloadBytes: 512,
  timeoutMs: 15 * 60 * 1000,
  worker: (payload, { context, job, signal }) =>
    runArticleAudioJob(payload, {
      store: { createDoc, readDoc, patchDoc, queryDocs, replaceDocIfMatch, upsertDoc },
      storage: { uploadBlob, deleteBlob },
      ai: { modelForTask, getCostEstimate },
      job,
      signal,
      log: context,
    }),
});
