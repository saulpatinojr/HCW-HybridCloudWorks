/**
 * speaking-intake/intake-handler.js — POST speaking-intake/email (#2163).
 *
 * The inbound mail service (whatever receives the owner's speaking mail and
 * turns it into JSON) posts one parsed email here:
 *
 *   { from, subject, text, messageId?, icsUrl?, senderVerified? }
 *
 * WHO MAY CALL IT. No signed-in user: the caller is a service, so it proves
 * itself with a shared secret in the `x-hcw-intake-secret` header, compared
 * in constant time over SHA-256 digests of both values, so neither the
 * length nor any character of the stored value can be learned from timing,
 * and no header value can make the comparison throw. The value lives in Key Vault as
 * SPEAKING-INTAKE-SECRET (setting SPEAKING_INTAKE_SECRET) and never in code.
 * With no value set the route answers 503 and does nothing.
 *
 * WHO MAY CREATE RECORDS. Only a sender on the owner's list
 * (`admin_config/speaking_email_whitelist`, senders.js), edited on
 * Speaking → Settings. A sender not on the list, or one the mail service
 * says failed its checks (`senderVerified: false`), creates nothing: one
 * audit row saying an email was turned away (no address, no subject), and a
 * 200 that says so, so the mail service does not retry it.
 *
 * WHAT IT WRITES for an allowed sender: see intake.js. A new talk is
 * `status: 'idea'` with `display: false` (never on the public page until the
 * owner ticks it), and its `meta` says it came by email, the sender's domain,
 * and whether it needs review and why. The sender's full address is not
 * stored; the owner has the email itself.
 *
 * ONE OUTBOUND EMAIL, AND ONLY WHEN TURNED ON. When the owner has switched
 * receipts on (Speaking → Settings), a listed sender whose email created or
 * accepted a talk gets a short receipt through the existing Resend client
 * (receipt.js). The answer's `receipt` says off, sent, failed or
 * not_configured; a failed receipt never fails the intake.
 *
 * Logs and audit rows carry no address, subject or body; an audit row names
 * the talk it wrote by its id, as the speaker-event saves do.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

import { recordMutationAudit } from '../audit.js';
import { readKey } from '../ai/router.js';
import { isAlreadyExists, isLostWriteRace } from '../cosmos-precondition.js';
import { readJsonBodyWithin } from '../http/bounded-body.js';
import { INTAKE_ACTOR_ID, REVIEW_REASONS, decideIntake, intakeDocId, isOpenStatus, matchingEvents } from './intake.js';
import { LIMITS, newTalk, parseIntakeBody } from './intake-email.js';
import { defaultCreateResend, sendReceipt } from './receipt.js';
import { isAllowedSender, readIntakeConfig } from './senders.js';
import { failed, privateJson } from './sender-handlers.js';

export { LIMITS, parseIntakeBody } from './intake-email.js';

export const INTAKE_SECRET_SETTING = 'SPEAKING_INTAKE_SECRET';
export const INTAKE_SECRET_HEADER = 'x-hcw-intake-secret';

export const INTAKE_AUDIT_ACTIONS = Object.freeze({
  rejected: 'speaking_intake_rejected',
  created: 'speaking_intake_created',
  accepted: 'speaking_intake_accepted',
});

/** Who the audit rows name: the service, never a person. */
const INTAKE_ACTOR = Object.freeze({ id: INTAKE_ACTOR_ID, name: 'Speaking email intake' });

/**
 * How many stored talks are read to match a subject against, newest first.
 * Far above any one speaker's list; only four short fields are read per talk.
 * Past it the read is incomplete, and decideIntake flags a new talk that
 * matched nothing for review rather than passing it as new.
 */
export const EVENTS_WINDOW = 5_000;
const ACCEPT_ATTEMPTS = 3;

/**
 * What a new talk records when the talk an acceptance named changed before it
 * could be marked: deleted, moved by an editor to a status an acceptance may
 * not overwrite (declined, delivered), or renamed so the subject no longer
 * names it. The owner decides.
 */
