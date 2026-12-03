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
 * the same status, code and sentence whichever route gave it. The sentences
 * name approval because that is where the checks began; a move that is
 * refused gets the same words on purpose (the decision recorded on #2036).
 *
 * A test email is not a broadcast: it goes to the owner alone, so it checks
 * the reply-to address in its own words and not the switch
 * (admin-test-route.js).
 */
import { json } from './admin-responses.js';
import { settingsIncomplete } from './admin-route-kit.js';
import { missingForSending } from './settings.js';

/**
 * The 503 while the owner's switch is off, or null. Judged before anything
 * is read, claimed or sent, whatever the issue or the settings say.
 *
 * @param {{ sendingEnabled: () => boolean }} ctx
 */
export const sendingSwitchedOff = (ctx) =>
  ctx.sendingEnabled()
    ? null
    : json(503, {
        ok: false,
        code: 'NEWSLETTER_SENDING_DISABLED',
        error:
          'Sending is switched off. Set newsletter_sending_enabled to true in Terraform to allow approval.',
      });

/**
 * The 409 while Newsletter settings cannot send (no reply-to address is
 * saved), or null. `settings` is Newsletter settings as read for this request.
 */
export function settingsNotReady(settings) {
  const missing = missingForSending(settings);
  return missing.length ? settingsIncomplete(missing, 'approving') : null;
}
