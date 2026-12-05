/**
 * Which document a Forge Studio session shows, and following the URL to it
 * (#2064). The operations in forgeSessionActions.js use the reads and the
 * session number kept here; the page reaches all of it through that file.
 *
 * Opening a document from the URL. The URL's `?contentId=` can change under
 * the session: the Queue's Open button, Back, Forward, a bookmark.
 * `followAddress` runs each time, and it is the one place that decides
 * whether the session may take that document:
 *   - work that is not saved is never replaced (`hasUnsavedWork`), nor is a
 *     session in the middle of an operation; the page says why instead;
 *   - each address is asked for once, so a document that cannot be read
 *     shows its error and is not asked for again until the address changes;
 *   - a read that comes back after the URL moved on, after a newer read
 *     started, or after the owner began typing, changes nothing.
 */
import { readDocument } from './forgeJobs';
import { hasUnsavedWork } from './forgeSessionReducer';

/** Which session this is: it changes when the owner starts again or resets. */
export const sessionOf = (ctx) => ctx.reads?.session ?? 0;

/**
 * The owner started again: an operation still out, and any read it or the
 * URL started, belongs to the session before and must not change this one.
 */
export function newSession(ctx) {
  if (!ctx.reads) return;
  ctx.reads.session = sessionOf(ctx) + 1;
  ctx.reads.latest += 1;
}

/** The id the URL names now; '' when the caller does not follow the URL. */
export const addressOf = (ctx) => String(ctx.address?.() || '');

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

const KEPT_EDITS =
  'The document was read again while you were typing, so your changes were kept. Save them, then Reload.';

/**
 * Show what a read returned, unless a newer read started meanwhile or the
 * owner typed while it was out: then what they typed is kept, and a later
 * Save is checked against the server's copy (a conflict says so).
 */
function showRead(ctx, read, doc, textBefore) {
  if (!isLatestRead(ctx, read)) return null;
  if (ctx.get().doc && ctx.get().text !== textBefore) {
    ctx.dispatch({ type: 'notice', notice: KEPT_EDITS });
    return null;
  }
  showDoc(ctx, doc);
  return doc;
}

/** GET the document as it now stands; the one on the session when no id is given. */
export async function loadDoc(ctx, contentId, live = () => true) {
  const id = String(contentId || ctx.get().contentId || '').trim();
  if (!id || !live()) return null;
  const read = nextRead(ctx);
  supersedeAddressRead(ctx);
  ctx.dispatch({ type: 'loadStart' });
  const textBefore = ctx.get().text;
  try {
    return showRead(ctx, read, await readDocument(id), textBefore);
  } catch (err) {
    if (isLatestRead(ctx, read)) {
      ctx.dispatch({ type: 'failed', error: err?.message || 'The document could not be read.' });
    }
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
  // The URL names a document that cannot be read, so the one on screen must
  // not stay as if it were that one: a Save or Generate would write to it.
  // It is cleared, unless that would throw away work or an operation.
  if (ctx.get().doc && !holdReason(ctx.get())) {
    newSession(ctx);
    ctx.dispatch({ type: 'reset' });
  }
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
