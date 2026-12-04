/**
 * send-checks.js — the two checks made before an issue is handed to Resend
 * (the mail service) to go out to subscribers (ADR 0030 §2c, #2036):
 *
 *   1. sending is switched on (`newsletter_sending_enabled` in Terraform), and
 *   2. Newsletter settings hold a reply-to address.
 *
 * Two routes create a broadcast (Resend's word for one email to the whole
 * list): approving an issue, and moving an approved issue to a new time. Both
 * call the functions below, so the two cannot drift apart, and a refusal has
 * the same status and code whichever route gave it. The sentence names the
 * action the owner pressed (#2049): an approval's ends "approval", a move's
 * speaks of rescheduling and says the send stays where it was.
 *
 * A test email is not a broadcast: it goes to the owner alone, so it checks
 * the reply-to address in its own words and not the switch
 * (admin-test-route.js).
 */
import { json } from './admin-responses.js';
import { settingsIncomplete } from './admin-route-kit.js';
import { missingForSending } from './settings.js';

/** The words of each refusal, by the action that was refused. */
const SWITCHED_OFF = {
  approve:
    'Sending is switched off. Set newsletter_sending_enabled to true in Terraform to allow approval.',
  reschedule:
    'Sending is switched off, so the send was not moved and still goes out at its current time unless it is canceled. Set newsletter_sending_enabled to true in Terraform to allow rescheduling.',
};
const BEFORE = { approve: 'approving', reschedule: 'rescheduling' };

/** The action a sentence names: 'approve' unless 'reschedule' was asked for. */
const actionOf = (action) => (action === 'reschedule' ? 'reschedule' : 'approve');

/**
 * The 503 while the owner's switch is off, or null. Judged before anything
 * is read, claimed or sent, whatever the issue or the settings say.
 *
 * @param {{ sendingEnabled: () => boolean }} ctx
 * @param {'approve'|'reschedule'} [action] the action refused, for its sentence
 */
export const sendingSwitchedOff = (ctx, action = 'approve') =>
  ctx.sendingEnabled()
    ? null
    : json(503, {
        ok: false,
        code: 'NEWSLETTER_SENDING_DISABLED',
        error: SWITCHED_OFF[actionOf(action)],
      });

/**
 * The 409 while Newsletter settings cannot send (no reply-to address is
 * saved), or null. `settings` is Newsletter settings as read for this request.
 *
 * @param {object} settings
 * @param {'approve'|'reschedule'} [action] the action refused, for its sentence
 */
export function settingsNotReady(settings, action = 'approve') {
  const missing = missingForSending(settings);
  return missing.length ? settingsIncomplete(missing, BEFORE[actionOf(action)]) : null;
}
