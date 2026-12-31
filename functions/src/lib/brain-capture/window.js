/**
 * brain-capture/window.js — the captures window's five routes (#2476,
 * Part A, slice one, step 4), for the Second Brain's owner:
 *
 *   GET  cms/brain/captures                      the lists, the counts, the pause state and what the news is about
 *   PUT  cms/brain/captures/router               pause the router or let it run, or let it read saved pages or not
 *   POST cms/brain/captures/{receiptId}/rescue   hold a dropped capture as proposed
 *   POST cms/brain/captures/{receiptId}/note     make a held capture a note, with the tags the owner picked
 *   POST cms/brain/captures/{receiptId}/route    one more routing job for a capture nothing decided
 *
 * Every route asks for the owner, signed in on the site, through the same
 * guard as the other Second Brain routes (brain/handlers.js `route`). No
 * agent key has them in its table (agent-content/admin-access.js), so the key
 * that sends captures cannot pause the router, rescue its own or make it a
 * note. Its receipt says where a capture stands and why, and nothing more.
 *
 * Only the owner's press on a held capture writes a note here (make-note.js).
 * Nothing here calls a model, makes a tag or publishes.
 * What each press did is an audit row that names the capture by its receipt
 * id and never holds its text, its source or a tag.
 */
import { recordMutationAudit } from '../audit.js';
import { route } from '../brain/handlers.js';
import { fail, readJson } from '../brain/model.js';
import { createSourceService } from '../brain/sources.js';
import { isAlreadyExists } from '../cosmos-precondition.js';
import { candidateDocId, isReceiptId } from './candidate.js';
import { createCandidateStore } from './candidate-store.js';
import { MAX_NOTE_TAGS } from './classify.js';
import { makeNote, pickedTags } from './make-note.js';
import { createRoutingQueuer } from './route-job.js';
import { createCaptureRouter } from './router.js';
import { readSwitch, setSwitch } from './router-switch.js';
import { readSignals } from './signals-read.js';
import { TOPIC_TAGS } from './tag-registry.js';
import { presentCapture, readCaptures } from './window-read.js';

/** Presses of Route again within this time make one job. A routing job has two minutes to run. */
export const ROUTE_AGAIN_HOLD_MS = 2 * 60 * 1000;

const audit = ({ store, now, log }, auth, row) => recordMutationAudit(store, { ...row, actor: auth.user, now, context: log });

/** The capture the address names, or a 404. */
async function captureOf({ candidates }, request) {
  const receiptId = request.params?.receiptId;
  const doc = isReceiptId(receiptId) ? await candidates.read(candidateDocId(receiptId)) : null;
  if (!doc) fail(404, 'NOT_FOUND', 'No capture has that receipt id.');
  return doc;
}

async function overview(ctx) {
  const [router, captures, signals] = await Promise.all([readSwitch(ctx), readCaptures(ctx), readSignals(ctx)]);
  // The page draws "Make this a note" only when these came, so an older server shows no button that fails.
  return { router, ...captures, signals, noteTags: TOPIC_TAGS, mostNoteTags: MAX_NOTE_TAGS };
}

/** The switches a request may set, and the audit action for each side. */
const SWITCHES = Object.freeze({
  paused: { on: 'brain_capture_router_paused', off: 'brain_capture_router_resumed' },
  readPages: { on: 'brain_capture_pages_on', off: 'brain_capture_pages_off' },
});

async function setRouter(ctx, request, auth) {
  const body = await readJson(request);
  const [name, ...others] = Object.keys(SWITCHES).filter((key) => Object.hasOwn(body, key));
  if (!name || others.length || typeof body[name] !== 'boolean')
    fail(400, 'INVALID', 'Set one switch, paused or readPages, to true or false.');
  const value = body[name];
  const saved = await setSwitch(ctx, name, value);
  if (!saved) fail(409, 'BUSY', 'The switch was being changed at the same time. Try again.');
  if (saved.changed)
    await audit(ctx, auth, {
      action: SWITCHES[name][value ? 'on' : 'off'],
      resource: 'capture-router',
      before: { [name]: !value },
      after: { [name]: value },
    });
  return { router: saved.state };
}

/** A second press on the same capture finds it rescued already, and answers the same. */
async function rescue(ctx, request, auth) {
  const { id, receiptId } = await captureOf(ctx, request);
  const rescued = await ctx.router.rescue(id);
  const doc = await ctx.candidates.read(id);
  if (doc?.decision?.reason !== 'rescued')
    fail(409, 'NOT_DROPPED', 'Only a dropped capture can be rescued. Refresh the list to see where this one stands.');
  if (rescued)
    await audit(ctx, auth, {
      action: 'brain_capture_rescued',
      resource: `capture:${receiptId}`,
      before: { status: 'dropped' },
      after: { status: doc.status },
    });
  return { capture: presentCapture(doc) };
}

/** A second press finds the capture is a note already, and answers the same without a write. */
async function makeNoteOf(ctx, request, auth) {
  const { id, receiptId } = await captureOf(ctx, request);
  const { tags } = (await readJson(request)) || {};
  const { doc, made, joined } = await makeNote(ctx, id, pickedTags(tags));
  if (made)
    await audit(ctx, auth, {
      action: 'brain_capture_made_note',
      resource: `capture:${receiptId}`,
      before: { status: 'proposed' },
      after: { status: doc.status },
    });
  return { capture: presentCapture(doc), joined };
}

/**
 * One routing job, through the queuer the intake route uses. Its id is made
 * from the capture and the time, and it is created, never written over, so a
 * second press finds the first press's job. False when it did.
 */
async function queueOnce({ store, now, send }, doc) {
  const slot = Math.floor(now().getTime() / ROUTE_AGAIN_HOLD_MS);
  const queue = createRoutingQueuer(
    { upsertDoc: (container, job) => store.createDoc(container, job) },
    { now, uuid: () => `route-again-${doc.receiptId}-${slot}`, send },
  );
  try {
    await queue(doc);
    return true;
  } catch (error) {
    if (isAlreadyExists(error)) return false;
    throw error;
  }
}

async function routeAgain(ctx, request, auth) {
  const doc = await captureOf(ctx, request);
  if (doc.status !== 'received')
    fail(409, 'DECIDED', 'This capture has been decided already. Refresh the list to see where it stands.');
  if (await ctx.router.isPaused()) fail(409, 'PAUSED', 'The router is paused. Resume it, then route this capture again.');
  const queued = await queueOnce(ctx, doc);
  if (queued) await audit(ctx, auth, { action: 'brain_capture_routed_again', resource: `capture:${doc.receiptId}` });
  return { queued };
}

const ACTIONS = { overview, setRouter, rescue, makeNote: makeNoteOf, routeAgain };

/**
 * @param {object} options
 * @param {object} options.guard the site's role guard
 * @param {object} options.repo the Second Brain repository; its store and owner are used
 * @param {(message: { jobId: string, type: string }) => void} [options.send] sends a routing job's queue message
 */
export function createCaptureWindowHandlers({ guard, repo, send = null, env = process.env, log = console, now = () => new Date() }) {
  const { store, ownerId } = repo;
  const sources = createSourceService(repo);
  const ctx = {
    store,
    ownerId,
    now,
    send,
    log,
    candidates: createCandidateStore(store, ownerId),
    notes: { repo, sources },
    router: createCaptureRouter({ store, repo, sources, ownerId, now }),
  };
  const routeOf = (action) => route({ guard, env, log }, (request, auth) => action(ctx, request, auth));
  return Object.fromEntries(Object.entries(ACTIONS).map(([name, action]) => [name, routeOf(action)]));
}
