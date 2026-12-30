/**
 * How one unexpected update is written in the plan checker's report
 * (assert-expected-plan.mjs): with its values, or by its path alone.
 *
 * "print" is the report the checker always gave: the address, the path that
 * changed and `before -> after`, masked by lib/plan-report.mjs.
 *
 * "hide" stops at the path, so no value from the plan is in the line. The
 * daily drift check (check-terraform-drift.mjs, `--paths-only` on
 * check-tfc-plan.mjs) uses it. This repository is public, and that check
 * prints its report every day with nobody starting it. The masking hides
 * what Terraform marks sensitive, GUIDs and email addresses; it cannot know
 * that a value someone changed by hand, an address in a firewall rule or a
 * DNS record's content, should stay private. The values stay in the run in
 * HCP Terraform, behind its sign-in.
 *
 * It lives in its own file so that assert-expected-plan.mjs, which holds the
 * policy, does not grow a branch for it.
 */
import { describeDifference } from './plan-report.mjs';

/** The two ways to write an update. A word that is not here is refused, so a misspelt one cannot print values by accident. */
const WRITERS = Object.freeze({
  print: (address, difference, secrets) => `${address}: update ${difference.path}: ${describeDifference(difference, secrets)}`,
  hide: (address, difference) => `${address}: update ${difference.path}`,
});

/**
 * The function that writes the report line for one update.
 *
 * @param {'print' | 'hide'} [values] "print" when left out
 * @param {string[]} [secrets] every string the plan marks sensitive (`secretsOf`)
 * @returns {(address: string, difference: object) => string}
 */
export function updateLineWriter(values = 'print', secrets = []) {
  if (!Object.hasOwn(WRITERS, values)) throw new Error('checkPlan: values must be "print" or "hide"');
  const write = WRITERS[values];
  return (address, difference) => write(address, difference, secrets);
}
