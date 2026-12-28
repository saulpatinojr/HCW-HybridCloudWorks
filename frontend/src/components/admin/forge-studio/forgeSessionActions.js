/**
 * The operations a Forge Studio session offers (ADR 0033 §7 slice 2), each
 * sequencing the server calls in forgeJobs.js and dispatching the
 * transitions in forgeSessionReducer.js. Every one takes the same `ctx`:
 *
 *   ctx.get()          the session as it stands
 *   ctx.dispatch(a)    one transition
 *   ctx.onContentId(id) mirror the document id to the URL
 *   ctx.address()      the document id the URL names now ('' for none)
 *   ctx.reads          { latest, session }: each read takes the next number,
 *                      and only the newest read may change the session;
 *                      `session` goes up when the owner starts again, and an
 *                      operation begun before that changes nothing after it
 *
 * Every write that fails is said on the page; nothing here retries a save.
 *
 * Following the URL to a document, and the reads behind it, live in
 * forgeAddress.js (#2064); this file re-exports them for the page.
 */
import {
  FORGE_JOB_MAX_WAIT_MS,
  assistOn,
  createDraftDocument,
  isConflict,
  jobFailure,
  saveBriefOn,
  saveText,
  sendDraftToReview,
  writeFirstDraft,
} from './forgeJobs';
import { loadDoc, newSession, sessionOf } from './forgeAddress';

export { discardAndOpen, followAddress, holdReason, loadDoc } from './forgeAddress';

const READING = 'A document is being read. Try again once it is on screen.';

/**
 * Run `task` as the `busy` operation: the messages clear as it begins, an
 * error lands on the page (with whatever `describeFailure` adds), and busy
 * clears after. Resolves to the task's value, or null when it threw. The
 * task is handed `live()`, true while the session it began in is still the
 * one on screen; once the owner starts again, nothing more is dispatched.
 */
async function attempt(ctx, begin, fallback, task, describeFailure = () => ({})) {
  // While a document is being read, the one on screen may be about to be
  // replaced (the URL named another) or refreshed, so nothing acts on it.
  if (ctx.get().loading) {
    ctx.dispatch({ type: 'failed', error: READING });
    return null;
  }
  const session = sessionOf(ctx);
  const live = () => sessionOf(ctx) === session;
  // The text on screen as the operation began: a read the operation makes
  // later keeps anything typed since, not only what was typed during the read.
  live.textAtBegin = ctx.get().text;
  ctx.dispatch({ type: 'begin', ...begin });
  try {
    return await task(live);
  } catch (err) {
    if (live()) {
      ctx.dispatch({ type: 'failed', error: err?.message || fallback, ...describeFailure(err) });
    }
    return null;
  } finally {
    if (live()) ctx.dispatch({ type: 'end' });
  }
}

/** Start a mode: a fresh brief seeded for it, title kept if given. */
export function start(ctx, mode, extras = {}) {
  const { title = '', ...briefExtras } = extras;
  newSession(ctx);
  ctx.dispatch({ type: 'start', mode, title, briefExtras });
  ctx.onContentId('');
}

export function reset(ctx) {
  newSession(ctx);
  ctx.dispatch({ type: 'reset' });
  ctx.onContentId('');
}

/** Save the brief as a draft and stop there (no AI). */
export function saveAsDraft(ctx, options) {
  return attempt(ctx, { busy: 'create' }, 'The draft could not be saved.', async (live) => {
    const { contentId, brief, title } = ctx.get();
    const id = contentId || (await createDraftDocument({ title, brief, ...options }));
    if (contentId) await saveBriefOn(id, brief);
    await loadDoc(ctx, id, live, live.textAtBegin);
    if (!live()) return id;
    // The brief as it was sent is saved; a change typed since still counts.
    ctx.dispatch({ type: 'briefSaved', title, brief });
    ctx.dispatch({ type: 'notice', notice: 'Saved as a draft. It is on the Drafts page.' });
    return id;
  });
}

/** Write the first draft; the job, or null when it failed (the error is on the page). */
export function generate(ctx, options = {}) {
  return attempt(
    ctx,
    { busy: 'generate', job: { status: 'queued' } },
    'The forge job failed.',
    async (live) => {
      const jobOptions = {
        onUpdate: (job) => live() && ctx.dispatch({ type: 'job', job }),
        maxWaitMs: FORGE_JOB_MAX_WAIT_MS,
      };
      const sent = ctx.get();
      const { id, job } = await writeFirstDraft(sent, options, jobOptions);
      if (!live()) return job;
      ctx.dispatch({ type: 'job', job });
      if (id) await loadDoc(ctx, id, live, live.textAtBegin);
      if (!live()) return job;
      // A new document was made from the brief, so that brief is saved on it.
      if (id && !sent.contentId) {
        ctx.dispatch({ type: 'briefSaved', title: sent.title, brief: sent.brief });
      }
      const failure = jobFailure(job);
      if (failure) throw failure;
      ctx.dispatch({ type: 'notice', notice: 'The draft is written and graded. Review it below.' });
      return job;
    },
    (err) => (err?.job ? { job: err.job } : {})
  );
}

/** One AI action over the given text, recorded on the document. */
export function assist(ctx, action, { text, instruction = '', tone = '' }) {
  const { contentId } = ctx.get();
  if (!contentId) {
    ctx.dispatch({
      type: 'failed',
      error: 'Create the draft first; every AI action is recorded on it.',
    });
    return Promise.resolve(null);
  }
  return attempt(ctx, { busy: 'assist', keepNotice: true }, 'The action failed.', async (live) => {
    const res = await assistOn(contentId, action, { text, instruction, tone });
    if (!live()) return null;
    const result = {
      action,
      label: res.label,
      result: res.result,
      provider: res.provider,
      model: res.model,
    };
    ctx.dispatch({ type: 'assisted', result, activity: res.activity });
    return result;
  });
}

/** Save the edited title, summary and body under the ETag; true when it took. */
export async function save(ctx) {
  const { doc, contentId, text } = ctx.get();
  if (!doc) return false;
  const res = await attempt(
    ctx,
    { busy: 'save' },
    'The draft was not saved.',
    async (live) => {
      const answer = await saveText(contentId, doc, text);
      // The text as it was sent is saved; anything typed since stays unsaved.
      if (live()) {
        ctx.dispatch({ type: 'saved', text, etag: answer.etag, activity: answer.activity });
      }
      return answer;
    },
    (err) => (isConflict(err) ? { conflict: true } : {})
  );
  return Boolean(res);
}

/** Drafts stage → In review. Only a `drafting` document can take this edge. */
export function sendToReview(ctx) {
  const { doc, contentId } = ctx.get();
  if (!doc) return Promise.resolve(null);
  return attempt(ctx, { busy: 'send' }, 'Send to review failed.', async (live) => {
    const res = await sendDraftToReview(contentId, doc._etag);
    await loadDoc(ctx, contentId, live, live.textAtBegin);
    if (!live()) return res;
    ctx.dispatch({
      type: 'notice',
      notice: 'Sent for review. It is in the Review queue, and nothing was published.',
    });
    return res;
  });
}