const reviewFor = (reason, event) => ({ action: 'create', needsReview: true, reason, candidateIds: event ? [event.id] : [] });
const FALLBACK_DECISIONS = Object.freeze({
  gone: () => reviewFor('The talk it named was deleted.'),
  notOpen: (event) => reviewFor(REVIEW_REASONS.statusNotOpen, event),
  renamed: (event) => reviewFor('The talk it named was renamed while the email was being taken in.', event),
});

const digest = (value) => createHash('sha256').update(String(value), 'utf8').digest();

/** Whether the presented secret is the stored one, in constant time. */
export function intakeSecretMatches(presented, expected) {
  if (typeof presented !== 'string' || !presented || !expected) return false;
  return timingSafeEqual(digest(presented), digest(expected));
}

/** The answer that refuses the caller, or null when its secret matches. */
function refuseCaller(request, env) {
  const expected = readKey(env, INTAKE_SECRET_SETTING);
  if (!expected) {
    return privateJson(503, { ok: false, error: 'Email intake is not set up: no intake secret is stored.' });
  }
  if (!intakeSecretMatches(request.headers?.get?.(INTAKE_SECRET_HEADER) ?? '', expected)) {
    return privateJson(401, { ok: false, error: 'The intake secret is missing or wrong.' });
  }
  return null;
}

/**
 * The stored talks an email's subject is matched against, newest first, and
 * whether that is all of them (one more than the window is asked for, so a
 * full window is told apart from an exact one).
 */
async function readStoredTalks(store) {
  const rows = await store.queryDocs(
    'speakerevents',
    `SELECT TOP ${EVENTS_WINDOW + 1} c.id, c.eventName, c.name, c.status, c.meta, c.updatedBy FROM c ORDER BY c._ts DESC`,
    []
  );
  const events = Array.isArray(rows) ? rows : [];
  return { events: events.slice(0, EVENTS_WINDOW), complete: events.length <= EVENTS_WINDOW };
}

/**
 * Why a talk, as read just now, may not be marked accepted, or null when it
 * may. Read again on every try: an editor may have declined, delivered or
 * renamed it since the list was read, and that newer edit is never overwritten.
 */
function notAcceptable(stored, subject) {
  if (!stored) return 'gone';
  if (stored.status === 'accepted') return 'unchanged';
  if (!isOpenStatus(stored.status)) return 'notOpen';
  return matchingEvents([stored], subject).length === 1 ? null : 'renamed';
}

/** Marks a stored talk accepted under a conditional write, retried on a lost race. */
async function markAccepted(store, event, subject, at) {
  for (let attempt = 0; attempt < ACCEPT_ATTEMPTS; attempt += 1) {
    const stored = await store.readDoc('speakerevents', event.id, event.id);
    const refusal = notAcceptable(stored, subject);
    if (refusal) return refusal;
    try {
      await store.patchDoc(
        'speakerevents',
        event.id,
        { status: 'accepted', updatedAt: at, updatedBy: INTAKE_ACTOR.id },
        { ifMatch: stored._etag }
      );
      return 'accepted';
    } catch (error) {
      if (!isLostWriteRace(error)) throw error;
    }
  }
  return 'conflict';
}

/** A turned-away email: one audit row, no record. */
async function turnAway({ audit }, email, context) {
  const reason = email.senderVerified ? 'sender_not_listed' : 'sender_not_verified';
  context?.log?.('Speaking intake: an email was turned away; nothing was recorded');
  await audit(INTAKE_AUDIT_ACTIONS.rejected, { reason }, context);
  return privateJson(200, {
    ok: true,
    outcome: 'rejected',
    message: 'The sender is not on the Speaking email intake list, so nothing was recorded.',
  });
}

/**
 * `{ reply }` for an acceptance of a stored talk, or `{ create }` with the
 * decision for a new talk when that talk was deleted or is no longer open.
 */
async function takeAcceptance({ store, audit, receipt }, email, event, at, context) {
  const outcome = await markAccepted(store, event, email.subject, at);
  if (FALLBACK_DECISIONS[outcome]) return { create: FALLBACK_DECISIONS[outcome](event) };
  if (outcome === 'conflict') {
    return { reply: privateJson(409, { ok: false, error: 'The talk changed while the email was being taken in. Send it again.' }) };
  }
  if (outcome !== 'accepted') return { reply: privateJson(200, { ok: true, outcome, docId: event.id }) };
  await audit(INTAKE_AUDIT_ACTIONS.accepted, { status: 'accepted' }, context, `speakerevents:${event.id}`);
  return { reply: privateJson(200, { ok: true, outcome, docId: event.id, receipt: await receipt('accepted') }) };
}

