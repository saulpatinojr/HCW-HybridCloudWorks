/**
 * work-bookings/connection.js: the owner's business sign-in while it lasts:
 * a token for a read, a new one when it is old, and one message when
 * Microsoft has ended it.
 *
 * A sign-in like this runs out when nothing uses it for 90 days
 * (https://learn.microsoft.com/entra/identity-platform/refresh-tokens), so
 * the 15-minute tick of `platformJobSweeper` renews it once a day even when
 * nobody opens the Calendar.
 */
import { errorCode } from '../http/error-response.js';
import { BookingsReadError, BusinessSignedOutError, readMeetings, renewSignIn } from './microsoft.js';
import { SIGNED_OUT, changeSettings, readSettings } from './settings.js';

/** Ask for a new token when the one held has less than this left. */
const SKEW_MS = 5 * 60_000;
export const RENEW_EVERY_MS = 24 * 60 * 60_000;

/** A token for one read. A sign-in that ended is written down, so the page and the tick can say it. */
async function tokenFor({ store, settings, fetch, now, renew = false }) {
  if (settings.status === 'signed-out') throw new BusinessSignedOutError();
  if (settings.status !== 'connected') {
    throw new BookingsReadError('Connect your business account first.', { status: 409, code: 'NOT_CONNECTED' });
  }
  const left = Date.parse(settings.accessExpiresAt || '') - now().getTime();
  if (!renew && settings.accessToken && left > SKEW_MS) return settings.accessToken;
  // Only while this is still the same sign-in: a Disconnect meanwhile stands.
  const keep = (updates) => changeSettings(store, (doc) => (doc.connectedAt === settings.connectedAt ? updates : null));
  let tokens;
  try {
    tokens = await renewSignIn({ fetch, settings, now });
  } catch (error) {
    if (error instanceof BusinessSignedOutError) await keep({ ...SIGNED_OUT, status: 'signed-out', told: undefined });
    throw error;
  }
  await keep({ ...tokens, renewedAt: now().toISOString() });
  return tokens.accessToken;
}

/** The meetings of the connected calendar in the window. */
export async function meetingsOf({ store, settings, from, to, fetch = globalThis.fetch, now = () => new Date() }) {
  const token = await tokenFor({ store, settings, fetch, now });
  try {
    return await readMeetings({ token, from, to, fetch });
  } catch (error) {
    // Microsoft can end a token before its hour is up; a new one settles whether the sign-in still stands.
    if (error.upstream !== 401) throw error;
    return readMeetings({ token: await tokenFor({ store, settings, fetch, now, renew: true }), from, to, fetch });
  }
}

/** The tick's part. Never throws. */
export async function keepSignedIn({ store, fetch = globalThis.fetch, now = () => new Date(), log = {}, notify = null }) {
  try {
    let settings = await readSettings(store);
    if (settings.status === 'connected' && !(now().getTime() - Date.parse(settings.renewedAt || '') < RENEW_EVERY_MS)) {
      await tokenFor({ store, settings, fetch, now, renew: true }).catch((error) =>
        log.warn?.(`[work-bookings] the sign-in was not renewed (${errorCode(error)})`)
      );
      settings = await readSettings(store);
    }
    if (settings.status !== 'signed-out' || settings.told) return;
    await notify?.({
      title: 'Your business account is signed out',
      message: 'Booked meetings no longer show on the Calendar. Open Calendar in the admin portal, then Your other calendars, and connect the business account again.',
      severity: 'warning',
      source: 'work_bookings',
    });
    await changeSettings(store, (doc) => (doc.status === 'signed-out' ? { told: true } : null));
  } catch (error) {
    log.warn?.(`[work-bookings] the sign-in was not checked (${errorCode(error)})`);
  }
}
