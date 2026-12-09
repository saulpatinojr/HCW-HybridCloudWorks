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
 * in constant time (telegram/bot.js secretMatches), the same way the Telegram
 * webhook checks its secret. The value lives in Key Vault as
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
import { recordMutationAudit } from '../audit.js';
import { AuthoredError } from '../http/error-response.js';
import { readKey } from '../ai/router.js';
import { isAlreadyExists, isLostWriteRace } from '../cosmos-precondition.js';
import { secretMatches } from '../telegram/bot.js';
import { validateSpeakerEventData } from '../admin-identity/speaker-event-rules.js';
import { OPEN_STATUSES, REVIEW_REASONS, decideIntake, cleanSubject, intakeDocId } from './intake.js';
import { isAllowedSender, normalizeEmail, readIntakeConfig } from './senders.js';
import { defaultCreateResend, sendReceipt } from './receipt.js';
import { failed, privateJson } from './sender-handlers.js';

export const INTAKE_SECRET_SETTING = 'SPEAKING_INTAKE_SECRET';
export const INTAKE_SECRET_HEADER = 'x-hcw-intake-secret';

export const INTAKE_AUDIT_ACTIONS = Object.freeze({
  rejected: 'speaking_intake_rejected',
  created: 'speaking_intake_created',
  accepted: 'speaking_intake_accepted',
});

/** Who the audit rows name: the service, never a person. */
const INTAKE_ACTOR = Object.freeze({ id: 'speaking-email-intake', name: 'Speaking email intake' });

export const LIMITS = Object.freeze({ bodyBytes: 200_000, from: 320, subject: 1_000, text: 100_000, messageId: 998, icsUrl: 2_000 });

/** How many stored talks are read to match a subject against. */
export const EVENTS_WINDOW = 500;
const ACCEPT_ATTEMPTS = 3;

/** A refusal of the posted email, with its own sentence (#945). */
class IntakeInputError extends AuthoredError {
  constructor(message) {
    super(message, { code: 'INVALID_INTAKE_EMAIL', status: 400 });
  }
}

const optionalText = (body, key, max) => {
  const value = body[key];
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new IntakeInputError(`${key} must be text.`);
  if (value.length > max) throw new IntakeInputError(`${key} is longer than ${max} characters.`);
  return value;
};

/** The posted email, checked. */
export function parseIntakeBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new IntakeInputError('The body must be a JSON object.');
  const from = optionalText(body, 'from', LIMITS.from);
  if (!from) throw new IntakeInputError('from is required.');
  const icsUrl = optionalText(body, 'icsUrl', LIMITS.icsUrl).trim();
  if (icsUrl && !/^https:\/\//i.test(icsUrl)) throw new IntakeInputError('icsUrl must be an https link.');
  if (body.senderVerified !== undefined && typeof body.senderVerified !== 'boolean') {
    throw new IntakeInputError('senderVerified must be true or false.');
  }
  return {
    from,
    subject: optionalText(body, 'subject', LIMITS.subject),
    text: optionalText(body, 'text', LIMITS.text),
    messageId: optionalText(body, 'messageId', LIMITS.messageId).trim(),
    icsUrl,
    senderVerified: body.senderVerified !== false,
  };
}

