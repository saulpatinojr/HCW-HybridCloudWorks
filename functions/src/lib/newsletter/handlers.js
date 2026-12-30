/**
 * handlers.js — newsletter signup with double opt-in, on Resend (ADR 0030).
 *
 *   POST /api/public/newsletter/subscribe  { email, source, website }
 *     → validates, rate-limits, and emails a confirmation link. Writes nothing
 *       to the list.
 *   POST /api/public/newsletter/confirm    { token }
 *     → verifies the signed link, adds the contact to the Newsletter segment,
 *       and READS IT BACK before saying yes.
 *
 * ## Subscribe says the same thing whether or not the address is on the list
 *
 * It never asks Resend who is subscribed. Answering "already subscribed" would
 * make the form an oracle for whether an address is on the list, and sending
 * the link again to someone already confirmed is harmless: confirming twice
 * leaves them exactly where they were.
 *
 * ## It is also a way to make this site email a stranger, so it is limited twice
 *
 * Per caller (the same Cloudflare-verified, hashed identity `public/submissions`
 * uses) and per address. The second limit is the one that matters for abuse:
 * without it, anyone rotating through addresses could use the site to send
 * confirmation emails at a victim.
 *
 * ## Confirm does not trust the write
 *
 * ADR 0030 names `resend/resend-node#458`: a contact created with
 * `unsubscribed: false` reported as coming back unsubscribed. If that happened
 * here, a subscriber would be told they are in and then skipped by every
 * broadcast — silent loss, the failure #504 was wrongly thought to be. So after
 * writing, confirm reads the contact and its segments and answers success only
 * when both say subscribed. Creating a contact that already exists is not
 * documented either, and the same read-back covers that: whatever create did,
 * the state is repaired and then checked.
 *
 * No email address is ever logged. Log lines say what happened, not to whom.
 */
import { describe, ensureConfirmedContact, resolveSegmentId } from './contacts.js';
import { createHash } from 'node:crypto';
import { readKey } from '../ai/router.js';
import { errorCode } from '../http/error-response.js';
import { readPublicJson } from '../http/public-body.js';
import { enforceSubmissionQuota } from '../submissions.js';
import { createResendClient } from './resend-client.js';
import { normalizeEmail } from './email.js';
import { DEFAULT_NEWSLETTER_FROM, resolveFromAddress } from './sender.js';
import {
  buildConfirmationToken,
  deriveConfirmationKey,
  verifyConfirmationToken,
} from './confirmation-token.js';

export { normalizeEmail };

/**
 * Where newsletters come from unless the owner chose otherwise in Newsletter
 * Hub → Settings (sender.js, ADR 0033 Amplify slice). Kept under this name
 * because the broadcast tests pin it as the default.
 */
export const NEWSLETTER_FROM = DEFAULT_NEWSLETTER_FROM;

// The Resend contact and segment steps live in contacts.js; exported again
// here so callers keep importing from handlers.js.
export { ensureConfirmedContact, findSegmentId, NEWSLETTER_SEGMENT_NAME, resolveSegmentId } from './contacts.js';


/** The page the confirmation email links to. */
export const CONFIRM_PAGE_URL = 'https://hybridcloudworks.com/newsletter/confirm';

/** Signup attempts per caller per hour. A person needs one; a typo needs two. */
export const SUBSCRIBE_PER_CALLER_PER_HOUR = 5;
/** Confirmation emails per address per hour — the anti-harassment limit. */
export const SUBSCRIBE_PER_ADDRESS_PER_HOUR = 2;
/** Confirm attempts per caller per hour. Generous: a double click is two. */
export const CONFIRM_PER_CALLER_PER_HOUR = 10;
/** The most a sign-up or confirm body may be: an address and a source, or one signed token, with room to spare. */
export const NEWSLETTER_MAX_BODY_BYTES = 8 * 1024;

/** Where on the site a signup may say it came from. Anything else is `website`. */
export const SIGNUP_SOURCES = Object.freeze(['footer', 'blog-post', 'website']);

