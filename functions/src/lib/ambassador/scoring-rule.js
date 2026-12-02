/**
 * scoring-rule.js: the rule for a program's `scoring` field.
 *
 * A program can score its items in a unit of its own, with named tiers:
 * `{ unit: 'credits', tiers: [{ label, credits }] }`. Null, or nothing, means
 * the usual item counts.
 *
 * The rule lives here, and not in validate.js, so that file does not grow:
 * it holds the rules for every field of three kinds of record and is already
 * long. validate.js wires it in with `checkedBy` (rule-helpers.js), so the
 * sentences below are sent to the caller as they are. Each is written here;
 * none is text taken from the request.
 */
import { isBlank, isRecord, str, wholeNumber } from './fields.js';
import { SCORING_UNITS } from './model.js';

/** The most tiers a scoring rule holds. */
export const TIERS_MAX = 50;

/** The tiers worth keeping: an entry that is not an object, or has no label, is left out. */
function usableTiers(sent) {
  return (Array.isArray(sent) ? sent : [])
    .filter(isRecord)
    .map((tier) => ({ label: str(tier.label, 200), credits: wholeNumber(tier.credits) }))
    .filter((tier) => tier.label);
}

/**
 * `scoring` as a program save sent it, checked: `{ value }` or `{ error }`.
 *
 * More than TIERS_MAX usable tiers is refused, not cut to the first
 * TIERS_MAX: a save that quietly dropped the rest would look complete, which
 * is why applicationQuestions and an application's responses refuse too
 * (#2051).
 */
export function checkScoring(sent) {
  if (isBlank(sent)) return { value: null };
  if (!isRecord(sent)) return { error: 'scoring must be an object or null' };
  if (!SCORING_UNITS.includes(sent.unit)) {
    return { error: `scoring.unit must be one of ${SCORING_UNITS.join(', ')}` };
  }
  const tiers = usableTiers(sent.tiers);
  if (tiers.length > TIERS_MAX) {
    return { error: `scoring.tiers must hold at most ${TIERS_MAX} tiers` };
  }
  return { value: { unit: sent.unit, tiers } };
}
