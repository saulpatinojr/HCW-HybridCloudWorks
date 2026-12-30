/**
 * task-times.js — what a task says about time (tasks.js, HOW LONG A CALL MAY
 * TAKE), turned into the limits the router puts on one provider and on one
 * attempt. task-times.test.js holds them to the jobs' own limits.
 */
import { AI_TASKS } from './tasks.js';
import { providerTimeoutMs } from './router-callers.js';

/** The provider a task was given its times for: the first of its own order. */
const isTaskLeader = (def, provider) =>
  provider === (def?.defaultChain?.[0]?.provider ?? def?.recommended?.provider);

/** What a task says about time that this provider's share depends on. */
export function timesFor(feature, provider, budget) {
  const def = AI_TASKS[feature];
  if (!budget.background) return { leaderShare: def?.leaderShare };
  return { ownLimitMs: isTaskLeader(def, provider) ? def.attemptTimeoutMs : undefined };
}

/**
 * The longest one attempt may take before its share cuts it: the provider's
 * ordinary limit, unless the task gives its leader longer. In the background
 * that is `attemptTimeoutMs`. With somebody waiting it is all of Claude's
 * share, when Claude writes a long text; a second, shorter attempt could not
 * finish one either.
 *
 * A backup keeps its ordinary limit, with one exception: in the background, a
 * task that writes a long text gives its backup longer too
 * (`backupAttemptTimeoutMs`), never shorter than the ordinary limit. The
 * task's whole limit (`backgroundMs`) still ends the call.
 */
export function attemptLimitMs(ctx, provider, { feature, waiting }) {
  const def = AI_TASKS[feature];
  const ordinary = providerTimeoutMs(ctx, provider);
  if (!isTaskLeader(def, provider)) {
    return waiting ? ordinary : Math.max(ordinary, def?.backupAttemptTimeoutMs ?? 0);
  }
  if (!waiting) return def.attemptTimeoutMs ?? ordinary;
  return def.leaderShare && provider === 'anthropic' ? Infinity : ordinary;
}