const json = (status, body, headers = {}) => ({
  status,
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

/** @param {unknown} value */
export function normalizeSource(value) {
  return SIGNUP_SOURCES.includes(value) ? value : 'website';
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** The confirmation email. Plain, because it has one job: the button. */
export function confirmationEmail({ email, link }) {
  const subject = 'Confirm your subscription to the HybridCloudWorks newsletter';
  const text = [
    'Thanks for signing up to the HybridCloudWorks newsletter.',
    '',
    'Confirm your subscription by opening this link within 48 hours:',
    link,
    '',
    `If you did not sign up with ${email}, ignore this email and you will not be added.`,
  ].join('\n');
  const html = `<!doctype html><html><body style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;line-height:1.5;color:#111;max-width:560px;margin:0 auto;padding:24px">
<h1 style="font-size:20px;margin:0 0 12px">Confirm your subscription</h1>
<p>Thanks for signing up to the HybridCloudWorks newsletter. Confirm within 48 hours and you are in.</p>
<p style="margin:24px 0"><a href="${escapeHtml(link)}" style="background:#111;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;display:inline-block">Confirm subscription</a></p>
<p style="font-size:13px;color:#555">If you did not sign up with ${escapeHtml(email)}, ignore this email and you will not be added.</p>
</body></html>`;
  return { subject, text, html };
}

/** sha256 of a lower-cased address, salted, so a quota document names no one. */
function addressKey(email, salt) {
  return createHash('sha256').update(`${salt}:newsletter:${email.toLowerCase()}`).digest('hex');
}

/**
 * Email one confirmation link. Shared by the public signup and the admin's
 * "add a subscriber" (insights-handlers.js), so both links are signed the
 * same way and carry the same 48-hour expiry.
 */
export async function sendConfirmationEmail({
  client,
  apiKey,
  email,
  source = 'website',
  now = Date.now,
  from = NEWSLETTER_FROM,
}) {
  const token = buildConfirmationToken(
    deriveConfirmationKey(apiKey),
    { email, source: normalizeSource(source) },
    { now }
  );
  const link = `${CONFIRM_PAGE_URL}#t=${token}`;
  const { subject, text, html } = confirmationEmail({ email, link });
  return client.sendEmail({ from, to: [email], subject, text, html });
}

// ── The two routes, hoisted out of the factory (PR #841 quality round) ──────
//
// Each takes the factory's `ctx` first: `{ identity, store, env, fetchImpl,
// now, segmentId }`. What is refused, in what order and with which answer,
// is what it was inside the factory; the steps are only named.

const unavailable = () =>
  json(503, { ok: false, error: 'Newsletter signup is temporarily unavailable.' });

const invalidAddress = () => json(400, { ok: false, error: 'Please enter a valid email address.' });

const tooMany = () =>
  json(
    429,
    { ok: false, error: 'Too many attempts. Please try again later.' },
    { 'Retry-After': '3600' }
  );

/** The Resend key and a client on it, or null without the key. */
function configuredResend(env, fetchImpl) {
  const apiKey = readKey(env, 'RESEND_API_KEY');
  return apiKey ? { apiKey, client: createResendClient({ apiKey, fetch: fetchImpl }) } : null;
}

/** Who is calling, or a ready 403 when the origin is not verifiably Cloudflare. */
function callerKey({ identity }, request, context) {
  try {
    return { key: identity.anonymousKey(request).key };
  } catch {
    context.warn?.('newsletter request rejected: unverified origin');
    return { refused: json(403, { ok: false, error: 'Forbidden' }) };
  }
}

async function withinQuota({ store, now }, key, limit) {
  try {
    await enforceSubmissionQuota(store, key, { now: now(), limit });
    return true;
  } catch (error) {
    if (error?.code === 'SUBMISSION_RATE_LIMIT') return false;
    throw error;
  }
}

/**
 * The signup body read: `{ email, source }`, or `{ response }` for a body
 * that is not one, an address that cannot be one, or a filled honeypot —
 * answered exactly like a real signup, so a bot learns nothing, and nothing
 * is sent or counted.
 */
function readSignup(body, context) {
  if (!body || typeof body !== 'object') return { response: invalidAddress() };
  if (typeof body.website === 'string' && body.website.trim()) {
    context.log?.('newsletter signup ignored: honeypot filled');
    return { response: json(202, { ok: true }) };
  }
  const email = normalizeEmail(body.email);
  if (!email) return { response: invalidAddress() };
  return { email, source: normalizeSource(body.source) };
}

/**
 * What a signup needs from the environment: Resend, and the salt. FAIL
 * CLOSED without the salt: the per-address quota document's id is a hash of
 * the address and is persisted in Cosmos; unsalted, it is a
 * dictionary-reversible list of everyone who tried to subscribe.
 * `{ apiKey, client, salt }` or `{ response }`.
 */
function signupSetup({ env, fetchImpl }, context) {
  const setup = configuredResend(env, fetchImpl);
  if (!setup) {
    context.error?.('newsletter signup refused: RESEND_API_KEY is not set');
    return { response: unavailable() };
  }
  const salt = readKey(env, 'CLIENT_IP_SALT');
  if (!salt) {
    context.error?.('newsletter signup refused: CLIENT_IP_SALT is not set');
    return { response: unavailable() };
  }
  return { ...setup, salt };
}

/** The header's two limits, caller then address: the 429, or null when both allow. */
async function signupLimited(ctx, caller, email, salt) {
  if (!(await withinQuota(ctx, `newsletter-caller:${caller}`, SUBSCRIBE_PER_CALLER_PER_HOUR))) {
    return tooMany();
  }
  const address = `newsletter-address:${addressKey(email, salt)}`;
  if (!(await withinQuota(ctx, address, SUBSCRIBE_PER_ADDRESS_PER_HOUR))) return tooMany();
  return null;
}

/** The confirmation link emailed, and the answer. */
async function sendSignupConfirmation({ store, now }, { setup, email, source }, context) {
  const sent = await sendConfirmationEmail({
    client: setup.client,
    apiKey: setup.apiKey,
    email,
    source,
    now,
    from: await resolveFromAddress(store, context),
  });
  if (!sent.ok) {
    context.error?.(`newsletter confirmation email failed: ${describe(sent)}`);
    return json(502, {
      ok: false,
      error: 'We could not send the confirmation email. Please try again.',
    });
  }
  context.log?.(`newsletter confirmation sent: source=${source}`);
  return json(202, { ok: true });
}

/** The sign-up from the request's body, read under the limit: what readSignup gives, or `{ response }` for a body over it. */
async function signupFrom(request, context) {
  const read = await readPublicJson(request, context, NEWSLETTER_MAX_BODY_BYTES);
  return read.tooLarge ? { response: read.response } : readSignup(read.body, context);
}

async function subscribe(ctx, request, context) {
  const caller = callerKey(ctx, request, context);
  if (caller.refused) return caller.refused;
  const signup = await signupFrom(request, context);
  if (signup.response) return signup.response;
  const setup = signupSetup(ctx, context);
  if (setup.response) return setup.response;
  const limited = await signupLimited(ctx, caller.key, signup.email, setup.salt);
  if (limited) return limited;
  return sendSignupConfirmation(ctx, { setup, ...signup }, context);
}

/**
 * What a confirm needs before the token is even read: the salt — fail
 * closed without it, BEFORE the quota write, because the caller key is an
 * address hash persisted as a document id, and unsalted it is reversible —
 * then the caller's quota, then Resend. `{ setup }` or `{ response }`.
 */
async function admitConfirm(ctx, caller, context) {
  if (!readKey(ctx.env, 'CLIENT_IP_SALT')) {
    context.error?.('newsletter confirm refused: CLIENT_IP_SALT is not set');
    return { response: unavailable() };
  }
  if (!(await withinQuota(ctx, `newsletter-confirm:${caller}`, CONFIRM_PER_CALLER_PER_HOUR))) {
    return { response: tooMany() };
  }
  const setup = configuredResend(ctx.env, ctx.fetchImpl);
  if (!setup) {
    context.error?.('newsletter confirm refused: RESEND_API_KEY is not set');
    return { response: unavailable() };
  }
  return { setup };
}

/** The subscriber put in the segment and read back (ensureConfirmedContact), and the answer. */
async function confirmSubscriber(ctx, client, subscriber, context) {
  const failed = (why) => {
    context.error?.(`newsletter confirm failed: ${why}`);
    return json(502, {
      ok: false,
      error: 'We could not confirm your subscription right now. Please try again in a few minutes.',
    });
  };
  let segment;
  try {
    segment = await ctx.segmentId(client);
  } catch (error) {
    return failed(errorCode(error));
  }
  const ensured = await ensureConfirmedContact({
    client,
    email: subscriber.email,
    segmentId: segment,
  });
  if (!ensured.ok) return failed(ensured.why);
  context.log?.(`newsletter subscription confirmed: source=${subscriber.source}`);
  return json(200, { ok: true });
}

/**
 * Who the signed link in the request's body confirms, read under the limit:
 * `{ subscriber }`, or `{ response }` for a body over it or a link that is
 * invalid or has expired.
 */
async function subscriberFrom(ctx, request, context, apiKey) {
  const read = await readPublicJson(request, context, NEWSLETTER_MAX_BODY_BYTES);
  if (read.tooLarge) return { response: read.response };
  const subscriber = verifyConfirmationToken(deriveConfirmationKey(apiKey), read.body?.token, ctx.now());
  if (subscriber) return { subscriber };
  return {
    response: json(400, {
      ok: false,
      code: 'INVALID_OR_EXPIRED',
      error: 'This confirmation link is invalid or has expired. Please sign up again.',
    }),
  };
}

async function confirm(ctx, request, context) {
  const caller = callerKey(ctx, request, context);
  if (caller.refused) return caller.refused;
  const admitted = await admitConfirm(ctx, caller.key, context);
  if (admitted.response) return admitted.response;
  const link = await subscriberFrom(ctx, request, context, admitted.setup.apiKey);
  if (link.response) return link.response;
  return confirmSubscriber(ctx, admitted.setup.client, link.subscriber, context);
}

/**
 * The Newsletter segment's id, resolved once per process: a segment id does
 * not change, and listing on every confirm is waste. A failure must not be
 * cached, or one bad minute poisons the process.
 */
function segmentIdCache() {
  let promise = null;
  return (client) => {
    if (!promise) {
      promise = resolveSegmentId(client).catch((error) => {
        promise = null;
        throw error;
      });
    }
    return promise;
  };
}

/**
 * @param {object} deps
 * @param {{ anonymousKey: Function }} deps.identity
 * @param {object} deps.store the quota store `enforceSubmissionQuota` needs
 * @param {Record<string, string|undefined>} [deps.env]
 * @param {typeof fetch} [deps.fetch]
 * @param {() => number} [deps.now]
 */
export function createNewsletterHandlers({
  identity,
  store,
  env = process.env,
  fetch: fetchImpl = globalThis.fetch,
  now = Date.now,
}) {
  const ctx = { identity, store, env, fetchImpl, now, segmentId: segmentIdCache() };
  return {
    subscribe: (request, context) => subscribe(ctx, request, context),
    confirm: (request, context) => confirm(ctx, request, context),
  };
}
