/**
 * attend-events/field-checks.js — the small checks every event field is
 * built from (#2228): the size limits, the refusal, and the object, list and
 * unknown-key checks. Split from fields.js so each file stays short; a
 * refusal still names the field and the rule, never the value sent.
 */
import { AuthoredError } from '../http/error-response.js';

export const LIMITS = Object.freeze({
  name: 200,
  place: 120,
  address: 300,
  url: 500,
  notes: 4000,
  reimbursementNotes: 2000,
  // Reminder lines: one line of text and a date each (stored as keyDates).
  keyDates: 30,
  keyDateLabel: 120,
  sponsor: 200,
  talks: 20,
  sessionsPerTalk: 20,
  priceWindows: 6,
  priceWindowLabel: 60,
  amount: 1_000_000,
  tripItems: 60,
  tripTitle: 160,
  tripNotes: 2000,
});

export class EventValidationError extends AuthoredError {
  constructor(message) {
    super(message, { code: 'INVALID', status: 400 });
  }
}

export const fail = (message) => {
  throw new EventValidationError(message);
};

export const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const missing = (value) => value === undefined || value === null;

/** Refuse any key outside `allowed`, naming at most five of them. */
export function onlyKnown(value, allowed, where) {
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    const names = unknown.slice(0, 5).map((key) => String(key).slice(0, 30));
    fail(`${where} has field(s) this page does not know: ${names.join(', ')}.`);
  }
}

/** A list, at most `max` long; [] when missing. */
export function listOf(value, field, max) {
  if (missing(value)) return [];
  if (!Array.isArray(value)) fail(`${field} must be a list.`);
  if (value.length > max) fail(`${field} can hold at most ${max} entries.`);
  return value;
}
