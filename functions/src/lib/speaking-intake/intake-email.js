/**
 * speaking-intake/intake-email.js — the posted email, checked, and the new
 * talk it becomes (#2163). Pure: intake-handler.js reads and writes.
 */
import { AuthoredError } from '../http/error-response.js';
import { validateSpeakerEventData } from '../admin-identity/speaker-event-rules.js';
import { cleanSubject } from './intake.js';
import { normalizeEmail } from './senders.js';

export const LIMITS = Object.freeze({ bodyBytes: 200_000, from: 320, subject: 1_000, text: 100_000, messageId: 998, icsUrl: 2_000 });

/** A refusal of the posted email, with its own sentence (#945). */
export class IntakeInputError extends AuthoredError {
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
export function newTalk(email, decision, at) {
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