/** The new talk for an email, checked by the same rules as a form save. */
function newTalk(email, decision, at) {
  const subject = cleanSubject(email.subject).slice(0, 300).trim();
  const checked = validateSpeakerEventData({
    eventName: subject || 'Untitled opportunity (by email)',
    description: email.text.trim().slice(0, 10_000),
    status: 'idea',
    display: false,
  });
  if (checked.error) throw new IntakeInputError(checked.error);
  const address = normalizeEmail(email.from);
  return {
    ...checked.value,
    meta: {
      source: 'email-intake',
      receivedAt: at,
      senderDomain: address.slice(address.lastIndexOf('@') + 1),
      needsReview: decision.needsReview,
      reviewReason: decision.reason,
      candidateIds: decision.candidateIds,
      ...(email.icsUrl ? { icsUrl: email.icsUrl } : {}),
    },
  };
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

  async function accept(event, at) {
    for (let attempt = 0; attempt < ACCEPT_ATTEMPTS; attempt += 1) {
      const stored = await store.readDoc('speakerevents', event.id, event.id);
      if (!stored) return 'gone';
      if (stored.status === 'accepted') return 'unchanged';
      // The owner may have changed it since the list was read.
      if (!OPEN_STATUSES.has(stored.status || 'idea')) return 'closed';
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

  return async function speakingIntake(request, context) {
    const expected = readKey(env, INTAKE_SECRET_SETTING);
    if (!expected) {
      return privateJson(503, { ok: false, error: 'Email intake is not set up: no intake secret is stored.' });
    }
    if (!secretMatches(request.headers?.get?.(INTAKE_SECRET_HEADER) ?? '', expected)) {
      return privateJson(401, { ok: false, error: 'The intake secret is missing or wrong.' });
    }

    try {
      const declared = Number(request.headers?.get?.('content-length'));
      if (Number.isFinite(declared) && declared > LIMITS.bodyBytes) {
        return privateJson(413, { ok: false, error: 'The email is too large to take in.' });
      }
      const email = parseIntakeBody(await request.json().catch(() => null));

      const { senders, sendReceipts } = await readIntakeConfig(store);
      const receipt = (outcome) =>
        sendReceipt({ store, env, createResend }, { sendReceipts, from: email.from, subject: email.subject, outcome }, context);
      if (!email.senderVerified || !isAllowedSender(senders, email.from)) {
        const reason = email.senderVerified ? 'sender_not_listed' : 'sender_not_verified';
        context?.log?.('Speaking intake: an email was turned away; nothing was recorded');
        await audit(INTAKE_AUDIT_ACTIONS.rejected, { reason }, context);
        return privateJson(200, {
          ok: true,
          outcome: 'rejected',
          message: 'The sender is not on the Speaking email intake list, so nothing was recorded.',
        });
      }

      const events = await store.queryDocs(
        'speakerevents',
        `SELECT TOP ${EVENTS_WINDOW} c.id, c.eventName, c.name, c.status, c.meta FROM c ORDER BY c._ts DESC`,
        []
      );
      const docId = intakeDocId(email);
      // The same email again: answered before anything is decided, so a
      // repeat can never accept a talk or send a second receipt.
      if (await store.readDoc('speakerevents', docId, docId)) {
        return privateJson(200, { ok: true, outcome: 'duplicate', docId });
      }
      const decision = decideIntake(email, Array.isArray(events) ? events : []);
      const at = now().toISOString();

      if (decision.action === 'unchanged') {
        return privateJson(200, { ok: true, outcome: 'unchanged', docId: decision.event.id });
      }
      if (decision.action === 'accept') {
        const outcome = await accept(decision.event, at);
        if (outcome === 'conflict') {
          return privateJson(409, { ok: false, error: 'The talk changed while the email was being taken in. Send it again.' });
        }
        if (outcome === 'accepted') {
          await audit(INTAKE_AUDIT_ACTIONS.accepted, { status: 'accepted' }, context, `speakerevents:${decision.event.id}`);
        }
        if (outcome === 'accepted') {
          return privateJson(200, { ok: true, outcome, docId: decision.event.id, receipt: await receipt('accepted') });
        }
        if (outcome === 'unchanged') return privateJson(200, { ok: true, outcome, docId: decision.event.id });
        // Deleted, or no longer open, since the list was read: take the email
        // in as a new talk for review instead.
        Object.assign(
          decision,
          outcome === 'gone'
            ? { action: 'create', needsReview: true, reason: 'The talk it named was deleted.', candidateIds: [] }
            : { action: 'create', needsReview: true, reason: REVIEW_REASONS.statusNotOpen, candidateIds: [decision.event.id] }
        );
      }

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
    } catch (error) {
      return failed(context, request, 'Failed to take in the speaking email', error);
    }
  };
}
