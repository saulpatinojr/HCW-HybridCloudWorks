/**
 * intro-music-jobs.js — making one intro, and describing one, as platform jobs (ADR 0056): the
 * music can take a minute to come back. `editor`, as the voices on the same
 * page are; what it makes is used nowhere until it is saved.
 */
import { createDoc, readDoc, replaceDocIfMatch, upsertDoc } from '../lib/cosmos-client.js';
import { deleteBlob, readBlobForDelivery, uploadBlob } from '../lib/blob-storage.js';
import { getCostEstimate } from '../lib/ai/router.js';
import { registerJobType } from '../lib/jobs.js';
import { DESCRIBE_MUSIC_JOB_TYPE, INTRO_MUSIC_JOB_TYPE } from '../lib/intro-music/model.js';
import { runDescribeMusicJob, runIntroMusicJob } from '../lib/intro-music/job.js';

const deps = ({ context, job, signal }) => ({
  store: { readDoc, createDoc, replaceDocIfMatch, upsertDoc },
  storage: { uploadBlob, deleteBlob, readBlobForDelivery },
  ai: { getCostEstimate },
  job,
  signal,
  log: context,
});

registerJobType(INTRO_MUSIC_JOB_TYPE, {
  role: 'editor',
  description: 'Make a short instrumental intro from a description, to listen to before it is saved.',
  maxPayloadBytes: 4096,
  timeoutMs: 5 * 60 * 1000,
  worker: (payload, call) => runIntroMusicJob(payload, deps(call)),
});

registerJobType(DESCRIBE_MUSIC_JOB_TYPE, {
  role: 'editor',
  description: 'Describe the intro music the owner uploaded, so new music can be made in its style.',
  maxPayloadBytes: 256,
  timeoutMs: 5 * 60 * 1000,
  worker: (payload, call) => runDescribeMusicJob(payload, deps(call)),
});
