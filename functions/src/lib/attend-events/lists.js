/**
 * attend-events/lists.js — the fixed choices on the owner's Events page
 * (/admin/events, #2228): an event's status, who pays, where the employer's
 * approval stands, and what kind of trip item a line is.
 *
 * It imports nothing, so the website's copy
 * (frontend/src/pages/admin/events/eventsModel.js) can be held to it by a
 * test (frontend/src/pages/admin/events/eventsModel.test.js).
 *
 * Every choice is a generic word. The real people, companies and amounts are
 * the owner's, entered privately on the page; none is ever written here.
 */

/** The lowest role that may read or change an event: the owner's own role. */
export const EVENTS_ROLE = 'super_admin';

/** Where the owner stands with an event they might go to. */
export const EVENT_STATUSES = Object.freeze(['interested', 'registered', 'attending', 'declined']);

/** Kinds of trip item under an event. */
export const TRIP_TYPES = Object.freeze(['flight', 'hotel', 'dinner', 'tour', 'other']);

/** Who pays for an event or one of its costs. `undecided` is the starting value. */
export const PAYERS = Object.freeze(['undecided', 'employer', 'self', 'business', 'organizer']);

/** Where the request to have it paid for stands. */
export const APPROVAL_STATUSES = Object.freeze(['not_asked', 'asked', 'approved', 'declined']);

/** The three cost lines each with an estimate, an actual amount and its own payer. */
export const COST_LINES = Object.freeze(['registration', 'travel', 'hotel']);
