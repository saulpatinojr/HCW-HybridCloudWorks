/**
 * work-bookings/return-address.js: where Microsoft sends the browser back to
 * after the business account's sign-in. It has a file of its own so the
 * website's test can hold its copy to this one without loading the server.
 */

import { PRODUCTION_ORIGINS } from '../auth/cors.js';

/** A page of the admin site (App.jsx), registered on the app word for word. */
export const REDIRECT_URI = `${PRODUCTION_ORIGINS[0]}/admin/calendar/oauth/callback`;
