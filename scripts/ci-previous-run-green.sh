#!/usr/bin/env bash
# Did the CI run on the commit before this push finish green?
#
# The `changes` job of .github/workflows/ci.yml runs this once, on a push to
# `main` (a merge) only, before its eleven detect steps. A merge runs only the
# jobs for what it changed (scripts/ci-what-changed.sh), and that is safe only
# while the run before it was green: if an earlier merge broke a job and this
# merge changed none of that job's files, this merge's run would skip the job
# and end green on top of broken code. So a merge gets the short run only when
# this answers yes. Otherwise every job runs, and stays running on each merge
# after it until `main` is green again. A green run on a commit therefore
# means every job is green back to the last run that ran everything, which is
# what the server deploy's check (scripts/ci-green-for-commit.mjs) relies on.
#
#   bash scripts/ci-previous-run-green.sh
#
# Read from the environment:
#   BEFORE_SHA         the commit `main` was on before the push (the job's env)
#   GH_TOKEN           a token that may read workflow runs (`actions: read`);
#                      the step has it on a push and on no other event
#   GITHUB_REPOSITORY, GITHUB_OUTPUT   set by the runner
#   LOOKUP_SECONDS     how long to wait for GitHub (default 20)
#
# Writes `green=true` or `green=false` to $GITHUB_OUTPUT and one line saying
# why. It answers yes only when the newest CI run a push started for that
# exact commit is finished and successful. Everything else is no: a run that
# failed, was cancelled, is still going or is waiting; no run at all; no
# token; a request that failed or took too long; an answer it cannot read.
# No is the safe answer (it means more work, never less), so this never fails
# the step: `set -e` is left off on purpose and every path ends in `answer`.
#
# A run that was run again has one entry, with the result of its latest
# attempt. The earlier run may itself have been a short run: that is fine,
# because it was only allowed to be short while the run before it was green.
#
# scripts/ci-workflow-steps.test.mjs runs this with a stand-in `gh`.
set -uo pipefail

answer() {
  echo "green=$1" >> "$GITHUB_OUTPUT"
  echo "$2"
  exit 0
}

sha="${BEFORE_SHA:-}"
if ! [[ "${sha}" =~ ^[0-9a-f]{40}([0-9a-f]{24})?$ ]] || [[ "${sha}" =~ ^0+$ ]]; then
  answer false "this push names no earlier commit, so there is no earlier CI run to read — every check runs"
fi
if ! [[ "${GITHUB_REPOSITORY:-}" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]]; then
  answer false "the repository's name could not be read, so the earlier CI run cannot be looked up — every check runs"
fi
if [ -z "${GH_TOKEN:-}" ]; then
  answer false "there is no token to read the earlier CI run with — every check runs"
fi

short="${sha:0:8}"
# The same request the server deploy's check makes: the runs of ci.yml that a
# push to main started for this one commit. `timeout` ends a call that hangs.
runs="$(timeout "${LOOKUP_SECONDS:-20}" gh api -H 'X-GitHub-Api-Version: 2022-11-28' \
  "repos/${GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs?head_sha=${sha}&event=push&branch=main&per_page=20" 2> /dev/null)" \
  || answer false "the CI run on ${short}, the commit before this push, could not be read from GitHub — every check runs"

# The newest of them, held to the commit, the event and the branch again here,
# so a filter GitHub ignored cannot let another run stand in. Empty when there
# is none; jq fails when the answer is not a list of runs.
state="$(jq -r --arg sha "${sha}" '
  [.workflow_runs[] | select(.head_sha == $sha and .event == "push" and .head_branch == "main")]
  | sort_by(.created_at // "", .run_number // 0) | last
  | if . == null then "" else "\(.status // "unknown") \(.conclusion // "none")" end' <<< "${runs}" 2> /dev/null)" \
  || answer false "GitHub's answer about the CI run on ${short} could not be read — every check runs"

case "${state}" in
  "completed success")
    answer true "the CI run on ${short}, the commit before this push, finished green — this push runs the checks for what it changed"
    ;;
  "")
    answer false "no CI run is listed for ${short}, the commit before this push — every check runs"
    ;;
  *)
    answer false "the CI run on ${short}, the commit before this push, is \"${state}\", not finished green — every check runs"
    ;;
esac
