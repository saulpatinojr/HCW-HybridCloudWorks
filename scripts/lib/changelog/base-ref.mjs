/**
 * The commit a pull request is compared with, for the checks that ask "what did this pull request change?".
 *
 * On a pull request GitHub checks out a commit of its own making: the branch joined with the base branch
 * as it stood when the checks started (a "test merge", a commit with two parents). The event that started
 * the run also names a base commit (`pull_request.base.sha`), but that value can be older than the commit
 * the test merge was built on: it is written when the pull request is opened or pushed to, and `main` may
 * have moved since. Comparing with it then counts other people's merges as this pull request's changes,
 * and "Re-run jobs" repeats the mistake because a re-run is given the same event. This was seen in this
 * repository: a policy run checked out a merge onto one commit while the event named the commit before.
 *
 * So a check asks for `--base test-merge`, and this gives it the first parent of the commit that is checked
 * out, which is exactly what the test merge was built on. It refuses when that commit is not a merge of two,
 * because the answer would then be the wrong commit with nothing to show for it.
 */

/** What a workflow passes as `--base` on a pull request. */
export const TEST_MERGE = 'test-merge';

/** `base` as a commit: itself, or for `test-merge` the first parent of HEAD. `git` runs git and returns its output. */
export function resolveBase(base, git) {
  if (base !== TEST_MERGE) return base;
  const parents = git('rev-list', '--parents', '-n', '1', 'HEAD').trim().split(/\s+/).slice(1);
  if (parents.length !== 2) {
    throw new Error(
      `--base ${TEST_MERGE} needs the checked-out commit to be GitHub's test merge of a pull request (a commit with two parents); this one has ${parents.length}.`
    );
  }
  return parents[0];
}
