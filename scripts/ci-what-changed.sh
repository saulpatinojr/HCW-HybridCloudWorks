#!/usr/bin/env bash
# Works out whether a change touched a file one CI job cares about.
#
# The `changes` job of .github/workflows/ci.yml runs this once per filter (a
# filter is a pattern for file paths). Until 2026-12-30 the same shell was
# pasted into each of its eleven detect steps; this file is that shell, once.
#
#   bash scripts/ci-what-changed.sh "<what to say on a match>" "<what to say on no match>"
#
# Read from the environment:
#   FILTER                 the pattern, as `grep -E` reads it (the step's env)
#   BASE_SHA               the commit a pull request or a merge queue entry is
#                          compared with (the step's env)
#   BEFORE_SHA             the commit `main` was on before a push (the job's
#                          env; GitHub calls it `github.event.before`)
#   PREVIOUS_RUN_GREEN     'true' when the CI run on that commit finished
#                          green (the step's env; worked out once for the job
#                          by scripts/ci-previous-run-green.sh, on a push only)
#   WORKFLOW_SELF_TRIGGER  'true' (the default): a change to ci.yml alone is a
#                          reason to run the job. 'false': it is not, and
#                          ci.yml is taken out of the changed list first.
#   GITHUB_EVENT_NAME, GITHUB_OUTPUT, GITHUB_JOB   set by the runner
#
# Writes `relevant=true` or `relevant=false` to $GITHUB_OUTPUT:
# - A pull request and a merge queue entry are compared with BASE_SHA.
# - A push to `main` (a merge) is compared with BEFORE_SHA, so a merge
#   runs the jobs for what it changed, as its pull request did (owner decision
#   2026-12-30). A push that carries several commits is compared as a whole.
#   A push whose earlier commit is missing, all zeros or not a commit id
#   answers yes. So does a push whose earlier commit's CI run is not known to
#   be green (PREVIOUS_RUN_GREEN is anything but 'true'): a job an earlier
#   merge broke must not be skipped by the merges after it.
# - Any other event answers yes: the nightly run (`schedule`) and a run
#   started by hand (`workflow_dispatch`) run every job, which is what catches
#   anything the filters do not know about.
# - A comparison that cannot be made answers yes: running too much is safe,
#   skipping required work is not.
# - A filter grep cannot read fails the step and writes nothing (#1428).
#
# scripts/ci-workflow-steps.test.mjs runs this for every detect step. For a
# pull request and a merge queue entry it also runs the shell the steps held
# before, to show the two answer alike; a push and the nightly run have cases
# of their own there.
set -euo pipefail

on_match="${1:?say what to print when a changed file matches the filter}"
on_no_match="${2:?say what to print when no changed file matches the filter}"

# Which commit to compare with. A pull request and a merge queue entry come
# with theirs in BASE_SHA. A push is compared with the commit `main` was on
# before it, held to a full commit id before git sees it: GitHub sends forty
# zeros when there is no earlier commit, and anything else that is not an id
# is not worth guessing at. And a push is compared at all only when the CI
# run on that earlier commit finished green; otherwise everything runs.
case "${GITHUB_EVENT_NAME}" in
  pull_request | merge_group) ;;
  push)
    BASE_SHA="${BEFORE_SHA:-}"
    if ! [[ "${BASE_SHA}" =~ ^[0-9a-f]{40}([0-9a-f]{24})?$ ]] || [[ "${BASE_SHA}" =~ ^0+$ ]]; then
      echo "relevant=true" >> "$GITHUB_OUTPUT"
      echo "a push with no earlier commit to compare with — running all checks"
      exit 0
    fi
    if [ "${PREVIOUS_RUN_GREEN:-}" != "true" ]; then
      echo "relevant=true" >> "$GITHUB_OUTPUT"
      echo "the CI run on the commit before this push is not known to be green — running all checks"
      exit 0
    fi
    ;;
  *)
    echo "relevant=true" >> "$GITHUB_OUTPUT"
    echo "non-pull_request event — running all checks"
    exit 0
    ;;
esac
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
