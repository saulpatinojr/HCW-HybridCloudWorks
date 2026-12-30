/**
 * cert-tracker/lifecycle.js: which status a save may give a record (#2436,
 * design section 1). Split out of fields.js so each file stays small; its
 * tests are in lifecycle.test.js. A status set by its own action (Mark as
 * passed, Record a fail) is refused here with a sentence naming the action.
 */
import { fail } from './checks.js';
import { ACTION_STATUSES, KINDS, SAVE_TRANSITIONS, START_STATUSES } from './lists.js';

/** The status a save asks for, checked against the lifecycle. */
export function checkStatus({ from, to, kind, examDate }) {
  if (from === null) {
    if (ACTION_STATUSES[to]) fail(`A new record cannot start as ${to}. Use ${ACTION_STATUSES[to]} once it is scheduled.`);
    if (!START_STATUSES.includes(to)) fail(`A new record starts as one of: ${START_STATUSES.join(', ')}.`);
  } else if (from !== to) {
    if (ACTION_STATUSES[to]) fail(`Status ${to} is set only by ${ACTION_STATUSES[to]}, so nothing was saved.`);
    const allowed = SAVE_TRANSITIONS[from] ?? [];
    if (!allowed.includes(to)) {
      fail(
        allowed.length
          ? `A record that is ${from} can move only to: ${allowed.join(', ')}.`
          : `A record that is ${from} is closed and its status cannot change.`
      );
    }
  }
  if (to === 'scheduled' && !examDate) fail('A scheduled record needs its exam day.');
  if (!KINDS.includes(kind)) fail(`Kind must be one of: ${KINDS.join(', ')}.`);
}
