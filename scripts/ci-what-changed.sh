#!/usr/bin/env bash
# Works out whether a pull request changed a file one CI job cares about.
#
# The `changes` job of .github/workflows/ci.yml runs this once per filter (a
# filter is a pattern for file paths). Until 2026-12-30 the same shell was
# pasted into each of its eleven detect steps; this file is that shell, once.
#
#   bash scripts/ci-what-changed.sh "<what to say on a match>" "<what to say on no match>"
#
# Read from the environment:
#   FILTER                 the pattern, as `grep -E` reads it (the step's env)
#   BASE_SHA               the commit to compare with (the step's env)
#   WORKFLOW_SELF_TRIGGER  'true' (the default): a change to ci.yml alone is a
#                          reason to run the job. 'false': it is not, and
#                          ci.yml is taken out of the changed list first.
#   GITHUB_EVENT_NAME, GITHUB_OUTPUT, GITHUB_JOB   set by the runner
#
# Writes `relevant=true` or `relevant=false` to $GITHUB_OUTPUT:
# - A pull request and a merge queue entry are compared with BASE_SHA.
# - Any other event (a push to `main`) answers yes.
# - A comparison that cannot be made answers yes: running too much is safe,
#   skipping required work is not.
# - A filter grep cannot read fails the step and writes nothing (#1428).
#
# scripts/ci-workflow-steps.test.mjs runs this for every detect step, and
# beside the shell the steps held before, to show the two answer alike.
set -euo pipefail

on_match="${1:?say what to print when a changed file matches the filter}"
on_no_match="${2:?say what to print when no changed file matches the filter}"

if [ "${GITHUB_EVENT_NAME}" != "pull_request" ] && [ "${GITHUB_EVENT_NAME}" != "merge_group" ]; then
  echo "relevant=true" >> "$GITHUB_OUTPUT"
  echo "non-pull_request event — running all checks"
  exit 0
fi
# Capture the diff first: `set -e` is inert inside an `if` condition, so a
# failed diff (an unfetchable base sha) would read as "no changes" and
# silently skip required work. A diff that cannot be computed fails toward
# running everything.
changed="$(git diff --name-only --no-renames "${BASE_SHA}" HEAD)" || {
  echo "relevant=true" >> "$GITHUB_OUTPUT"
  echo "could not compute the diff — running all checks rather than guessing"
  exit 0
}
# Unless this job wants a workflow-only change, ci.yml is taken out of the
# list before the filter reads it.
if [ "${WORKFLOW_SELF_TRIGGER:-true}" != "true" ]; then
  changed="$(sed '\#^\.github/workflows/ci\.yml$#d' <<<"$changed")"
fi
# grep's answer is kept, not tested in an `if`. grep -E answers 0 when a
# changed file matches, 1 when none does, and 2 or more when it could not
# read the filter (an unclosed parenthesis, say). `if grep …` takes every
# answer other than 0 as "no", so a broken filter would switch the job off
# while the pull request looked green (#1428). The filter goes in brackets so
# that a stray backslash at its end cannot join onto the `|` that adds ci.yml.
status=0
grep -qE "(${FILTER})"'|^\.github/workflows/ci\.yml$' <<<"$changed" || status=$?
if [ "${status}" -eq 0 ]; then
  echo "relevant=true" >> "$GITHUB_OUTPUT"
  echo "${on_match}"
elif [ "${status}" -eq 1 ]; then
  echo "relevant=false" >> "$GITHUB_OUTPUT"
  echo "${on_no_match}"
else
  echo "::error file=.github/workflows/ci.yml,title=Path filter could not be read::grep -E could not read the path filter of job ${GITHUB_JOB} (exit status ${status}), so the job cannot tell whether it is needed. The filter: ${FILTER}"
  exit 1
fi
