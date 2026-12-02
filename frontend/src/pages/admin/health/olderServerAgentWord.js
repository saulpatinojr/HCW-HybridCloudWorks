/**
 * TEMPORARY (#2053). Delete this file and its test, and the `settle` line on
 * the Content agent check (probeGroups/platform.js), once a server deploy
 * contains the Content agent verdict change of #2053: that is, once a run of
 * the deploy-functions.yml workflow has succeeded on a commit that has
 * `refusedOr` in functions/src/lib/health/pulse-agent-checks.js.
 *
 * Why it exists. A merge deploys the website by itself; the server is
 * deployed later, by the owner. Until then the server's health pulse (the job
 * that re-checks every five minutes and stores its result) still runs the old
 * rule, and stores the word Healthy for a key that was never made, or was
 * revoked (switched off for good) and is not being called. The Checks tab
 * shows the newer of the page's own result and the stored one, so without
 * this the Content agent check would read Unknown when the page opens and
 * flip to Healthy at the pulse's next run.
 *
 * What it does. It reads the stored result's own sentence. The older server
 * and the new one write the same sentences; only the word beside two of them
 * changed. So a result that says Healthy next to "has no key yet" or "key is
 * revoked" is the older server's, and is shown as Unknown, the word the rule
 * gives it now (contentAgentVerdict in digestVerdicts.js). Nothing else is
 * touched: not a Healthy for a key in use, and never a Degraded.
 *
 * It goes by the sentence and not by the key in the page's own snapshot,
 * because that snapshot can be older than the stored result (the key may have
 * been revoked, or made again, since the page read it) or missing (while it
 * loads), and the word shown must fit the sentence shown beside it.
 */

/** The two sentences the rule now gives Unknown: no key yet, and a revoked key. */
const KEY_CANNOT_BE_USED = / has no key yet: nothing can call as it\.$|'s key is revoked, /;

/**
 * A resolved result for the Content agent check, with the older server's
 * Healthy for a key that cannot be used shown as Unknown. Any other result is
 * returned as it is.
 */
export function withoutOlderServerHealthy(result) {
  const olderServers =
    result?.status === 'healthy' && KEY_CANNOT_BE_USED.test(result.summary ?? '');
  return olderServers ? { ...result, status: 'unknown' } : result;
}
