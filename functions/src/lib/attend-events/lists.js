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

/**
 * Where the owner stands with an event, in the order it usually goes:
 * considering it (`interested`), a talk submitted, the talk accepted,
 * registered, going, been, or not going. `interested` and `attending` keep
 * the names they were first stored under; the page shows them as
 * "Considering" and "Going".
 */
export const EVENT_STATUSES = Object.freeze([
  'interested',
  'submitted',
  'accepted',
  'registered',
  'attending',
  'attended',
  'declined',
]);

/**
 * The colours an event can be given, so its entries on the Calendar can be
 * told apart at a glance. '' (no colour) is also allowed. The page draws
 * each as a coloured edge beside the event's name, never as the only sign.
 */
export const EVENT_COLORS = Object.freeze(['blue', 'green', 'amber', 'red', 'purple', 'teal', 'pink', 'gray']);

/**
 * A talk's status on Speaking (speaker-event-rules.js SPEAKER_EVENT_STATUSES)
 * as an event's status, used when an event is made from a talk.
 */
export const EVENT_STATUS_FROM_TALK = Object.freeze({
  idea: 'interested',
  proposed: 'submitted',
  accepted: 'accepted',
  delivered: 'attended',
  declined: 'declined',
  not_going: 'declined',
});

/** An event's status as a talk's status, used when a talk is made from an event. */
export const TALK_STATUS_FROM_EVENT = Object.freeze({
  interested: 'idea',
  submitted: 'proposed',
  accepted: 'accepted',
  registered: 'accepted',
  attending: 'accepted',
  attended: 'delivered',
  declined: 'declined',
});

/** Kinds of trip item under an event. */
export const TRIP_TYPES = Object.freeze(['flight', 'hotel', 'dinner', 'tour', 'other']);

/** Who pays for an event or one of its costs. `undecided` is the starting value. */
export const PAYERS = Object.freeze(['undecided', 'employer', 'self', 'business', 'organizer']);

/** Where the request to have it paid for stands. */
export const APPROVAL_STATUSES = Object.freeze(['not_asked', 'asked', 'approved', 'declined']);

/** The three cost lines each with an estimate, an actual amount and its own payer. */
export const COST_LINES = Object.freeze(['registration', 'travel', 'hotel']);
