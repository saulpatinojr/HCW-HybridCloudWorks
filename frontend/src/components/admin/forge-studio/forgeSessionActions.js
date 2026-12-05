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
 * Opening a document from the URL (#2064). The URL's `?contentId=` can
 * change under the session: the Queue's Open button, Back, Forward, a
 * bookmark. `followAddress` runs each time, and it is the one place that
 * decides whether the session may take that document:
 *   - work that is not saved is never replaced (`hasUnsavedWork`), nor is a
 *     session in the middle of an operation; the page says why instead;
 *   - each address is asked for once, so a document that cannot be read
 *     shows its error and is not asked for again until the address changes;
 *   - a read that comes back after the URL moved on, after a newer read
 *     started, or after the owner began typing, changes nothing.
 */
import {
  FORGE_JOB_MAX_WAIT_MS,
  assistOn,
  createDraftDocument,
  isConflict,
  jobFailure,
  readDocument,
  saveBriefOn,
  saveText,
  sendDraftToReview,
  writeFirstDraft,
} from './forgeJobs';
import { hasUnsavedWork } from './forgeSessionReducer';

/** Which session this is: it changes when the owner starts again or resets. */
const sessionOf = (ctx) => ctx.reads?.session ?? 0;

/**
 * The owner started again: an operation still out, and any read it or the
 * URL started, belongs to the session before and must not change this one.
 */
function newSession(ctx) {
  if (!ctx.reads) return;
  ctx.reads.session = sessionOf(ctx) + 1;
  ctx.reads.latest += 1;
}

/**
 * Run `task` as the `busy` operation: the messages clear as it begins, an
 * error lands on the page (with whatever `describeFailure` adds), and busy
 * clears after. Resolves to the task's value, or null when it threw. The
 * task is handed `live()`, true while the session it began in is still the
 * one on screen; once the owner starts again, nothing more is dispatched.
 */
async function attempt(ctx, begin, fallback, task, describeFailure = () => ({})) {
  const session = sessionOf(ctx);
  const live = () => sessionOf(ctx) === session;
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

/** The id the URL names now; '' when the caller does not follow the URL. */
const addressOf = (ctx) => String(ctx.address?.() || '');

/** Take the next read number; only the newest read may change the session. */
function nextRead(ctx) {
  if (!ctx.reads) return 0;
  ctx.reads.latest += 1;
  return ctx.reads.latest;
}

const isLatestRead = (ctx, read) => !ctx.reads || ctx.reads.latest === read;

function setOpening(ctx, opening) {
  const now = ctx.get().opening;
  const same =
    now?.id === opening?.id && now?.status === opening?.status && now?.reason === opening?.reason;
  if (!same) ctx.dispatch({ type: 'opening', opening });
}

/**
 * A newer read supersedes one the URL started: if that one was still out,
 * it is no longer waited for, so the URL's document can be asked for again.
 */
function supersedeAddressRead(ctx) {
  if (ctx.get().opening?.status === 'loading') setOpening(ctx, null);
}

/**
 * Show a document the session read itself (after a save, a forge job or a
 * Reload) and mirror its id to the URL. The URL is written only while it
 * names nothing or the session's own document: when the owner has opened
 * another document meanwhile, the URL is theirs and stays as it is.
 */
function showDoc(ctx, doc) {
  const before = ctx.get().contentId;
  ctx.dispatch({ type: 'showDoc', doc });
  const id = doc?.id || '';
  const address = addressOf(ctx);
  if (id && id !== address && (!address || address === before)) ctx.onContentId(id);
}

/** GET the document as it now stands; the one on the session when no id is given. */
export async function loadDoc(ctx, contentId, live = () => true) {
  const id = String(contentId || ctx.get().contentId || '').trim();
  if (!id || !live()) return null;
  const read = nextRead(ctx);
  supersedeAddressRead(ctx);
  ctx.dispatch({ type: 'loadStart' });
  try {
    const doc = await readDocument(id);
    if (!isLatestRead(ctx, read)) return null;
    showDoc(ctx, doc);
    return doc;
  } catch (err) {
    if (!isLatestRead(ctx, read)) return null;
    ctx.dispatch({ type: 'failed', error: err?.message || 'The document could not be read.' });
    return null;
  } finally {
    if (isLatestRead(ctx, read)) ctx.dispatch({ type: 'loadEnd' });
  }
}

/** Why the session cannot take another document now, or '' when it can. */
export function holdReason(state) {
  if (state.busy) return 'busy';
  if (hasUnsavedWork(state)) return 'unsaved';
  return '';
}

/**
 * Read the document the URL names and show it, unless by the time the read
 * comes back the URL names another, a newer read started, or the session has
 * work it would lose or an operation under way. The URL is never written
 * here: it already names this document, and writing it again would add a
 * step to the browser's history.
 */
async function openFromAddress(ctx, id) {
  const read = nextRead(ctx);
  ctx.dispatch({ type: 'opening', opening: { id, status: 'loading' } });
  ctx.dispatch({ type: 'loadStart' });
  let doc = null;
  let failure = null;
  try {
    doc = await readDocument(id);
  } catch (err) {
    failure = { err };
  }
  if (!isLatestRead(ctx, read)) return null;
  ctx.dispatch({ type: 'loadEnd' });
  return failure ? readFailed(ctx, id, failure.err) : landDocument(ctx, id, doc);
}

/** A read of `id` failed: say so, unless the URL has moved on since. */
function readFailed(ctx, id, err) {
  if (addressOf(ctx) !== id) return null;
  ctx.dispatch({ type: 'failed', error: err?.message || 'The document could not be read.' });
  setOpening(ctx, { id, status: 'failed' });
  return null;
}

/** A read of `id` came back: show it, unless the URL moved on or the session must hold it. */
function landDocument(ctx, id, doc) {
  if (addressOf(ctx) !== id) {
    if (ctx.get().opening?.id === id) setOpening(ctx, null);
    return null;
  }
  const reason = holdReason(ctx.get());
  if (reason) {
    setOpening(ctx, { id, status: 'held', reason });
    return null;
  }
  ctx.dispatch({ type: 'showDoc', doc });
  return doc;
}

/**
 * The URL names `addressId` now: open that document if the session may take
 * it (see the header). Called on arrival and whenever the URL, the unsaved
 * state, the busy state or the wait changes; called again with nothing
 * changed, it does nothing, so it never asks for the same document twice.
 */
export function followAddress(ctx, addressId) {
  const id = String(addressId || '').trim();
  const state = ctx.get();
  // No document named, or the named one is already on screen: nothing to open.
  if (!id || (id === state.contentId && state.doc)) {
    if (state.opening) setOpening(ctx, null);
    return null;
  }
  const asked = state.opening;
  if (asked?.id === id && (asked.status === 'loading' || asked.status === 'failed')) return null;
  const reason = holdReason(state);
  if (reason) {
    // A read for an earlier address may still be out; it must not land now.
    if (asked?.status === 'loading') {
      nextRead(ctx);
      ctx.dispatch({ type: 'loadEnd' });
    }
    setOpening(ctx, { id, status: 'held', reason });
    return null;
  }
  return openFromAddress(ctx, id);
}

/**
 * The owner chose to throw away what is on screen and open the document the
 * URL names. Nothing is saved or deleted on the server: the session starts
 * empty and the named document is read.
 */
export function discardAndOpen(ctx) {
  if (!addressOf(ctx) || ctx.get().busy) return;
  newSession(ctx);
  // The session is now empty, nothing waits and nothing is unsaved, so the
  // hook's effect calls followAddress on the next render and the read starts.
  ctx.dispatch({ type: 'reset' });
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
    await loadDoc(ctx, id, live);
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
      if (id) await loadDoc(ctx, id, live);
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

/** Drafts stage → In Review. Only a `drafting` document can take this edge. */
export function sendToReview(ctx) {
  const { doc, contentId } = ctx.get();
  if (!doc) return Promise.resolve(null);
  return attempt(ctx, { busy: 'send' }, 'Send to review failed.', async (live) => {
    const res = await sendDraftToReview(contentId, doc._etag);
    await loadDoc(ctx, contentId, live);
    if (!live()) return res;
    ctx.dispatch({
      type: 'notice',
      notice: 'Sent to In Review. It is on the Review Queue; nothing was published.',
    });
    return res;
  });
}
