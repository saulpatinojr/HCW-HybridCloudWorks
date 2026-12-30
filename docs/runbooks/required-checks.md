# Required checks and the `main` ruleset

**Audience:** whoever edits `.github/workflows/ci.yml`, renames a CI job, or
updates the repository's merge rules.
**Source of truth for the list:** `scripts/ruleset-contexts.test.mjs`.
**History:** [#1545](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1545)
and [ADR 0026](../decisions/0026-required-checks-filter-inside-the-job.md).

## What the ruleset is

The `Default` ruleset (id 20680114,
[settings page](https://github.com/saulpatinojr/HCW-HybridCloudWorks/rules/20680114))
is the repository's set of merge rules for `main`. One of its rules,
`required_status_checks`, names the checks that must be green before a pull
request can merge. Until 2026-12-15 it was also "strict" (the pull request's
head had to be up to date with `main`); that is now off, see the last section.
A "check" here is the name of a workflow job, as it
appears in the pull request's checks list.

## The required list

Five checks. `gate` stands for everything in `ci.yml`; the other four are
jobs of workflows that are still separate.

| Check | Workflow | What it covers |
|---|---|---|
| `gate` | `ci.yml` | Every CI job: the verify matrix (frontend, functions, scripts, vps-agent, edge; only the rows whose files changed exist, see "The verify matrix is built from the path filter" below), the frontend unit suite's two shards (`frontend-unit`) and their merge (`frontend-unit-merge`), the browser suites' two shards (`e2e`), the lab-host lint, the lab-host role tests, the Coder template checks, the Python harness, the complexity delta and (on `main`, when both coverage reports were made) the coverage upload. `gate` waits for all of them and fails if any failed or was cancelled; a job skipped because the change did not touch its files is fine (a shard of a skipped suite, and the merge after skipped shards, count as skipped too). See "The two slow suites run as shards" below. |
| `Validate root and documentation policy` | `repository-policy.yml` | Repository layout, the redaction gate, PowerShell syntax, the Pester tests, and that nothing credits anyone but the owner. |
| `dependency-review` | `dependency-review.yml` | New dependencies with known vulnerabilities or disallowed licences. |
| `fmt, validate, tflint` | `iac-validate.yml` | Terraform formatting, validation and TFLint for `infra/` and `infra-lab/`. |
| `Trivy IaC misconfiguration scan` | `iac-validate.yml` | Trivy's misconfiguration scan of the same two roots. |

What left the list with #1545: the ten single CI job names (`frontend`,
`functions (azure)`, `scripts (operations)`, `vps-agent`, `harness (python)`,
`ansible-lint (lab-host)`, `coder (lab-host)`, `e2e (playwright)` and the
former Coverage and Complexity Delta workflows' jobs, which are now CI jobs
under `gate`), and the three CodeQL contexts (`Analyze javascript-typescript`,
`Analyze actions`, `Analyze python`). The owner applied the list on
2026-11-04 (14:11 UTC, read back from the API), and the second pull request of
#1545 then moved CodeQL off pull requests. The owner turned it back on for
pull requests on 2026-11-24, without putting it back on this list; see
"CodeQL runs on pull requests again, as an advisory check" below.

## CodeQL runs on pull requests again, as an advisory check (2026-11-24)

CodeQL is GitHub's code scanning: it reads the code and reports patterns
that are often security bugs. Its workflow is
[`codeql.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.github/workflows/codeql.yml),
with one job per language: `Analyze javascript-typescript`, `Analyze actions`
(the workflow files) and `Analyze python`.

**Owner decision 2026-11-24** ("turn it back on, with the skip",
[#1545](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1545)):
the workflow runs on every pull request to `main` again, as well as on every
push to `main` and every Monday. It is **not** a required check: the list at
the top of this page is unchanged, and
`scripts/codeql-workflow.test.mjs` fails if an `Analyze …` name is added to
it.

The history in three lines. Until 2026-11-04 the three `Analyze …` contexts
were required, so every pull request waited for them. From 2026-11-04 to
2026-11-24 the workflow did not run on pull requests at all, and a finding
was seen only on `main`, after the merge. Now it runs on pull requests but
nothing waits for it.

**Owner decision 2026-12-30** ("code scanning for changed languages on merge
plus the weekly full scan"): a push to `main`, which is what every merge is,
now analyses only the languages the merge changed, by the same rule a pull
request uses. The Monday run still analyses all three in full. See "What a
merge pays" below.

### What a pull request pays

Each of the three jobs checks out the repository and looks at the files the
pull request changes (the step "Detect language changes"). If none of them
belongs to the job's language, the two CodeQL steps are skipped and the job
ends green in well under a minute, most of it the checkout. If one does, that
language is analysed, which takes two to five minutes (JavaScript is the
slowest). The three jobs run side by side, so a pull request that touches
all three languages waits about five minutes for the slowest, not the sum.

| The pull request changes | What runs |
|---|---|
| Only documentation, JSON, Terraform or other files no language reads | Nothing is analysed; three short green jobs |
| JavaScript, TypeScript, HTML or Vue files | `Analyze javascript-typescript` |
| A workflow file, or a local action's files | `Analyze actions` |
| Python files | `Analyze python` |
| `codeql.yml` itself, or anything in `.github/codeql/` | All three, so a change to the scan tests itself |
| Only files under `.claude/` or `.agents/` | Nothing: the CodeQL settings file tells CodeQL not to read those folders |

### What a merge pays (owner decision 2026-12-30)

A push to `main` runs the same three jobs and the same step. It looks at the
files that differ between the commit `main` was at before the push and the
commit it is at now, so a push that carries several commits is compared as a
whole, and the table above applies to a merge as it does to a pull request. A
merge that changes only Python analyses only Python; a merge that changes only
documentation analyses nothing and ends in three short green jobs.

Until then every merge analysed all three languages again, a few minutes
after the pull request had analysed the changed ones. The workflow audit of
2026-12-30 measured about 8.6 job minutes for a merge run against 3.5 for a
pull request run, over about 450 merges in 30 days, and put the avoidable
part at about 2,300 job minutes a month. That is an estimate from sampled
runs, and it is time, not a bill: the repository is public.

When the step cannot tell what a push changed, it analyses: a push that names
no earlier commit, or a comparison git cannot make, analyses all three
languages. The Monday run never looks at the changed files at all; it
analyses every language in full, as before.

**A newer merge does not cancel the run on `main`.** Each run looks only at
its own push, so a run that was cancelled would leave its language
unanalysed on `main` until the next merge that changes it, or Monday. For
that reason a push to `main` has a concurrency group of its own, named after
its commit, the same rule `ci.yml` uses (see the last section of this page):
a later merge neither cancels it nor takes its place in a queue. If a run on
`main` fails, or is cancelled by hand or by GitHub, first read the log of
each later run on `main` for the same language. Re-run the failed run
(**Re-run all jobs** on that run; a re-run keeps its own before and after
commits) only when none of them says it analysed that language. If a later
run did analyse it, leave the old run alone: that later analysis already
covers the older commit's code, and a re-run now would upload the older
commit's analysis last.

**What to look at after this change merges.** Take the first pull request
that changes a language the newest commit on `main` did not analyse (for
example a Python change opened after a documentation-only merge). Its code
scanning roll-up, the `CodeQL` line among the checks, should read "No new
alerts" or list alerts. It may also carry the "configurations not found"
warning for languages the pull request skipped, as it always has. If it says
"Analysis not found" instead, code scanning could not find an analysis on
`main` to compare with, and this change should be undone: revert the two
commits that made it ("Code scanning: a merge analyses the languages it
changed" and "Code scanning: a later merge does not cancel the run on
main"), newest first, in one pull request.

### What a skip looks like, and why it is safe

- **The job is green, and its log says "no … change — skipping the
  analysis".** The job itself always runs, so a pull request never shows a
  missing or failed check because of a skip.
- **A skipped language uploads nothing.** That matters: an empty result
  would tell code scanning the language has no findings and close its open
  alerts for the pull request. With nothing uploaded, the alerts stay as
  they are. The same holds on `main`: code scanning keeps a separate list of
  analyses for each branch, tool and category (here one category per
  language), and a language with no new analysis keeps the alerts its last
  analysis left. GitHub Docs describes the cost of that as alert statuses
  that "may become out-of-date for infrequent or stale configurations"
  ([Resolving code scanning alerts](https://docs.github.com/en/code-security/how-tos/manage-security-alerts/manage-code-scanning-alerts/resolve-alerts),
  "Removing stale configurations and alerts from a branch"; the three-part
  key is on the
  [REST API page for code scanning](https://docs.github.com/en/rest/code-scanning/code-scanning),
  under "Delete a code scanning analysis from a repository"). Here a
  language is out of date for a week at most, and only for what the skip
  does not see (next paragraph but one).
- **GitHub's own "CodeQL" line may show a warning.** When some languages ran
  and others skipped, code scanning's roll-up check (named `CodeQL`, also not
  required) says it "cannot determine the alerts introduced by this pull
  request, because N configurations present on refs/heads/main were not
  found". That is the skip, not a broken scan
  ([ADR 0026](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/decisions/0026-required-checks-filter-inside-the-job.md)
  has the history). When every language skips, that line does not appear at
  all.
- **A filter that cannot be read fails the job red**, it does not skip
  quietly, and a diff that cannot be computed analyses everything.

What the skip does not see: JavaScript analysis also reads JSON and YAML
files for a few configuration queries, and those file types do not count as
"JavaScript changed" here (nearly every pull request would). A finding of
that kind is caught by the Monday run, or sooner by the next pull request or
merge that changes a JavaScript file. Until 2026-12-30 the run on `main`
after each merge caught it within minutes; waiting up to a week for this
small group of findings is the cost of that day's decision.

**An accepted risk: two merges close together may upload out of order.**
Every merged commit now has a run of its own, so when two merges change the
same language within a few minutes, the older commit's analysis can finish
and upload after the newer one's. GitHub Docs does not say whether the time
of the upload or the order of the commits decides which analysis the alert
list for `main` shows (not found on the pages read on 2026-12-30). If the
time of the upload decides, the list for that language describes the older
commit until the next merge that changes the language, or the Monday run,
which analyses everything and puts it right. To check, list the newest
analyses on `main` and compare their order with the order of the commits
(bash):

```bash
gh api "repos/saulpatinojr/HCW-HybridCloudWorks/code-scanning/analyses?ref=refs/heads/main&per_page=10" --jq '.[] | "\(.created_at) \(.commit_sha[0:8]) \(.category)"'
```

The newest line for each `/language:…` category should carry the newest
commit that changed that language. Queueing the runs so they cannot overlap
was left out on purpose: it would make each merge wait for the one before
it.

### Advisory, not required: what that means for a merge

- **A red `Analyze …` job or `CodeQL` line does not grey out the merge
  button.** GitHub will let the pull request merge. The rule that it is read
  first is ours, in
  [`.claude/CLAUDE.md`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.claude/CLAUDE.md)
  ("Code scanning's alerts are read on the pull request before the merge"):
  the session that owns the pull request reads the three `Analyze` jobs on
  the head commit and code scanning's review comments before it merges, and
  fixes what they report.
- **A finding still arrives as a review comment, and that does block.**
  Code scanning posts each new alert as a comment on the line, and the
  ruleset requires every review conversation to be resolved. So an alert on
  a pull request holds the merge until the code is fixed (the thread closes
  on the next analysis) or the alert is dismissed.
- **An alert that is right but intended is still dismissed by the owner**,
  not by a session and not by rewriting the code to slip past the query
  (`.claude/CLAUDE.md`, "A code scanning alert is fixed in code, or
  dismissed by the owner"). The owner picks the reason on the alert's page
  under
  [code scanning](https://github.com/saulpatinojr/HCW-HybridCloudWorks/security/code-scanning).
- **Pull requests from Dependabot or a fork** get a read-only token. The
  upload still works, because code scanning accepts results from a run that a
  pull request started
  ([GitHub Docs](https://docs.github.com/en/code-security/reference/code-scanning/troubleshoot-analysis-errors/resource-not-accessible)).
  Not seen here for a fork, since nobody has opened one.

### What does not change

- Every language is analysed in full every Monday. The weekly run is what
  finds a newly published query's matches in code nobody touched. (Until
  2026-12-30 every merge to `main` did the same; a merge now analyses the
  languages it changed.)
- After a merge, the session that merged still looks at
  [code scanning](https://github.com/saulpatinojr/HCW-HybridCloudWorks/security/code-scanning)
  once the push run is green (a cloud session cannot read that list and hands
  the owner the page). The pull request run and the run on `main` each cover
  the languages that were changed; a green `Analyze` job on either means
  "analysed" or "skipped", and its log says which.
- Runs do not cancel each other across pull requests or between a pull
  request and `main`: each pull request has its own queue, and each commit
  on `main` has its own. A new push to the same pull request cancels that
  pull request's older run; nothing cancels a run on `main`.

### To change it

- **Off pull requests again:** remove the `pull_request:` trigger from
  `codeql.yml`. The detect step can stay; it answers "analyse everything" on
  any run that is neither a pull request nor a push.
- **Every language on every merge again:** in the step "Detect language
  changes" of `codeql.yml`, take out the `if` branch for `push`, so a push
  falls through to "analysing every language in full", and put back the
  tests in `scripts/iac-workflow-steps.test.mjs` and
  `scripts/codeql-workflow.test.mjs` that held that. Reverting the commit
  that made the change does all of it.
- **Required again:** that is the owner's ruleset change, and it brings back
  the wait on every pull request. The skip keeps it safe (the job always
  reports), but update `scripts/ruleset-contexts.test.mjs` and
  `scripts/codeql-workflow.test.mjs` in the same pull request, since both
  hold the list as it is today.

## Why `gate` is safe, and why it reads each result itself

GitHub counts a job that was skipped by its own `if:` as a passing check: the
table on
[Troubleshooting required status checks](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks)
(read 2026-11-04) says "A job is skipped by a conditional: the job reports
Success", and lists `success`, `skipped` and `neutral` as the successful
statuses. That is what lets the `e2e`, `ansible-lint`, `coder-template` and
`harness` jobs skip outright on a change that does not touch their files.

The same page warns about the other side: a job that is skipped because a job
it depends on failed "may not block merging". A gate that relied on GitHub's
default (`gate` is skipped when a needed job fails) would therefore count as
passing on exactly the failure it exists to catch. So `gate` runs with
`if: ${{ !cancelled() }}`, which keeps it running whatever happened above it,
and its one step reads the `needs` context (the result of every job it names:
`success`, `failure`, `cancelled` or `skipped`, per
[Contexts reference](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts))
and fails on any `failure` or `cancelled`.

What still must not happen: a `paths:` filter on the `pull_request` trigger of
`ci.yml`. A workflow that never ran posts nothing, and the same page says
those checks "stay in a Pending state and block merging". The filtering lives
inside the workflow (ADR 0026).

## Applying the list to the ruleset (cut-over for #1545)

Order matters. The pull request that adds `gate` must merge under the old
list, so the old fifteen job names are all still declared in the workflows;
then the ruleset is updated; then follow-ups may rename or remove jobs. A
pull request opened in the minutes between the merge and the update is fine
either way: the old names are posted (as "skipped" when not needed), and
skipped counts as passing.

1. Confirm the `gate` job exists on `main`:
   [ci.yml on main](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.github/workflows/ci.yml)
   ends with a job whose `name:` is `gate`. If it does not, stop: the pull
   request for #1545 has not merged.
2. Build the payload from the ruleset as it is **now**, not from a copy in
   this page: the API replaces the whole ruleset with what it is sent, so a
   rule added since this page was written (a new merge protection, say)
   would be lost if a saved copy were sent. The line below reads the live
   ruleset, keeps every rule as it is, and swaps only the
   `required_status_checks` list for the five above. These are session
   commands (the cut-over is a session's step, not the owner's), so they are
   bash, for Git Bash, one line each.

   The line below is bash:

   ```bash
   gh api repos/saulpatinojr/HCW-HybridCloudWorks/rulesets/20680114 --jq '{name, target, enforcement, bypass_actors, conditions, rules: [.rules[] | if .type == "required_status_checks" then .parameters.required_status_checks = [{context: "gate", integration_id: 15368}, {context: "Validate root and documentation policy", integration_id: 15368}, {context: "dependency-review", integration_id: 15368}, {context: "fmt, validate, tflint", integration_id: 15368}, {context: "Trivy IaC misconfiguration scan", integration_id: 15368}] else . end]}' > "$HOME/ruleset-1545.json"
   ```

   `integration_id` 15368 is GitHub Actions, the app that posts every one of
   these checks; it is the value the API returned for every context in the
   old list. Then read the file once before sending it: it should hold the
   four rules read on 2026-11-04 (`deletion`, `non_fast_forward`,
   `pull_request` with `required_review_thread_resolution: true` and
   `required_approving_review_count: 0`, and `required_status_checks` with
   `strict_required_status_checks_policy: true`), plus any rule added since,
   and the five contexts. If a rule you did not expect is there, stop and
   find out why before going on; the payload keeps it either way.
3. Apply it. The line below is bash:

   ```bash
   gh api -X PUT repos/saulpatinojr/HCW-HybridCloudWorks/rulesets/20680114 --input "$HOME/ruleset-1545.json" --jq '.updated_at'
   ```

   A successful call prints the new `updated_at` time. An HTTP 422 names the
   field it did not accept; an HTTP 404 means the token cannot administer the
   repository (the owner's own `gh auth login` can). The endpoint is
   documented on
   [REST API endpoints for rules](https://docs.github.com/en/rest/repos/rules?apiVersion=2022-11-28)
   ("Update a repository ruleset").
4. Read it back and compare with the table above. The line below is bash:

   ```bash
   gh api repos/saulpatinojr/HCW-HybridCloudWorks/rulesets/20680114 --jq '.rules[] | select(.type=="required_status_checks") | .parameters.required_status_checks[].context'
   ```

   Expected: the five names, one per line, and nothing else.
5. Open a pull request's checks list, for example
   <https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1549/checks> (the
   pull request that made this change): it should show `gate` among the
   required checks and the old single job names as plain (not required)
   checks. Then edit `.claude/CLAUDE.md`'s ruleset bullet to drop the "takes
   effect when the ruleset is updated" wording, and record the date here.

   **Done 2026-11-04.** A session's `PUT` was refused by its safety check as
   a CI bypass, so the owner applied the payload; the read-back at 14:11 UTC
   showed the five contexts and `strict_required_status_checks_policy:
   true`, and the CLAUDE.md wording was dropped in the second pull request
   of #1545.

**Rollback:** build the payload the same way (step 2, from the live ruleset)
with the twelve old contexts that are still job names on pull requests (the
ten single CI job names `frontend`, `functions (azure)`, `scripts
(operations)`, `vps-agent`, `harness (python)`, `ansible-lint (lab-host)`,
`coder (lab-host)`, `e2e (playwright)`, plus `Validate root and documentation
policy`, `dependency-review`, `fmt, validate, tflint` and `Trivy IaC
misconfiguration scan`) in place of the five, and send the same `PUT`. The
three CodeQL `Analyze …` contexts could go back on the list too, now that
`codeql.yml` runs on pull requests again (owner decision 2026-11-24), but
the owner chose to keep them advisory; a required context no workflow posts
blocks every merge, so they must come off again first if the pull-request
trigger is ever removed.

## Renaming a CI job after the cut-over

A job inside `ci.yml` can be renamed, added or removed freely: `gate` is the
only CI context the ruleset names, and `scripts/ci-workflow-steps.test.mjs`
checks that `gate` needs every other job. Renaming one of the other four
required jobs, or `gate` itself, still needs the ruleset edited in the same
change, as before.

## The verify matrix is built from the path filter (2026-11-04)

The `verify` job is a matrix (one job run per row) of five rows: `frontend`,
`functions (azure)`, `scripts (operations)`, `vps-agent` and
`edge (availability probe)`. Until the third pull request of #1545 every row
started a runner on every pull request and, when its files had not changed,
exited after 8 to 13 seconds, because a matrix row cannot carry an `if:` of
its own (measured on the docs-only
[#1555](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1555),
[run 41889186903](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/runs/41889186903)).

Now the `changes` job decides each row's filter, in one detect step per row
(the comments above each step are the reasons for the paths in its filter),
and its last step, "Build the verify matrix", writes the matrix as JSON: the
rows whose files changed, in the matrix's own shape. The `verify` job reads
it with `matrix: ${{ fromJSON(needs.changes.outputs.verify) }}`, so a row
whose files did not change is never created and starts no runner. How that
works is on
[Running variations of jobs in a workflow, "Using an output to define two matrices"](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/run-job-variations#using-an-output-to-define-two-matrices)
(GitHub Docs, read 2026-11-04). The rows themselves (folder, Node line, commands) are the
`ROWS` list in that step, written as YAML so that
`scripts/version-floors.json` can still hold the functions row to its own Node.js line;
`yq` (on the runner image) turns the list into JSON and `jq` picks the rows.

Two things to know when editing it:

- **The `scripts (operations)` row is always in the matrix** (`always: true`
  in `ROWS`). Three of its steps run on every pull request whatever changed
  (the OIDC subjects check, the former-owner URL check and the path-filter
  guard, #1001, #1009, #1428), so the row exists even on a docs-only change,
  with `relevant=false`, and runs only those guards. Because of it the
  matrix is never empty, which is why `verify` has no `if:` of its own.
- **The row's answer travels as `matrix.relevant`.** The row's lint, build
  and test steps run when it is `'true'`; a row other than scripts is only
  ever created with `'true'`. On a push to `main` the rows are chosen the
  same way, from what the push changed (since 2026-12-30; see "A merge runs
  the jobs for what it changed" below). On the nightly run every row is
  created and relevant.

Every detect step runs one script,
[`scripts/ci-what-changed.sh`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/ci-what-changed.sh),
since 2026-12-30 (until then the same shell was pasted into each of the
eleven steps). A step gives it three settings in its `env:` block: `FILTER`
(the pattern for the paths the job cares about), `BASE_SHA` (the commit a
pull request is compared with) and `WORKFLOW_SELF_TRIGGER` (whether a change
to `ci.yml` alone counts). For a push the script compares with `BEFORE_SHA`,
the commit `main` was on before the push, which the `changes` job sets once
for all eleven steps. The script writes `relevant=true` or `relevant=false` for the later
steps. Its two arguments are only the sentences the step prints in its log.
To change which files run a job, edit that step's `FILTER`; to change how the
question is answered, edit the script, once.

`scripts/ci-workflow-steps.test.mjs` runs the eleven detect steps and the build
step with bash (where `jq` and `yq` exist; always on GitHub Actions) and
checks the matrix for a docs-only change (the scripts row alone), a frontend
change, a push and the nightly run, against the same answer worked out in JavaScript
(`verifyMatrix` in `scripts/lib/ci-filters.mjs`). `scripts/ci-filters.test.mjs`
still checks that every row's filter lists every file its tests read.

## The two slow suites run as shards (2026-11-04)

A shard is one part of a test suite, run on its own runner at the same time
as the other parts, so the suite finishes in a fraction of the time. The
measurement that asked for it is on
[#1545](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1545#issuecomment-6640623195):
on the frontend-only
[#1557](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1557)
([run 41900589838](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/runs/41900589838))
the `frontend` row took 280 s, 192 s of it the vitest run with coverage and
43 s the lint, and `e2e (playwright)` took 247 s, 195 s of it the browser
suites, so the pull request reached all-green 302 s after the push against a
target of under 240 s. No placeholder job was left; the two real suites set
the time. Since the fourth pull request of #1545 each runs as two shards:

- **The frontend unit suite** left the `frontend` row (which keeps lint,
  format, route validation and the build) for the `frontend-unit` job, a
  matrix of two shards. Each shard runs `npm run test:shard -- --shard=N/2`
  (`frontend/package.json`): vitest splits the test files in two, the shard
  collects coverage for its half and writes a blob report (one file holding
  its results and its coverage) under `frontend/.vitest/blob/`, which the
  job keeps as an artifact. The shard checks no coverage threshold: half a
  suite is always under the ratchet (shard 1 of 2 measured 48% of lines
  against the 75.5% threshold), and vitest checks a shard's coverage like
  any other run's, so the script sets every threshold to 0 for that run.
  The `frontend-unit-merge` job then downloads both blobs and runs
  `npm run test:merge` (`vitest run --merge-reports --coverage`), which
  reports as if the suite had run once and checks the thresholds in
  `frontend/vitest.config.js` on the whole suite; after a merge to `main`
  its `coverage/lcov.info` is what `coverage (qlty)` uploads. The merge job
  has no `if:` of its own: when the shards were skipped it is skipped with
  them, and when a shard failed it is skipped and `gate` fails on the shard.
  Vitest's own description is on
  [Improving Performance, "Sharding"](https://vitest.dev/guide/improving-performance.html#sharding)
  and [Reporters, "Blob Reporter"](https://vitest.dev/guide/reporters.html#blob-reporter)
  (read 2026-11-04).
- **The browser suites** run as two Playwright shards of the `e2e` job
  (`--shard=N/2`), each with its own build and preview server and its own
  report kept on failure (`playwright-report-shard-N`). Nothing merges the
  two reports: a failed shard's report names the test that failed.

`scripts/ci-workflow-steps.test.mjs` holds the shape: two shards each, the
shard and merge commands, the frontend row without a `test:` line, the
artifact names and `gate` needing every job.

## Merge queue: evaluated, not adopted (2026-11-04)

The strict rule means every merge to `main` makes every other open pull
request "behind", and an "Update branch" re-runs its checks. A merge queue is
GitHub's answer to that: it "provides the same benefits as the Require
branches to be up to date before merging branch protection", by building the
merged result on a temporary branch and running the checks there once, so
authors do not update their branch by hand
([Managing a merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue),
read 2026-11-04).

Recommendation: **not yet**, for three reasons, each from that page.

1. Every workflow that posts a required check must also listen for the
   `merge_group` event, or "the required check is never reported and the
   merge fails". That is five required checks across four workflow files to change in one step, with the
   ruleset.
2. A merge is then an "add to queue", not a merge. The repository's review
   loop (a reviewer's verdict on the current head, the three-round cap,
   sessions merging their own pull requests) is written around the merge
   button; it would need rewriting for a queue.
3. The page does not say which plans or repository visibilities offer merge
   queues; that was not verified for this public repository on its plan.

What #1545 does instead removes most of the cost the queue would address: a
docs-only re-run after "Update branch" is now the `changes` job, the
scripts row of the verify matrix (the other four rows are not created, see
the section above), the policy and dependency checks, and `gate`. If
the re-run storm is still a problem after the measurements the issue asks
for, the queue is the next step, and this section is where to record it.

### Update, 2026-12-15: the workflows are ready for a queue

Reason 1 above is done. The four workflows that report the five required
checks (`ci.yml`, `repository-policy.yml`, `dependency-review.yml` and
`iac-validate.yml`) now also run on the `merge_group` event, and treat a queue
entry like a pull request: they compare with the commit the entry was built
on. A queue entry with other entries ahead of it is compared with the start
of the queue, so it may run more jobs than its pull request did, never fewer:
a job is skipped only when none of the queued changes touch its files. Only the
coverage upload stays push-only, and `gate` counts a skipped job as a pass.
`scripts/ruleset-contexts.test.mjs` fails if one of these workflows stops
listening for `merge_group`.

Turning the queue on is still the owner's step, because a session cannot
change a ruleset: on the
[`Default` ruleset](https://github.com/saulpatinojr/HCW-HybridCloudWorks/rules/20680114),
add the **Require merge queue** rule and leave the five required checks as
they are. Reasons 2 and 3 above (the review loop written around the merge
button, and whether the plan offers queues) still apply and are checked then.

### Update, 2026-12-15: no queue on a personal account; "up to date" turned off

Reason 3 above is now answered: GitHub offers the merge queue only in public
repositories owned by an organization, and in organization repositories on
GitHub Enterprise Cloud. This repository is owned by a personal account
(`gh api repos/saulpatinojr/HCW-HybridCloudWorks --jq .owner.type` answers
`User`), so the **Require merge queue** rule is not offered on its ruleset.
GitHub's page,
[Managing a merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue),
could not be opened from the session that found this; the availability line
was read in a summary of it on
[cubic.dev](https://www.cubic.dev/blog/what-is-a-pull-request).

So the owner chose the other fix: the `Default` ruleset's **Require branches to
be up to date before merging** box (`strict_required_status_checks_policy`) is
off, and the five required checks stay as they are. A pull request now merges
on a green head without an **Update branch** first. What that gives up: two
pull requests that each pass on their own could fail together. The `CI` run on
every push to `main` is what catches that, and the merging session fixes a red
one in a follow-up pull request. (Since 2026-12-30 that run covers the jobs
for what the merge changed; "A merge runs the jobs for what it changed" below
says why it still catches this.) The `merge_group` triggers stay in the four
workflows: they cost nothing without a queue, and they are ready if the
repository ever moves to an organization.

## A merge no longer cancels the `CI` run before it (2026-12-30)

`ci.yml` has a concurrency group (a rule that lets a newer run of a workflow
replace an older one). It is there so that a new push to a pull request stops
that pull request's older run, which nobody needs any more.

Until 2026-12-30 the same rule also applied to `main`: every push to `main`
was in one group, so when two pull requests merged close together the `CI`
run on the first merge was cancelled by the second. In the 30 days to
2026-12-30, 134 of 450 `CI` runs on pushes to `main` (30%) ended cancelled.
A cancelled run leaves that merged commit with no result. That matters twice:
the `CI` run on `main` is the only thing that tests two pull requests
together (see "no queue on a personal account" above), and the server deploy
refuses a commit whose `CI` run was cancelled
([`ci-green-for-commit.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/ci-green-for-commit.mjs)).

What the block says now:

```yaml
concurrency:
  group: ci-${{ github.workflow }}-${{ github.event_name == 'push' && github.sha || github.event_name == 'schedule' && github.run_id || github.ref }}
  cancel-in-progress: ${{ github.event_name != 'push' && github.event_name != 'schedule' }}
```

- **A pull request, or a merge queue entry:** unchanged. The group is named
  after its ref (its own branch of the pull request), and a newer run cancels
  the older one.
- **A push to `main`:** the group is named after the commit, so each merged
  commit is alone in its group and nothing can replace its run. Runs on
  several commits go at the same time; none waits for another.
- **The nightly run** (added the same day, with the section "A merge runs the
  jobs for what it changed" below): the group is named after the run itself,
  so nothing can replace it either. Without that, a full run started by hand
  on `main` would share the group named after `refs/heads/main` with it and
  cancel it. A run started by hand keeps the ref's group: a second one
  started on the same branch replaces the first.

Why the commit is in the name, and `cancel-in-progress: false` alone was not
enough: GitHub's page
[Control the concurrency of workflows and jobs](https://docs.github.com/en/actions/writing-workflows/choosing-what-your-workflow-does/control-the-concurrency-of-workflows-and-jobs)
(read 2026-12-30) says "By default, any existing `pending` job or workflow in
the same concurrency group will be canceled". So with one shared group, three
merges in a row would still lose the middle run: it would be waiting behind
the first and be dropped when the third arrived. The same page says
`cancel-in-progress` may be written "as an expression", and lists `github`
among the contexts allowed there. It also describes a `queue: max` setting
that lets up to 100 runs wait in one group; that was not used, because it
would make each run on `main` wait for the one before it.

What it costs: the runs that used to be cancelled now finish. That is at most
134 more runs a month. A full run on `main` adds up to about 28 to 34 minutes
of runner time over its jobs (28 is the average of sampled runs; one run
measured on 2026-12-30 came to 34), so at most about 3,750 to 4,600 minutes a
month, and less in practice because a cancelled run had already used part of
that before it was stopped. The repository is public and the jobs run on GitHub's standard
runners, which GitHub does not bill for public repositories
([About billing for GitHub Actions](https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions)).
The Qlty coverage upload also runs once for every merge now, not only for the
ones that were not cancelled. (Both figures changed again the same day: a
merge no longer runs every job, and the upload runs only when both reports
were made. See the next section.)

Runs on `main` now overlap, where before a cancelled run gave its runners
back. A run on `main` starts 19 jobs, and GitHub limits how many jobs an
account runs at once (20 on the Free plan, 40 on Pro:
[Actions limits](https://docs.github.com/en/actions/reference/limits)). So
during a burst of merges, pull request checks and the newest run on `main`
wait longer for a runner. The server deploy's own check waits 15 minutes for
`CI` on its commit; after a burst it may give up and ask for the deploy to be
started again. That is the safe direction: it never deploys a commit whose
checks have not finished green.

A cancelled `CI` run on `main` is unusual from now on. It means someone
pressed **Cancel workflow**, or GitHub stopped the run. Open the run and
press **Re-run all jobs**.
[`scripts/ci-workflow-steps.test.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/ci-workflow-steps.test.mjs)
holds the block.

### The same rule in three more workflows (2026-12-30)

Three other workflows also run on pushes to `main` and had the old rule (one
group for every push, a newer run cancels the older one). They now have the
rule above:

- [`iac-validate.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.github/workflows/iac-validate.yml),
  which holds two of the five required checks (`fmt, validate, tflint` and
  `Trivy IaC misconfiguration scan`). It runs on a push to `main` only when
  the merge changed `infra/` or `infra-lab/` (25 such runs in the 30 days to
  2026-12-30), so two Terraform merges close together were needed to lose a
  run. Its block is the `CI` block with `iac-` in place of `ci-`, and
  [`scripts/iac-workflow-steps.test.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/iac-workflow-steps.test.mjs)
  holds it.
- [`design-terraform.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.github/workflows/design-terraform.yml)
  and
  [`second-brain-plugin.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.github/workflows/second-brain-plugin.yml),
  neither of which is a required check. No test holds their blocks.

On a pull request nothing changes in any of the three: the required checks
report as before, under the same names, and a newer push still cancels the
older run.

The docs site workflow
([`docs-pages.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.github/workflows/docs-pages.yml),
not a required check) went the other way. It never cancelled anything, so
every build that started on a pull request ran to the end. A newer push to a
pull request now cancels that pull request's older build. Its group is named
after the pull request's number, so a pull request event can never land in
`main`'s group. A run on `main` is still
never cancelled, because it is a deploy; runs there go one at a time, and
GitHub keeps only the newest one waiting, which publishes everything merged
before it.

The other workflows that run on both a pull request and a push were read the
same day and left alone: `repository-policy.yml` and `publish-lab-image.yml`
already cancel only on a pull request, and `dependency-review.yml` does not
run on a push. `codeql.yml` is not covered here.

Three things the workflow audit of 2026-12-30 suggested were checked and not
changed:

- **The docs build still runs on a pull request that only changes
  `CHANGELOG.md`.** The changelog is a page of the docs site
  ([`scripts/docs/hooks.py`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/docs/hooks.py)
  copies it in at build time), and it held about 200 links into `docs/` that
  day (on 171 lines).
  The build is the only thing that checks those links before a merge. Without
  it, a wrong link in a changelog entry would be found by the deploy on
  `main`, which would fail and leave the published site as it was. The
  redaction step stays in that workflow too: it takes about a second, and on
  a manual run it is the last check before the site is published.
- **The lab image still builds on a pull request that changes
  `frontend/src/lib/landingZone/`.** The image check
  ([`lab-image/sandbox-check.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/lab-image/sandbox-check.mjs))
  loads the Landing Zone Builder's code from that folder and validates what it
  writes inside the image, so a change there can make the image fail. Seven
  merged pull requests touched the folder in the 30 days to 2026-12-30.
- **`design-terraform.yml` is not folded into `iac-validate.yml`.** The first
  runs only when a design's Terraform changes and is not a required check;
  the second runs on every pull request and carries two required checks.
  Folding it in would either start a runner on every pull request only to
  skip, or make a design's Terraform block merges, which is the owner's
  decision.

## A merge runs the jobs for what it changed, and a nightly run runs everything (2026-12-30)

Owner decision 2026-12-30: "Yes to filtering with a nightly full run."

**What changed.** Until now a push to `main` (a merge) made every path filter
in `ci.yml` answer yes, so every merge ran every job again, minutes after its
pull request had run the jobs for the same change. The workflow audit of
2026-12-30 measured 28.0 job minutes for a run on a merge against 15.6 for a
run on a pull request (samples of 30 and 45 runs). `lab-host role tests`
alone (8.2 minutes) ran in 29 of 30 sampled merges.

### What a merge runs now

The same jobs its pull request ran, **as long as the run on the merge before
it finished green**. The `changes` job does two things on a push:

1. It asks GitHub for the `CI` run on the commit `main` was on before the
   push (GitHub calls that commit `github.event.before`). The step is "Was
   the CI run before this push green", and the script is
   [`scripts/ci-previous-run-green.sh`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/ci-previous-run-green.sh).
2. If that run is finished and successful, it compares the pushed commit
   with that earlier commit, with the same filters and the same script as a
   pull request
   ([`scripts/ci-what-changed.sh`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/ci-what-changed.sh)).
   A job whose files the merge did not change is skipped, and `gate` passes
   a skipped job as it does on a pull request.

In every other case the merge runs everything, and the step's log says why
in one line:

- the earlier run failed, was cancelled or timed out;
- the earlier run is still going or waiting (two merges close together);
- no run is listed for the earlier commit;
- GitHub could not be read in 20 seconds, or answered something unreadable;
- the push names no earlier commit, or git cannot work out what changed.

`gate` still fails when any job that ran failed or was cancelled. A push
that carries several commits is compared as a whole. The jobs with no filter
run on every merge as before: `changes` itself, the scripts row's guards,
`actionlint, zizmor, hadolint`, and `gate`.

**Why the earlier run has to be green.** Suppose merge A breaks a job and
merge B, which touches none of that job's files, comes after it. If B were
judged only by its own files, B's run would skip the broken job and end
green, and the server deploy's check, which reads only the run on the commit
it deploys, would let B's commit through with A's broken code in it. With
the rule above, B runs everything because A's run was not green, B's run
goes red too, and so does every merge after it until `main` is fixed. So
**a green run on a commit means every job is green back to the last run
that ran everything.**

**Why a merge's run still catches two pull requests that fail together.**
For a job to fail on two changes together when each passed alone, both must
have changed a file that job reads. So whichever of the two merged second
changed a file the job reads, and its run on `main` runs that job on the
merged code. What a short run cannot catch is a file a test reads that no
filter names. That is what the nightly run is for.

The token the lookup needs is the workflow's own, with `actions: read` (it
may read workflow runs; the repository is public, so that is nothing that
is not already on the Actions page). It is handed to that one step, and the
step runs on a push only. On a pull request no step of the job holds it.

### What it saves, counted honestly

The audit's first figure was about 5,600 job minutes a month, and a merge's
result in about 5 minutes where it took 11 to 14. That assumed every merge
gets the short run. It will not:

- **About a third of merges land while the run before them is still going**,
  and so run everything. The review of this change counted 99 of the last
  300 runs on `main` as cancelled under the old rule, which is how often a
  merge arrived before the earlier run had finished. Taking two thirds of
  the audit's figure gives about 3,700 minutes a month.
- **The nightly run costs about 850 minutes a month** (30 runs of about 28
  minutes), which leaves about 2,900.
- **After a red run on `main`, every merge runs everything** until it is
  green again.

The saving grows when merges are spaced out, and a short run finishes
sooner, so fewer merges will find the earlier run still going than did
under the old rule. All of these are estimates from sampled runs, not
measurements of the new rule. The repository is public, so it is waiting
time and runner use, not a bill. Measure it after a few weeks: this lists
the last 100 runs on merges with how long each took (bash):

```bash
gh run list --repo saulpatinojr/HCW-HybridCloudWorks --workflow ci.yml --event push --branch main --limit 100 --json conclusion,createdAt,updatedAt,displayTitle
```

### The nightly full run

`ci.yml` runs on a schedule at 03:47 UTC every day, on the newest commit of
`main`, with every filter answering yes: every job, whatever changed that
day. The **Run workflow** button on the
[`CI` workflow's page](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/ci.yml)
starts the same full run by hand (choose `main`). The minute was picked
because no other workflow in this repository starts on it, and because the
run is over hours before the daily session that finishes what scheduled jobs
leave (09:13 UTC). GitHub may start a scheduled run late when it is busy.
Nothing can cancel a nightly run: it has a concurrency group of its own (see
"A merge no longer cancels the `CI` run before it" above).

To see the nightly runs (bash):

```bash
gh run list --repo saulpatinojr/HCW-HybridCloudWorks --workflow ci.yml --event schedule --limit 5
```

Each line shows a run's result first. `completed success` is a full green
run. `completed failure` means a job failed on `main`: open the run, and fix
it in a pull request as for any red `main`. No lines at all means the first
nightly run has not happened yet.

### How a failed nightly run is noticed

Through the workflow health check that already watches every scheduled
workflow
([`check-workflow-health.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/check-workflow-health.mjs),
run every four hours by `monitor-deploy-drift.yml`). It has two rules for
`ci.yml` that other workflows do not have, written as one row of a table
(`WORKFLOW_RULES` in
[`scripts/lib/workflow-health-assess.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/lib/workflow-health-assess.mjs)):

- **One failed night is reported.** Other scheduled workflows are reported
  after two failed runs in a row, because one bad week of a weekly job is
  often somebody else's outage and clears itself. The nightly run is the
  only run that finds what the merges' runs skip, so waiting for a second
  failure would leave `main` unchecked for two days.
- **Only a full run clears it.** For other workflows any later success on
  `main` clears a failed scheduled run. For `ci.yml` that would be a green
  run on a merge, which arrives within the hour and proves nothing about a
  job it skipped. So only a later green nightly run, or a green full run
  started by hand on `main` (**Run workflow**), clears it.

What happens, within four hours of the failed nightly run:

1. The health check reports `.github/workflows/ci.yml` as "failing". It
   opens the workflow-health issue, or comments on the open one, and its
   own run goes red.
2. The Function App sends that red run to Telegram (it watches
   `monitor-deploy-drift.yml`).
3. The daily session ("Daily: finish what the scheduled jobs left", 09:13
   UTC) works the issue. Its instructions are kept in the owner's Claude
   account, not in this repository.

To clear it: fix the cause in a pull request, merge it, then press **Run
workflow** on `main` on the
[`CI` workflow's page](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/ci.yml)
and wait for it to finish green, or wait for the next night. If the failure
was not the code's (a registry that was down, say), **Run workflow** alone
clears it once it is green.

A cancelled nightly run is not a failure and is not reported: the health
check steps over runs that reached no verdict. Since nothing in the
workflow can cancel a nightly run, a cancelled one means someone pressed
**Cancel workflow**, or GitHub stopped it.

The run is also on the Scheduled tasks tab of the admin portal
([Platform Settings → Scheduled tasks](https://hybridcloudworks.com/admin/platform-settings?tab=schedules)).

### What a green run on a merge means for the server deploy

The server deploy checks, before it does anything, that `CI` is green on the
commit it will deploy
([`ci-green-for-commit.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/ci-green-for-commit.mjs)).
It reads two things, and refuses the deploy on either.

**1. The run a push started for that exact commit.** Not a pull request's
run, and not the nightly run or one started by hand, which are different
kinds of run and are left out of this read twice (in the request and again
in the script).

A green run on a merge counts as green, as before, and it still means what
the deploy needs: **every job is green back to the last run that ran
everything.** A short run is only allowed when the run before it was green,
so a job an earlier merge broke cannot be hidden by a later merge that
skipped it ("Why the earlier run has to be green", above). The one-line
check in the working agreements reads the same run and means the same.

**2. The newest full run of `ci.yml` on `main` that reached a result**
(a nightly run, or one started with **Run workflow** on `main`), whatever
commit it ran on. This closes the one thing a merge's run cannot show: a
test that reads a file no filter names. If a nightly run is red while the
merges' runs are green, that is what happened, and a later green run on a
merge does not show it was fixed. The check's rule:

- the newest full run with a result succeeded: go on;
- it ended `failure`, `timed_out` or `startup_failure`: the deploy is
  refused, with the run's link;
- a run that is still going, or was cancelled or skipped, has no result: it
  is passed over, and the one before it decides;
- there is no full run with a result yet: go on, and the log says "no full
  run of CI on main has finished with a result yet". (The first deploy after
  this change comes before the first night.)
- GitHub cannot be read: the deploy is refused. It never goes ahead on a
  guess.

To clear a refusal: fix `main` in a pull request, then press **Run
workflow** on `main` on the
[`CI` workflow's page](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/ci.yml),
wait for that full run to finish green (11 to 14 minutes), and start the
deploy again. The next green nightly run clears it too. What counts as a
full run, and which endings are a pass or a failure, are the health check's
own lists, so the two agree. The one-line check in the working agreements
reads only the push run; the deploy's own step is what enforces this one.

### The coverage upload

`coverage (qlty)` sends two reports in one upload, the frontend's and the
functions code's. A pull request uploads nothing, because a run that made
only one of them would read at Qlty as a drop in coverage. A merge that
changed only one of the two is now in the same position. So the job runs on
`main` only when both reports were made in the run: always on the nightly
run and on a merge that ran everything, and on a merge that changed both (a
change under `frontend/src/` is one, because the functions row reads that
folder). On any other merge the job shows as skipped and the last complete
upload stands.

**Not yet known, and to check after the first night.** Two things about the
coverage service were not tested: whether it accepts an upload from a
scheduled run, and whether it accepts a second upload for a commit that a
merge's run already uploaded for (the nightly run is on the newest commit
of `main`, which may be one). The upload step has `skip-errors: false`, so
if the service refuses either, `coverage (qlty)` fails, `gate` fails, and
the nightly run is red every night for a reason that is not the code's. If
that is what the first nightly run shows, change one line in `ci.yml` in a
pull request: either add `&& github.event_name != 'schedule'` to the
`coverage` job's `if:` (no upload at night; merges that ran both still
upload), or set `skip-errors: ${{ github.event_name != 'schedule' }}` on the
upload step (a refused nightly upload is logged and the step passes).

### What to check after this change merges

1. On the pull request that makes this change: `gate` is green, and the job
   `actionlint, zizmor, hadolint` shows the new step "shellcheck (the
   change-detection scripts)" green.
2. On the first merge after it: open its `CI` run on `main` and the
   `changes` job. The step "Was the CI run before this push green" prints
   one line: either "finished green — this push runs the checks for what it
   changed", or the reason every check runs. In the first case the detect
   steps below it print "no relevant change" for what the merge did not
   touch, and `lab-host role tests` shows as skipped unless the merge
   changed lab-host files. In both cases `gate` is green.
3. After the first night: the command above lists a `schedule` run. Open it:
   every job ran (none skipped except `complexity delta` and `Qlty security
   scan and code smells`, which are for pull requests only), and
   `coverage (qlty)` is green. If `coverage (qlty)` is the only red job,
   see "Not yet known" above.
4. The next run of the health check after that (its
   [runs](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/monitor-deploy-drift.yml))
   does not name `ci.yml` when the nightly run was green.

### To undo it

One pull request:

- **To make every merge run everything again:** in
  `scripts/ci-what-changed.sh`, take the `push)` branch out of the `case`
  block. A push then falls to the last branch and answers yes to every
  filter. The lookup step can stay (its answer is then unused) or go, with
  the `PREVIOUS_RUN_GREEN` line of each detect step and the job's
  `actions: read`.
- **To stop the nightly run as well:** take the `schedule:` block out of
  `on:` in
  [`ci.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.github/workflows/ci.yml),
  the `ci.yml` row out of
  `frontend/src/components/admin/platform-settings/scheduledTasks.js`
  (`scripts/scheduled-tasks-list.test.mjs` holds the two together), and the
  `ci.yml` row out of `WORKFLOW_RULES`.
- The coverage job's condition can stay: with every merge running
  everything, both reports are always made.

`scripts/ci-workflow-steps.test.mjs` has the push cases with their expected
answers; they are edited in the same pull request.
