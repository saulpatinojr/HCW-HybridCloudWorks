/**
 * joining-rule.js: how a person comes to hold a program's membership.
 *
 * Most programs decide on an application: it is sent, and the membership is
 * held once it is Accepted (program-state.js). Some do not. There a person is
 * a member from the first day, and what is built over the year is a tier, or
 * simply a record of what was contributed. Such a program carries
 *
 *   joining: { model: 'member', since: '2027-01-01' | null }
 *
 * and its state is Active with no application behind it. Null, or no field,
 * means the usual way: by application.
 *
 * The browser's copy of the read is
 * frontend/src/components/admin/ambassador/membershipModel.js.
 */
import { isBlank, isRecord } from './fields.js';
import { toCalendarDate } from './model.js';

/** The ways in that are not an application. */
export const JOINING_MODELS = Object.freeze(['member']);

/** True for a program whose membership is held from the first day, with no application to decide. */
export const isMemberFromStart = (program) => program?.joining?.model === 'member';

/** `joining` as a program save sent it, checked: `{ value }` or `{ error }`. */
export function checkJoining(sent) {
  if (isBlank(sent)) return { value: null };
  if (!isRecord(sent)) return { error: 'joining must be an object or null' };
  if (!JOINING_MODELS.includes(sent.model)) {
    return { error: `joining.model must be one of ${JOINING_MODELS.join(', ')}` };
  }
  if (isBlank(sent.since)) return { value: { model: sent.model, since: null } };
  const since = toCalendarDate(sent.since);
  if (!since) return { error: 'joining.since must be a date (YYYY-MM-DD) or null' };
  return { value: { model: sent.model, since } };
}