/** `{ reply }` when the email is about a stored talk, or `{ create }` when it becomes a new one. */
async function settleStoredTalk(deps, email, decision, at, context) {
  if (decision.action === 'unchanged') {
    return { reply: privateJson(200, { ok: true, outcome: 'unchanged', docId: decision.event.id }) };
  }
  return decision.action === 'accept' ? takeAcceptance(deps, email, decision.event, at, context) : { create: decision };
}

async function createTalk({ store, audit, receipt }, email, decision, at, context) {
  const docId = intakeDocId(email);
  const talk = newTalk(email, decision, at);
  try {
    await store.createDoc('speakerevents', {
      id: docId,
      ...talk,
      createdAt: at,
      createdBy: INTAKE_ACTOR.id,
      updatedAt: at,
      updatedBy: INTAKE_ACTOR.id,
    });
  } catch (error) {
    if (!isAlreadyExists(error)) throw error;
    return privateJson(200, { ok: true, outcome: 'duplicate', docId });
  }
  await audit(
    INTAKE_AUDIT_ACTIONS.created,
    { status: 'idea', needsReview: decision.needsReview },
    context,
    `speakerevents:${docId}`
  );
  return privateJson(201, {
    ok: true,
    outcome: 'created',
    docId,
    needsReview: decision.needsReview,
    receipt: await receipt('created'),
  });
}

async function takeIn(deps, request, context) {
  // Counted as it arrives, so a body with no or a false Content-Length is
  // still never buffered past the limit.
  const read = await readJsonBodyWithin(request, LIMITS.bodyBytes);
  if (read.tooLarge) return privateJson(413, { ok: false, error: 'The email is too large to take in.' });
  const email = parseIntakeBody(read.body);
  const { senders, sendReceipts } = await readIntakeConfig(deps.store);
  // Checked before anything else, so a sender who is turned away never
  // reaches the receipt below: the site never emails an address nobody listed.
  if (!email.senderVerified || !isAllowedSender(senders, email.from)) return turnAway(deps, email, context);
  const { store, env, createResend } = deps;
  const receipt = (outcome) =>
    sendReceipt({ store, env, createResend }, { sendReceipts, from: email.from, subject: email.subject, outcome }, context);

  // An email already taken in is answered as a duplicate before anything is
  // matched, so a second delivery never matches the talk the first one made
  // and never sends a second receipt.
  const docId = intakeDocId(email);
  if (await deps.store.readDoc('speakerevents', docId, docId)) {
    return privateJson(200, { ok: true, outcome: 'duplicate', docId });
  }
  const { events, complete } = await readStoredTalks(deps.store);
  const decision = decideIntake(email, events, { complete });
  const at = deps.now().toISOString();
  const withReceipt = { ...deps, receipt };
  const settled = await settleStoredTalk(withReceipt, email, decision, at, context);
  return settled.reply ?? createTalk(withReceipt, email, settled.create, at, context);
}

/**
 * @param {object} deps
 * @param {{ readDoc: Function, createDoc: Function, patchDoc: Function, queryDocs: Function, upsertDoc: Function }} deps.store
 * @param {Record<string, string|undefined>} [deps.env]
 * @param {() => Date} [deps.now]
 * @param {() => string} [deps.uuid]
 * @param {(apiKey: string) => { sendEmail: Function }} [deps.createResend] the existing Resend client, by default
 */
export function createIntakeHandler({
  store,
  env = process.env,
  now = () => new Date(),
  uuid,
  createResend = defaultCreateResend,
}) {
  const audit = (action, details, context, resource = null) =>
    recordMutationAudit(store, { action, actor: INTAKE_ACTOR, resource, details, now, ...(uuid ? { uuid } : {}), context });

  return async function speakingIntake(request, context) {
    const refused = refuseCaller(request, env);
    if (refused) return refused;
    try {
      return await takeIn({ store, audit, now, env, createResend }, request, context);
    } catch (error) {
      return failed(context, request, 'Failed to take in the speaking email', error);
    }
  };
}
