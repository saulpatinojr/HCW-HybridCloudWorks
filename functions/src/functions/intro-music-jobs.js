/**
 * intro-music-jobs.js — making one intro as a platform job (ADR 0056): the
 * music can take a minute to come back. `editor`, as the voices on the same
 * page are; what it makes is used nowhere until it is saved.
 */
import { createDoc, readDoc, replaceDocIfMatch, upsertDoc } from '../lib/cosmos-client.js';
import { deleteBlob, uploadBlob } from '../lib/blob-storage.js';
import { getCostEstimate } from '../lib/ai/router.js';
import { registerJobType } from '../lib/jobs.js';
import { INTRO_MUSIC_JOB_TYPE } from '../lib/intro-music/model.js';
import { runIntroMusicJob } from '../lib/intro-music/job.js';

registerJobType(INTRO_MUSIC_JOB_TYPE, {
  role: 'editor',
  description: 'Make a short instrumental intro from a description, to listen to before it is saved.',
  maxPayloadBytes: 4096,
  timeoutMs: 5 * 60 * 1000,
  worker: (payload, { context, job, signal }) =>
    runIntroMusicJob(payload, {
      store: { readDoc, createDoc, replaceDocIfMatch, upsertDoc },
      storage: { uploadBlob, deleteBlob },
      ai: { getCostEstimate },
      job,
      signal,
      log: context,
    }),
});
