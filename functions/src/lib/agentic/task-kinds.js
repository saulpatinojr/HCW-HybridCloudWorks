/**
 * agentic/task-kinds.js — for each queueable task, how its job is built and
 * where its answer goes (ADR 0052, sections 7 and 8; job contract, section 5).
 *
 * Two tables, so a new queueable task adds one row to each and one contract
 * test, and the worker does not change:
 *
 *   - QUEUE_TASKS: the task's prompt, built on the site from the stored, live
 *     content record (never from text a caller sends), the frozen `target`
 *     its answer goes to, and the limit its cleaned answer is cut to.
 *   - DRAFT_WRITERS: by `target.kind`, the one function that writes the
 *     draft. It can create exactly one kind of record and never schedules,
 *     publishes, sends or deletes anything.
 */
import { publicUrlOf } from '../cms/publish-slugs.js';
import { CAPTION_MAX_CHARS, buildCaptionRequest, captionPlatforms } from '../social-caption.js';
import { isAlreadyExists } from '../cosmos-precondition.js';
import { ENGINE_LABELS } from './engine.js';
import { draftIdFor } from './jobs.js';

const STRING_ID = /^[A-Za-z0-9._:-]{1,100}$/;

/** Account ids as the auto-post settings and the compose tab hold them: plain strings, at most twenty. */
export function cleanAccountIds(accountIds) {
  return [...new Set((Array.isArray(accountIds) ? accountIds : []).map((id) => String(id).trim()))]
    .filter((id) => STRING_ID.test(id))
    .slice(0, 20);
}

export const QUEUE_TASKS = Object.freeze({
  socialCaption: Object.freeze({
    targetKind: 'social_posts',
    maxChars: CAPTION_MAX_CHARS,
    responseFormat: 'text',
    /**
     * @param {object} content - the stored, live content document
     * @param {{ platforms?: string[], accountIds?: string[] }} choice
     */
    build(content, { platforms = [], accountIds = [] } = {}) {
      const chosenPlatforms = captionPlatforms(platforms);
      return {
        request: buildCaptionRequest({
          title: content.Title || content.title || '',
          summary: content.Summary || content.summary || '',
          platforms: chosenPlatforms,
        }),
        target: {
          kind: 'social_posts',
          contentId: content.id,
          url: publicUrlOf(content) || null,
          platforms: chosenPlatforms,
          accountIds: cleanAccountIds(accountIds),
        },
      };
    },
  }),
});

/**
 * The caption draft (contract section 5): one `social_posts` document whose
 * id is worked out from the job and its run, with the frozen target's fields
 * and the Agentic AI label. `syncOrigin: 'system'` keeps the Social Hub's
 * change feed from pushing it to the scheduling service. A second call for
 * the same run finds the draft it already wrote and changes nothing.
 *
 * @returns {Promise<{ kind: string, id: string }>}
 */
async function writeSocialPostDraft({ store, job, text, model, workerId, nowMs }) {
  const id = draftIdFor(job);
  const stamp = new Date(nowMs).toISOString();
  const draft = {
    id,
    contentId: job.target.contentId,
    caption: text,
    url: job.target.url || null,
    platforms: Array.isArray(job.target.platforms) ? job.target.platforms : [],
    accountIds: Array.isArray(job.target.accountIds) ? job.target.accountIds : [],
    scheduledAt: null,
    publerJobId: null,
    status: 'draft',
    source: 'agentic',
    syncStatus: 'draft',
    syncOrigin: 'system',
    createdAt: stamp,
    aiEngine: {
      id: 'agentic',
      label: ENGINE_LABELS.agentic,
      model,
      workerId,
      jobId: job.id,
      completedAt: stamp,
    },
  };
  try {
    await store.createDoc('social_posts', draft);
  } catch (error) {
    if (!isAlreadyExists(error)) throw error;
    // Written by an earlier try of this same result: the id is this job's
    // and this run's, so it is the same draft. Anything else holding the id
    // is not ours, and is not overwritten.
    const existing = await store.readDoc('social_posts', id, id);
    if (existing?.aiEngine?.jobId !== job.id) throw error;
  }
  return { kind: 'social_posts', id };
}

export const DRAFT_WRITERS = Object.freeze({
  social_posts: writeSocialPostDraft,
});

/** The content-document fields a successful caption job writes. */
export function contentStampsOnSuccess(task, draft, nowMs) {
  if (task !== 'socialCaption') return null;
  return { socialPostId: draft.id, socialCaptionGeneratedAt: new Date(nowMs).toISOString(), socialCaptionError: null };
}

/** The content-document field a caption job that ended without a caption writes. */
export function contentStampsOnFailure(task, code) {
  if (task !== 'socialCaption') return null;
  const reason = typeof code === 'string' && /^[a-z0-9-]{1,40}$/.test(code) ? code : 'no code';
  return { socialCaptionError: `The Agentic AI caption job ended without a caption (${reason}).` };
}
