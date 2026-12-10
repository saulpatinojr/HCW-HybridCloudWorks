/**
 * speaking-intake/receipt.js — the one email the Speaking intake sends
 * (#2163): a short receipt back to a listed sender, saying the email was
 * taken in.
 *
 * It goes through the EXISTING Resend client (newsletter/resend-client.js,
 * ADR 0030) on the existing RESEND_API_KEY; there is no second mail client
 * and no new key. It comes from the address the newsletter sends from
 * (newsletter/sender.js resolveFromAddress), because that is the address on
 * a domain Resend has verified; a new sending address would need its own
 * verified domain.
 *
 * WHEN. Only when the owner has turned receipts on (Speaking → Settings,
 * `sendReceipts` in the sender list's document; off unless turned on), and
 * only for a sender on the list whose email created a talk or marked one
 * accepted. Never for a sender who was turned away (an unknown address
 * would otherwise be a way to make the site email anyone), and never for a
 * repeat of the same email or one that changed nothing.
 *
 * A failed send never fails the intake: the record is already written, and
 * the answer says what happened to the receipt. Nothing here logs the
 * address, the subject or Resend's text.
 */
import { readKey } from '../ai/router.js';
import { createResendClient } from '../newsletter/resend-client.js';
import { resolveFromAddress } from '../newsletter/sender.js';
import { cleanSubject } from './intake.js';
import { normalizeEmail } from './senders.js';

/** What `receipt` in the intake's answer can say. */
export const RECEIPT = Object.freeze({
  off: 'off',
  notConfigured: 'not_configured',
  sent: 'sent',
  failed: 'failed',
});

const MAX_SUBJECT = 150;

/** The receipt's subject and text for an outcome (`created` or `accepted`). */
export function receiptMessage(outcome, subject) {
  // One line, so nothing from the original can add a line of its own.
  const original = cleanSubject(subject).replace(/\s+/g, ' ').trim().slice(0, MAX_SUBJECT);
  const text =
    outcome === 'accepted'
      ? 'Thank you. Your email was received and the acceptance has been recorded.'
      : 'Thank you. Your email was received and will be reviewed.';
  return {
    subject: original ? `Received: ${original}` : 'Received: your speaking email',
    text: `${text}\n\nThis is an automatic receipt; there is no need to reply to it.\n`,
  };
}

/**
 * Send the receipt, or say why not. Never throws.
 *
 * @param {object} deps
 * @param {{ readDoc: Function }} deps.store
 * @param {Record<string, string|undefined>} deps.env
 * @param {(apiKey: string) => { sendEmail: Function }} deps.createResend
 * @param {{ sendReceipts: boolean, from: string, subject: string, outcome: 'created'|'accepted' }} input
 * @param {object} [context]
 * @returns {Promise<string>} one of RECEIPT
 */
export async function sendReceipt({ store, env, createResend }, { sendReceipts, from, subject, outcome }, context) {
  if (!sendReceipts) return RECEIPT.off;
  const apiKey = readKey(env, 'RESEND_API_KEY');
  const to = normalizeEmail(from);
  if (!apiKey || !to) return RECEIPT.notConfigured;
  try {
    const message = receiptMessage(outcome, subject);
    const result = await createResend(apiKey).sendEmail({
      from: await resolveFromAddress(store, context),
      to: [to],
      subject: message.subject,
      text: message.text,
    });
    if (result?.ok) return RECEIPT.sent;
    context?.warn?.(`Speaking intake: the receipt was not sent (Resend status ${Number(result?.status) || 0})`);
    return RECEIPT.failed;
  } catch {
    context?.warn?.('Speaking intake: the receipt was not sent');
    return RECEIPT.failed;
  }
}

/** The default way to make the client: the existing Resend client. */
export const defaultCreateResend = (apiKey) => createResendClient({ apiKey });
