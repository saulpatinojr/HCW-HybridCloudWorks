#!/usr/bin/env node
/**
 * Assert that a Terraform plan contains ONLY the known permanent diff (T-724).
 *
 * ## Why this exists
 *
 * `infra/main.tf` carries a read-then-strip pair that works around
 * hashicorp/terraform-provider-azurerm#29149, and its cost is that a clean plan
 * no longer exists. Every plan reports:
 *
 *     ~ "RUNTIME_CONFIG_WRITER" = "azapi-strip" -> "azurerm"
 *     Plan: 3 to add, 1 to change, 3 to destroy
 *
 * and a comment in `main.tf` says that a plan reporting exactly that "and
 * nothing else means NO DRIFT".
 *
 * ADR 0018's convergence proof was an EMPTY plan. Operators are now trained to
 * approve a specific non-empty shape by pattern-matching it, and the thing
 * pattern-matching misses is real drift sitting inside or beside the expected
 * trio — three destroys look like three destroys. T-708 is what makes the
 * consequence data loss rather than inconvenience: `prevent_destroy` now covers
 * the Cosmos containers, but a regenerated spec still produces a
 * destroy-and-create plan, and its only gate is a human reading carefully.
 *
 * So the assertion moves out of a comment and into a program.
 *
 * ## Every attribute, not only app_settings (#719)
 *
 * Until #719 an update to the Function App was compared on `app_settings`
 * alone. #718 moved `runtime_version` from "22" to "24" and this reported the
 * plan as expected without reading that attribute, and a stray change to
 * `instance_memory_in_mb`, `https_only`, `virtual_network_subnet_id` or the
 * storage settings would have passed the same way.
 *
 * Every update in the plan is now compared `before` against `after`, leaf by
 * leaf, and each difference is named by its path:
 *
 *     runtime_version
 *     site_config[0].cors[0].allowed_origins[2]
 *     app_settings.RUNTIME_CONFIG_WRITER
 *     app_settings["AzureWebJobs.syncContent.Disabled"]
 *
 * On an update, two kinds of difference are tolerated and nothing else. The
 * first is the `EXPECTED.updated` app setting, whatever its values, which is
 * the T-724 allow-list unchanged. The second is a change declared in
 * `DECLARED` below, with exactly the declared values. Every other difference
 * is UNEXPECTED, printed as `address: update path: before -> after`.
 *
 * THE REPORT IS PUBLIC, AND THE PLAN IS NOT. This repository is public, and
 * `tfc-plan-check.yml` writes the verdict to a job summary anyone can read.
 * `terraform show -json` carries sensitive values in plaintext in `before`,
 * `after` and `variables`, flagged only by `before_sensitive`,
 * `after_sensitive` and the variable's `sensitive` (checked against Terraform
 * 1.15.8 on 2026-09-27). So values are printed by the rules in
 * `lib/plan-report.mjs`, not as Terraform's own renderer prints them behind
 * workspace access. In short: sensitive values print as `(sensitive)`, unknown
 * ones as `(known after apply)`, `app_settings` values as `(set)`, any string
 * the plan marks sensitive anywhere is replaced wherever else it appears, and
 * GUIDs and email addresses are masked. `runtime_version: "22" -> "24"` still
 * reads in full. Before #719 this printed only app-setting names.
 *
 * An update missing any of those markers is not guessed at: the check exits
 * 2. So does a change with no action list. An action it does not recognise,
 * such as `["forget"]`, a move, and an import nobody declared are UNEXPECTED
 * even when the action is a no-op.
 *
 * ## Declaring an intended change
 *
 * The pull request that makes a change declares it by adding an entry to
 * `DECLARED`, in this file, in the same diff:
 *
 *     {
 *       address: 'azurerm_function_app_flex_consumption.hcw',
 *       path: 'runtime_version',
 *       before: '22',
 *       after: '24',
 *       reason: '#718: Node.js 24 on Flex Consumption',
 *     }
 *
 * A new or removed resource is declared by its action instead, since there
 * are no values to compare: `{ address, action: 'create', reason }` (or
 * `'delete'`), with the address exact, for_each key included (#816). An
 * import block's import is declared the same way, `action: 'import'`
 * (#1923). It covers the import alone: if the imported resource is also
 * updated in the same plan, each changed attribute is declared beside it,
 * like any update. The import id is never written in a declaration.
 *
 * `path` is written as this script prints it. The entry matches that address,
 * that path and exactly those two values, so a reviewer reads the expectation
 * beside the change it permits. Once the change has applied, the entry matches
 * nothing, and a later drift of the same attribute is caught again rather than
 * waved through by a stale line. A declaration the plan does not contain is
 * printed as a NOTE, not a failure. Usually its change has applied, and the
 * note is the prompt to delete the entry.
 *
 * A sensitive difference cannot be declared. Matching one would mean writing
 * its value here, so such an entry never matches, and the plan waits for a
 * person to read it. Two values that cannot be written here can still be
 * declared by a named stand-in in `after` (#1923): `KNOWN_AFTER_APPLY` for a
 * value the provider works out during the apply (it matches only an unknown
 * difference), and `OWNER_VALUE` for a value the owner sets in the workspace
 * (it matches only a known, non-empty string that differs from the declared
 * `before`). Both are scoped to one exact address and path, and the report
 * prints the stand-in, never the value.
 *
 * Declarations that make up one run's change can share a `step` (#1929),
 * such as `"#1929 step 1"` on www's proxied, ttl and modified_on. They then
 * stand or fall together: a plan that carries some of a step's changes and
 * not the others is UNEXPECTED, naming each one it lacks, where without
 * `step` the missing one would only be a NOTE. A step is in the plan only
 * when one of its declared values matched: a `KNOWN_AFTER_APPLY` entry
 * matches any unknown value at its path, so it never counts on its own, and
 * two steps on one record (forward and back) can both be declared. A step
 * that is not in the plan prints as NOTEs, as it does once it has applied.
 * Every declaration that covers a difference is credited, not only the first.
 * A `KNOWN_AFTER_APPLY` entry with a `step` covers its difference only while
 * its step is in the plan: a lone unknown `modified_on` is UNEXPECTED, as it
 * is with nothing declared. One without a `step` covers it as before.
 *
 * `tfc-plan-check.yml` reads the declarations on the ref it was dispatched
 * from (normally `main`), not those at the commit the run was planned for.
 *
 * ## Usage
 *
 *     terraform show -json tfplan > plan.json
 *     node scripts/assert-expected-plan.mjs plan.json
 *
 * Exit 0 when the change set is exactly the expected diff (or empty). Exit 1
 * with the unexpected changes named, and exit 2 on a malformed plan — those are
 * distinguished because "the plan is not what I think it is" and "I could not
 * read the plan" call for different responses, and collapsing them is how a
 * broken checker gets read as a clean estate.
 *
 * ## Where it runs
 *
 * `.github/workflows/tfc-plan-check.yml` runs this, through
 * `check-tfc-plan.mjs`, against a plan HCP Terraform is holding for
 * confirmation. It is dispatched rather than triggered, and that workflow's
 * header says why. Run by hand against a saved plan, it is the same check.
 * (This section said "not wired into CI" until #719; `tfc-plan-check.yml`
 * had wired it since #284.)
 *
 * ## When #29149 closes
 *
 * Delete this file with the azapi pair. `EXPECTED` going empty is the signal
 * that the workaround is gone: at that point the correct assertion is simply
 * "the plan is empty", which this already handles.
 */

import { readFileSync } from "node:fs";

import {
  actionsOf,
  classify,
  IMPORT_NOTE,
  sideEffects,
} from "./lib/plan-actions.mjs";
import {
  coverDifference,
  declarationLines,
  findDeclaredAction,
  KNOWN_AFTER_APPLY,
  settleSteps,
} from "./lib/plan-declarations.mjs";
import { attributeChanges, formatPath } from "./lib/plan-diff.mjs";
import { describeDifference, secretsOf } from "./lib/plan-report.mjs";

// What a change does is read in lib/plan-actions.mjs, what differs in
// lib/plan-diff.mjs, and how it is printed in lib/plan-report.mjs; this file
// keeps the policy. Re-exported so callers and tests have one module to import.
export { classify } from "./lib/plan-actions.mjs";
export {
  declarationLines,
  describeDeclaration,
  KNOWN_AFTER_APPLY,
  OWNER_VALUE,
} from "./lib/plan-declarations.mjs";
export { attributeChanges, formatPath } from "./lib/plan-diff.mjs";
export { describeDifference, redact, secretsOf } from "./lib/plan-report.mjs";

/**
 * The permanent diff, by resource address.
 *
 * `replaced` are the three azapi resources their own `replace_triggered_by`
 * recreates on every apply. `updated` is the one attribute the strip rewrites.
 *
 * Addresses, not counts. A near-miss count reads as close enough while meaning
 * something entirely different happened — the same reasoning ADR 0023 gives
 * for approving the teardown against addresses rather than "92 destroyed".
 */
export const EXPECTED = {
  replaced: [
    "azapi_resource_action.function_app_settings",
    "azapi_update_resource.function_app_settings_without_webjobs_storage",
    "azapi_update_resource.function_app_ftp_basic_auth",
  ],
  updated: [
    {
      address: "azurerm_function_app_flex_consumption.hcw",
      attribute: "RUNTIME_CONFIG_WRITER",
    },
  ],
};

/**
 * azapi update resources replaced only when the resource they correct
 * changes, not on every apply (#816).
 *
 * `azapi_update_resource.cosmos_computed_properties` writes cp_sortDate back
 * onto `content` and `blogs` whenever azurerm updates one of them, because
 * azurerm's PUT drops it. Its replacement is therefore never drift on its
 * own: the container update that triggers it is, and that is still checked
 * like any other update. It is tolerated per instance (`["content"]`,
 * `["blogs"]`) and never reported missing, since most plans do not contain it.
 */
export const CONDITIONAL_REPLACED = [
  "azapi_update_resource.cosmos_computed_properties",
  // azapi_update_resource.cosmos_data_plane_table was listed here from
  // PLAT-8 (#968) until #1530 replaced it with an azurerm table resource.
  // Its delete applied in run-fQRFPxBy7CowV6zG on 2026-11-04 and left
  // DECLARED below with it.
];

/** `type.name["key"]` -> `type.name`, the address a for_each instance belongs to. */
const baseAddress = (address) => address.replace(/\[[^\]]*\]$/, "");

/**
 * alert-timer-overdue's query as Terraform renders it (infra/observability.tf,
 * PLAT-4): a fixed head and tail around one datatable row per entry of
 * `local.timer_schedules`, in key order. A timer added to the app changes the
 * rows, and with them the rule's `criteria[0].query`, which an update can
 * only declare by its exact values. Both strings below were checked against
 * `terraform console` (1.16.5) on 2026-10-10, and assert-expected-plan.test.mjs
 * holds the rendering to the heredoc and the map in the tree.
 */
const OVERDUE_QUERY_HEAD =
  "let Grace = 45m;\nlet Now = now();\nlet Expected = datatable(timer: string, period: timespan, anchor: datetime) [\n";

/** How the tail computes each timer's last due time since #964. */
export const OVERDUE_LAST_DUE =
  "  | extend lastDue = anchor + period * tolong((Now - Grace - anchor) / period)";

/**
 * The line it replaced, which Kusto refused at every evaluation from
 * 2026-10-10 (SEM0040: bin_at() needs a constant bin size and fixed point).
 * The live rule carried it until the owner's apply at 20:42Z on 2026-10-15.
 * Read back from Azure that day, the deployed query equalled
 * `overdueQuery(rows, { lastDue: OVERDUE_LAST_DUE_BIN_AT })` over the tree's
 * 26 rows, character for character. The declaration that used it as its
 * `before` applied and was deleted on 2026-10-16. The constant stays so
 * assert-expected-plan.test.mjs can still hold a redeclaration to it.
 */
export const OVERDUE_LAST_DUE_BIN_AT =
  "  | extend lastDue = bin_at(Now - Grace, period, anchor)";

const overdueQueryTail = (lastDue) =>
  [
    "",
    "];",
    "let Ingesting = toscalar(requests | where timestamp > Now - 30m | count) > 0;",
    "let LastSuccess = requests",
    '  | where tostring(success) =~ "true"',
    '  | extend timer = replace_string(name, "Functions.", "")',
    "  | summarize lastSuccess = max(timestamp) by timer;",
    "let Overdue = Expected",
    "  | where Ingesting",
    lastDue,
    "  | where lastDue > Now - 1d",
    "  | join kind=leftouter LastSuccess on timer",
    "  | where isnull(lastSuccess) or lastSuccess < lastDue - 1m;",
    "let Many = toscalar(Overdue | count) > 5;",
    "union",
    "  (Overdue | where not(Many) | project timer),",
    '  (Overdue | where Many | take 1 | project timer = "more than five timers at once")',
    "",
  ].join("\n");

/**
 * The query for these `[name, period, anchor]` rows, as Terraform writes it.
 * `lastDue` is the tail's due-time line, the tree's unless a declaration needs
 * the deployed one.
 */
export function overdueQuery(rows, { lastDue = OVERDUE_LAST_DUE } = {}) {
  const lines = [...rows]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(
      ([name, period, anchor]) => `  "${name}", ${period}, datetime(${anchor})`,
    );
  return `${OVERDUE_QUERY_HEAD}${lines.join(",\n")}${overdueQueryTail(lastDue)}`;
}

/**
 * alert-lab-ssh-login's query (infra/lab-hybrid.tf) as Terraform renders it,
 * with var.lab_ssh_loopback_only at `loopbackOnly`. The `false` rendering was
 * the deployed query read from Azure on 2026-10-17; the `true` rendering
 * (#953 stage 3) had applied by 2026-11-27, read live that day. Kept, and held
 * to the heredoc by assert-expected-plan.test.mjs, for the next declaration of
 * this rule.
 *
 * @param {boolean} loopbackOnly
 * @returns {string}
 */
export function sshLoginAlertQuery(loopbackOnly) {
  return [
    'let AdminUsers = dynamic(["hcwadmin"]);',
    'let PinnedKeys = dynamic(["SHA256:VTyaLLQLfYwi38RP1mHDD6Vtu0eSQsa4EPsNJTrdgG8"]);',
    `let LoopbackOnly = ${loopbackOnly};`,
    "Syslog",
    '| where tolower(_ResourceId) endswith "/providers/microsoft.hybridcompute/machines/arcs-lab-hybrid-prod-cus-01"',
    "| where ingestion_time() > ago(20m)",
    '| where Facility in ("auth", "authpriv") and ProcessName startswith "sshd"',
    '| where SyslogMessage startswith "Accepted "',
    '| where not(SyslogMessage startswith "Accepted key " or SyslogMessage startswith "Accepted certificate ")',
    '| parse SyslogMessage with "Accepted " Method:string " for " User:string " from " Source:string " port " Port:int " " Proto:string ": " KeyType:string " " Fingerprint:string',
    '| where Method != "publickey" or User !in (AdminUsers) or Fingerprint !in (PinnedKeys) or (LoopbackOnly and Source !in ("127.0.0.1", "::1"))',
    "",
  ].join("\n");
}

/**
 * The exceptions alert-app-exceptions leaves out since 2026-11-24, as
 * `local.host_storage_auth_signature` in infra/observability.tf writes it:
 * the Functions host's own storage calls refused with 403
 * AuthenticationFailed, which follow every Terraform apply and clear by
 * themselves (T-511; docs/runbooks/investigate-app-exceptions-2026-11-24.md).
 * host-storage-auth-alert.test.mjs holds these three strings to the tree.
 */
export const HOST_STORAGE_AUTH_SIGNATURE =
  'isempty(operation_Name) and problemId startswith "Azure.RequestFailedException" and (outerMessage has "AuthenticationFailed" or innermostMessage has "AuthenticationFailed")';

/** alert-app-exceptions' query as Terraform renders it with that filter. */
export const APP_EXCEPTIONS_QUERY = `exceptions | where not(${HOST_STORAGE_AUTH_SIGNATURE})`;

/** alert-app-exceptions' description in infra/observability.tf since then. */
export const APP_EXCEPTIONS_DESCRIPTION =
  "More than 5 application exceptions in 15 minutes, not counting the Functions host's own storage sign-in failures (403 AuthenticationFailed) that follow a Terraform apply; alert-host-storage-auth watches those.";

/**
 * `local.timer_schedules` as applied: the 31 rows the live alert-timer-overdue
 * carries. 26 of them are what #964 read back on 2026-10-15; the next three
 * (ambassadorAudienceMonthly, brainIndexReconcile, sweepVisitorSessions) were
 * declared by #1302, the Second Brain and #1403 and folded in on 2026-11-01,
 * when the plan check on the run for 1ccc72a (actions run 41200891363) showed
 * no diff on the rule, whose query infra/ renders unconditionally. The 30th,
 * syncSearchConsole, was declared by #1612 and folded in on 2026-11-26 (#1918):
 * the plan check on the run for 442a24b (actions run 42728440587, 2026-11-10)
 * printed that declaration as "declared, not in this plan", so it had applied.
 * The 31st, checkCloudflareRateLimit, was declared by #1918 and folded in on
 * 2026-11-27: the plan check on run-su7kVbxufZn3LPdW printed it as "declared,
 * not in this plan", and the live rule's query read that day carries the row.
 * Pinned
 * rather than read from the tree, as #1009 did, so a timer added while a
 * declaration of this rule waits below makes assert-expected-plan.test.mjs
 * fail instead of moving `before` to a query Azure never held; with nothing
 * declared, the test holds this list equal to the tree's rows.
 */
export const TIMER_SCHEDULES_APPLIED = [
  ["ambassadorAudienceMonthly", "1d", "2026-01-01 06:45"],
  ["brainIndexReconcile", "15m", "2026-01-01 00:00"],
  ["buildWeeklyNewsletter", "7d", "2026-01-05 13:00"],
  ["checkAgentHealth", "5m", "2026-01-01 00:00"],
  ["checkCloudflareRateLimit", "1d", "2026-01-01 12:40"],
  ["checkLiveLinks", "7d", "2026-01-05 06:00"],
  ["cleanupRejectedContent", "1d", "2026-01-01 04:00"],
  ["cleanupSoftDeletedContent", "4h", "2026-01-01 00:00"],
  ["cleanupTempStorage", "1d", "2026-01-01 00:00"],
  ["cleanupUnusedCertImages", "1d", "2026-01-01 05:00"],
  ["cosmosExportScheduler", "1d", "2026-01-01 03:00"],
  ["fetchBlogListings", "6h", "2026-01-01 00:15"],
  ["fetchPodcastFeeds", "2h", "2026-01-01 00:30"],
  ["forgeScheduled", "1d", "2026-01-01 03:30"],
  ["generateReviewerDigest", "1d", "2026-01-01 07:00"],
  ["healthPulse", "5m", "2026-01-01 00:02"],
  ["labCanary", "1h", "2026-01-01 00:20"],
  ["labsWeeklyRollup", "1d", "2026-01-01 23:55"],
  ["monitorPublishingPipeline", "6h", "2026-01-01 00:00"],
  ["platformJobSweeper", "15m", "2026-01-01 00:00"],
  ["probeAiProviders", "7d", "2026-01-05 06:15"],
  ["publishScheduledContent", "15m", "2026-01-01 00:00"],
  ["reVerifyCertifications", "7d", "2026-01-04 00:00"],
  ["refreshPlaudToken", "12h", "2026-01-01 00:00"],
  ["refreshToolServiceCache", "1d", "2026-01-01 02:00"],
  ["scrapeSkillsHubRss", "7d", "2026-01-02 09:00"],
  ["sendReminders", "1d", "2026-01-01 13:00"],
  ["sweepVisitorSessions", "2m", "2026-01-01 00:00"],
  ["syncRssFeeds", "2h", "2026-01-01 00:00"],
  ["syncSearchConsole", "12h", "2026-01-01 00:10"],
  ["syncSocialCalendarScheduled", "5m", "2026-01-01 00:00"],
];

/**
 * Intended one-off changes, each declared by the pull request that makes it
 * (#719).
 *
 * Empty is the normal state. An entry is `{ address, path, before, after,
 * reason }` and matches only those exact values. Delete it once its change
 * has applied. "Declaring an intended change" in the header has the rest.
 */
export const DECLARED = [
  // Applied and deleted here on 2026-10-16, as the header asks. Each change,
  // with the reading that showed it live:
  // - #1216's resource_providers on alert-kv-config-write. Applied in
  //   run-KZEnEksD78i8wtKr, whose plan tfc-plan-check.yml read as the four
  //   index additions declared (state held [], not null).
  //   verify-alert-state.yml then read the rule OK, and closing its three
  //   self-caused alerts opened no new one.
  // - ADR 0022 decision 6's four stateful rules (#1207): auto_mitigation_enabled
  //   false -> true and the mute to null, on both alert-lab-backup-missing
  //   rules, alert-lab-disk and alert-logs-capacity. Applied in
  //   run-qrsPoBGgTrAZyqwa, whose plan tfc-plan-check.yml read as all eight
  //   declared. verify-alert-state.yml then read the four OK with
  //   autoMitigate true.
  // - #964's alert-timer-overdue query, its due time computed without
  //   bin_at(). Applied 2026-10-15 at 20:42Z, and read since with Resource
  //   Health Available. Its role change, the Microsoft.ResourceHealth reads in
  //   infra/roles/alert-rule-reader.json, was never an entry here, because
  //   Terraform only reads that role.
  // - #970's alert-export-window-latency create, read OK by
  //   verify-alert-state.yml.
  // - #1729's daily cap, daily_quota_gb 0.25 -> 0.5, and the logs_daily_cap
  //   threshold it drives, 0.2 -> 0.4. Applied 2026-11-22 in
  //   run-KDU2GZ8ngCB55t67, which the owner confirmed; both entries deleted
  //   here the same day.
  // - #1768's Platform Management budget amount, 25 -> 35. Applied 2026-11-23,
  //   owner confirmed; deleted here the same day.
  //
  // Applied and deleted here on 2026-11-27, as the header asks. The plan
  // check on run-su7kVbxufZn3LPdW (the #1923 Web Analytics import, which the
  // owner then applied) matched #1923's nine entries as DECLARED, and they
  // applied in that run; it printed every other entry below as "declared,
  // not in this plan". The plan of run-uBChZAdiYBb1Rma1 (commit a7aa1077,
  // applied at about 10:10 UTC the same day) matched no declaration at all:
  // "OK — the plan carries the known permanent diff and nothing else". Each
  // change is either unconditional in infra/, so a plan without it means it
  // is in state, or was read live that day with read-only az calls:
  // - #953 (LAB-7) stage 3, alert-lab-ssh-login's loopback rule and its
  //   description (var.lab_ssh_loopback_only, default true). The live rule's
  //   query reads `let LoopbackOnly = true;` and its description is the new
  //   one. sshLoginAlertQuery() above stays, held to the heredoc by
  //   assert-expected-plan.test.mjs, should the rule be declared again.
  // - #1923's nine entries: the Web Analytics site's import, its enabled and
  //   lite updates, its four computed values (KNOWN_AFTER_APPLY) and
  //   CF_ACCOUNT_ID and CF_WEB_ANALYTICS_SITE_TAG from "" to the owner's
  //   values (OWNER_VALUE). They matched as DECLARED on run-su7kVbxufZn3LPdW,
  //   whose apply imported and updated the site; the two Web Analytics rules that run also tried to create
  //   were refused by Cloudflare (409, code 10012, maxRulesError: the zone's
  //   Free plan allows none), never reached state and are gone from infra/.
  //   The import block stays in infra/frontend.tf and is skipped now that the
  //   site is in state; a plan that imports or updates the site again is
  //   unexpected and is read.
  // - #1400/#1403's LABS_VISITOR_SESSIONS_ENABLED appearing as "false" (set
  //   from var.labs_visitor_sessions_enabled, always present); live "false".
  //   Opening the door ("false" -> "true") was never declared and still is
  //   not.
  // - #1590's Run Command identity, github_arc_run, and its two lab-host-arc
  //   credentials (unconditional in infra/oidc.tf). Its role assignment,
  //   github_arc_run_operator[0], was kept that morning and deleted later the
  //   same day, below.
  // - #1617 PR 2's three deletes: the deploy identity's two `production`
  //   credentials and its github_deploy_swa_token grant. Their blocks are gone
  //   from infra/oidc.tf.
  // - #1565's interviews-audio container, its expire-interview-audio rule
  //   (rule[4] of the cleanup policy) and func_interviews_audio_owner
  //   (unconditional in infra/storage.tf).
  // - #1918's daily Cloudflare rate limit check: its flag added disarmed, the
  //   checkCloudflareRateLimit row on alert-timer-overdue (folded into
  //   TIMER_SCHEDULES_APPLIED above; the live query carries the row), and the
  //   owner's arming (FEATURE_FLAG_CHECK_CLOUDFLARE_RATE_LIMIT live "true").
  // - #1822's FEATURE_FLAG_BRAIN_INDEX_RECONCILE arriving as "true"; live
  //   "true". The key is always present in infra/functionapp.tf, so the
  //   absent -> "true" shape can never plan again.
  // - #1754's developer_events Cosmos container (infra/cosmos-containers.json).
  // - #1905's CLOUDFLARE_ADMIN_TOKEN Key Vault reference; present live.
  // - T-511's alert-app-exceptions query and description, and the new
  //   alert-host-storage-auth; both rules live with the new text.
  //
  // The weekly AI provider probe's timer flag (#701): the key applied disarmed
  // ('false', present in state since the 2026-10-06 runs); adding
  // PROBE_AI_PROVIDERS to enabled_timers arms it. Everything else declared
  // on 2026-10-06 (LAB-2 rules and their _ResourceId predicates, SEC-2
  // deletes, ADR 0032 decision 6 keys, SEND_REMINDERS, #816) applied in
  // runs ScVFg7p4/JgUsqrst/8M1puNBH that day and was deleted here, as the
  // header asks.
  //
  // KEPT on 2026-10-11 although the plans since 2026-10-10 show it as
  // "declared, not in this plan". That note cannot tell an armed-and-applied
  // flag from one nobody armed, because an enabled_timers without
  // PROBE_AI_PROVIDERS also plans no diff. The probe's last run, 2026-10-05
  // 06:15 UTC, logged "disabled - skipping". Its next run (Mondays 06:15 UTC)
  // says which: delete this entry once it runs instead of skipping. Read
  // again on 2026-10-17 and on 2026-11-27: the live setting is still
  // "false", so it has not applied and the entry stays.
  {
    address: "azurerm_function_app_flex_consumption.hcw",
    path: "app_settings.FEATURE_FLAG_PROBE_AI_PROVIDERS",
    before: "false",
    after: "true",
    reason:
      "#701: PROBE_AI_PROVIDERS added to enabled_timers, arming the weekly probe",
  },
  // Applied by 2026-10-10 and deleted here, as the header asks:
  // - the canary's disarmed flag and alert-timer-overdue's labCanary row (#1009);
  // - the Telegram delivery rule;
  // - every PLAT-4 rule (#964), the four role-change rules last, in
  //   run-TdqSjHB524vu6N2T after #1058 split them by resource type;
  // - #1043's ADDON_MIGRATION_URL;
  // - the docs CNAME move.
  // That run's plan, read against the state, showed each of them as "declared,
  // not in this plan", and its apply then created the four role-change rules.
  // The owner's arming of the hourly lab canary (#1009, FEATURE_FLAG_LAB_CANARY
  // 'false' -> 'true') followed in run-PSfyVZteW1eeDXYo, which the plan check
  // read as that change alone beside the permanent diff.
  //
  // #1053's five creates (github_alert_reader, its two federated credentials
  // and its two role assignments) applied in run-ytkeuXXK57G5NU4m on
  // 2026-10-11 and were deleted here too. tfc-plan-check.yml read that plan as
  // those five beside the permanent diff, and verify-alert-state.yml's first
  // run under the new identity read every rule in both groups.
  // #1089's ADDON_NETWORK_ASSESSMENT_URL and ADDON_CLOUD_ASSESSMENT_URL
  // applied in run-rK5qZUjro4G4K7rz on 2026-10-12 and were deleted here.
  // #1357's ADDON_CLOUD_CRAWLER_URL applied in the HCP Terraform run for the
  // merge of #1411 (the commit status on 4b32704b read Success at
  // 2026-10-26T14:28Z) and was deleted here; the status route then answered
  // configured: true, reachable: true.
  // #1101's STREAMYARD_API_KEY Key Vault reference was deleted here on
  // 2026-10-17. Plans had shown it as "declared, not in this plan", and the
  // live app settings that day held the declared reference.
  // #1098's five creates (github_manifest_window, its two federated
  // credentials, Config Refresh on the site and Reader on the web group) and
  // its one delete (github_reader_origin_window) applied in
  // run-KqX5v889iJZBFn3x on 2026-10-13 and were deleted here. tfc-plan-check.yml
  // read that run as those six beside the permanent diff, and
  // `az role assignment list` then showed the reader with Reader and HCW
  // Function Settings Reader only.
  // #1110's podcast_podbean create applied in run-NSdFBJeGWwWZh38K and
  // #1117's four app-setting changes (the two RSSCOM references out, the two
  // PODBEAN references in) in run-zKhjw537s5ZF2FYU, both on 2026-10-13, and
  // were deleted here. tfc-plan-check.yml read each run as its declared
  // changes beside the permanent diff and nothing else.
  //
  // #953 (LAB-7)'s alert-lab-ssh-login create applied in run-6uJYNGWLDxkdv5ZB
  // on 2026-10-16 and was deleted here. tfc-plan-check.yml read that run as
  // the create beside the permanent diff, verify-alert-state.yml then read
  // the rule OK, and its fire test opened an alert at 00:01:44Z on
  // 2026-10-17.
  //
  // #953 (LAB-7)'s Arc SSH creates, the lab host's default connectivity
  // endpoint and its SSH service configuration, applied in
  // run-b3Wd3pqtJxikRWzu on 2026-10-17 and were deleted here. The service
  // configuration read Succeeded on port 22, created at 02:25Z, and
  // `ssh hcw-lab hostname` answered through Arc from the owner's desktop.
  //
  // 2026-12-15: the apex CNAME was deleted outside Terraform between the
  // applies of 2026-12-06 and 2026-12-08 and another record now holds the
  // name, so every apply since failed (Cloudflare code 81053).
  // infra/frontend.tf finds the CNAME there by name and imports it. The
  // import is declared by address (its id is never written here). The pull
  // request's own plan (run-NH81sK6pgH7n5PXS, 2026-12-15) showed the record
  // there is the same CNAME, proxied, ttl 1, same target, with no comment:
  // so beside the import, only the comment null -> its text, and the two
  // timestamps Cloudflare sets when a comment is written (unknown until the
  // apply). The three share a step, so the two timestamps are covered only
  // in a plan that also writes the comment, never in a later proxy-switch
  // run. Nothing else may change on the apex in that run. Delete these four
  // entries, and the lookup and import block, once an apply has the apex in
  // state with its comment.
  {
    address: "cloudflare_dns_record.site_apex",
    action: "import",
    reason: "2026-12-15: the CNAME at the site's apex brought back under Terraform after it was replaced outside it",
  },
  {
    address: "cloudflare_dns_record.site_apex",
    path: "comment",
    before: null,
    after: "The site's own address (Static Web App), apex; proxy switch: site_proxied_hosts",
    step: "2026-12-15 apex re-import",
    reason: "2026-12-15: the comment on the re-imported apex record (no effect on DNS answers)",
  },
  ...["modified_on", "comment_modified_on"].map((path) => ({
    address: "cloudflare_dns_record.site_apex",
    path,
    after: KNOWN_AFTER_APPLY,
    step: "2026-12-15 apex re-import",
    reason: `2026-12-15: the re-imported apex record's ${path}, set by Cloudflare when the comment is written`,
  })),
  // #1929's eight entries (for each of the site's apex and www: the import,
  // the comment null -> its text, and modified_on and comment_modified_on
  // known after apply) applied in the owner's run of 2026-11-27: Cloudflare
  // shows both CNAMEs carrying their Terraform comments since about 19:21
  // UTC that day, still DNS-only, the apex at ttl 1 and www at ttl 60. They
  // were deleted here with the lookup and the import blocks in
  // infra/frontend.tf (#1937). A plan that changes either record now, a
  // proxied or ttl change before the owner sets site_proxied_hosts above
  // all, is UNEXPECTED and is read, except www's two steps and the apex's two
  // declared just below.
  //
  // #1929 step 1 (Part 3, step 1 of docs/runbooks/proxy-site-hosts.md): the
  // owner sets site_proxied_hosts from "none" to "www", and the run changes
  // cloudflare_dns_record.site_www in place and nothing else:
  //   - proxied false -> true (local.site_www_proxied in infra/frontend.tf);
  //   - ttl 60 -> 1, because ttl follows the switch (`site_www_proxied ? 1 :
  //     60`), and a proxied record takes only 1, "automatic";
  //   - modified_on known after apply. Read from the provider's source
  //     (5.29.0, internal/services/dns_record/custom.go, ModifyPlan): a
  //     changed proxied or ttl leaves modified_on unknown. created_on and id
  //     keep their state values (plan modifiers in schema.go), so do
  //     proxiable, meta, settings and tags (ModifyPlan copies them),
  //     comment_modified_on keeps its own because the comment does not
  //     change, and tags_modified_on is set to null because there are no
  //     tags, as it already is in state.
  // "#1929 step 1 back" is the same run the other way (www back to "none":
  // Part 3, step 2's test, or any rollback of www): proxied true -> false,
  // ttl 1 -> 60 and modified_on, read from the same source.
  // Neither of these runs proxies the apex, and its ttl is 1 either way, so
  // any apex change in either run is UNEXPECTED.
  // Each step's three share a `step`, so a plan that proxies www and leaves
  // its ttl at 60 (or changes ttl alone) names the missing one instead of
  // passing. modified_on alone never counts as either step, because any
  // change to the record leaves it unknown.
  // Both steps stay here, so either direction checks clean, for as long as
  // www is proxied: a rollback, or the certificate procedure in the
  // runbook's "Going back", may set www back to "none" at any time, step 4
  // included. These two are deleted only when the site goes back to "none"
  // for good. The runbook's table says the same.
  {
    address: "cloudflare_dns_record.site_www",
    path: "proxied",
    step: "#1929 step 1",
    before: false,
    after: true,
    reason: "#1929 step 1: site_proxied_hosts none -> www puts www behind Cloudflare's proxy",
  },
  {
    address: "cloudflare_dns_record.site_www",
    path: "ttl",
    step: "#1929 step 1",
    before: 60,
    after: 1,
    reason: "#1929 step 1: a proxied record's ttl is 1 (automatic), from the switch in infra/frontend.tf",
  },
  {
    address: "cloudflare_dns_record.site_www",
    path: "modified_on",
    step: "#1929 step 1",
    after: KNOWN_AFTER_APPLY,
    reason: "#1929 step 1: the record's modified_on, set by Cloudflare when proxied and ttl change",
  },
  {
    address: "cloudflare_dns_record.site_www",
    path: "proxied",
    step: "#1929 step 1 back",
    before: true,
    after: false,
    reason: "#1929 step 1 back: site_proxied_hosts www -> none takes www off Cloudflare's proxy again",
  },
  {
    address: "cloudflare_dns_record.site_www",
    path: "ttl",
    step: "#1929 step 1 back",
    before: 1,
    after: 60,
    reason: "#1929 step 1 back: a DNS-only www goes back to ttl 60, from the switch in infra/frontend.tf",
  },
  {
    address: "cloudflare_dns_record.site_www",
    path: "modified_on",
    step: "#1929 step 1 back",
    after: KNOWN_AFTER_APPLY,
    reason: "#1929 step 1 back: the record's modified_on, set by Cloudflare when proxied and ttl change",
  },
  // #1929 step 4 (Part 3, step 4 of docs/runbooks/proxy-site-hosts.md): the
  // owner sets site_proxied_hosts from "www" to "both", and the run changes
  // cloudflare_dns_record.site_apex in place and nothing else:
  //   - proxied false -> true (local.site_apex_proxied in infra/frontend.tf);
  //   - modified_on known after apply: a changed proxied leaves it unknown
  //     (5.29.0, internal/services/dns_record/custom.go, ModifyPlan).
  // The apex's ttl is fixed at 1 in infra/frontend.tf, so it does not change,
  // and www stays proxied at ttl 1, so www does not change either. Read from
  // the same source as step 1, nothing else on the apex changes:
  //   - settings keeps its state value, although the apex CNAME is flattened
  //     and Cloudflare says flatten_cname is unavailable on a proxied record.
  //     The config does not set settings, so it is unknown in the plan until
  //     UseNonNullStateForUnknown (schema.go) and then ModifyPlan ("preserve
  //     from state if not explicitly set") copy the state's object, which Read
  //     already filled with ipv4_only, ipv6_only and flatten_cname
  //     (normalizeSettings), so ModifyPlan's CNAME defaults change nothing.
  //     Whatever Cloudflare reports for a proxied apex shows only after the
  //     apply, as a refresh, not as a planned change.
  //   - comment_modified_on keeps its own, because the comment is unchanged;
  //   - tags_modified_on is set to null because there are no tags, as it
  //     already is in state;
  //   - created_on and id are held by plan modifiers; proxiable, meta and
  //     tags are copied from state.
  // "#1929 step 4 back" is the same run the other way (the apex back to
  // DNS-only, "both" to "www": any rollback of the apex): proxied
  // true -> false and modified_on. In a run that moves both names at once
  // ("both" to "none" and back, the certificate procedure in the runbook's
  // "Going back"), www's step and the apex's step are each in the plan, and
  // each is checked on its own record.
  // Both stay here for as long as the apex is proxied, and are deleted only
  // when the apex goes back to DNS-only for good. The runbook's table says
  // the same.
  {
    address: "cloudflare_dns_record.site_apex",
    path: "proxied",
    step: "#1929 step 4",
    before: false,
    after: true,
    reason: "#1929 step 4: site_proxied_hosts www -> both puts the apex behind Cloudflare's proxy",
  },
  {
    address: "cloudflare_dns_record.site_apex",
    path: "modified_on",
    step: "#1929 step 4",
    after: KNOWN_AFTER_APPLY,
    reason: "#1929 step 4: the record's modified_on, set by Cloudflare when proxied changes",
  },
  {
    address: "cloudflare_dns_record.site_apex",
    path: "proxied",
    step: "#1929 step 4 back",
    before: true,
    after: false,
    reason: "#1929 step 4 back: site_proxied_hosts both -> www takes the apex off Cloudflare's proxy again",
  },
  {
    address: "cloudflare_dns_record.site_apex",
    path: "modified_on",
    step: "#1929 step 4 back",
    after: KNOWN_AFTER_APPLY,
    reason: "#1929 step 4 back: the record's modified_on, set by Cloudflare when proxied changes",
  },
  // The audience timer's arming (#1302, FEATURE_FLAG_AMBASSADOR_AUDIENCE_MONTHLY
  // false -> true) applied on 2026-11-28: the owner armed it at 05:14 UTC once
  // both site hosts were proxied (#1929), and the setting read "true" live
  // that morning (az functionapp config appsettings list, that one name).
  // Deleted here, as the header asks; arming or disarming it again reads
  // UNEXPECTED (its test).
  // The sweep's flag applied disarmed (deleted below, 2026-11-01). Keep this
  // one (false -> true) until the arming apply has run too: it is the plan the
  // owner sees when they add SWEEP_VISITOR_SESSIONS to enabled_timers, and this
  // file cannot read what has applied. A disarming plan (true -> false) is
  // deliberately not declared: it shows as UNEXPECTED, which is the prompt to
  // read it. Live "false" on 2026-11-27.
  {
    address: "azurerm_function_app_flex_consumption.hcw",
    path: "app_settings.FEATURE_FLAG_SWEEP_VISITOR_SESSIONS",
    before: "false",
    after: "true",
    reason:
      "#1403: SWEEP_VISITOR_SESSIONS added to enabled_timers, arming the visitor-session sweep",
  },
  // #1469 step 1's create, func_cosmos_db["hcw"] (the Function App's Cosmos
  // Data Contributor role on the hcw database, beside the account-wide
  // grant), applied in run-vUQrQLSGJh4J5HZ2 on 2026-11-04 (HCP Terraform
  // commit status Success on 66118ffd at 03:09Z) and was deleted here.
  // #1469 step 2's delete of the account-wide grant,
  // azurerm_cosmosdb_sql_role_assignment.func_cosmos (its block left
  // infra/cosmos.tf in #1544), applied in run-DvAMt2zE3XU4es4h on 2026-11-04
  // at about 13:55Z, the plan read as that one destroy beside the permanent
  // diff, and was deleted here. The identity keeps func_cosmos_db["hcw"]
  // alone; the rollback is a revert of #1544 with a declared create of the
  // same address.
  // #2140's create, tailscale_domain_verification, applied on 2026-12-05 (merge commit
  // 20be05c; tfc-plan-check run 47583813159 read it as the one DECLARED create beside the
  // permanent diff) and was deleted here; the TXT then answered with Tailscale's value.
  // #1360's create, notes_obsidian_publish, applied on 2026-10-24 (run-bb1XtRGJEbuK1Cec,
  // read as applied by tfc-plan-check with only the known permanent diff besides it) and was
  // deleted here. notes.hybridcloudworks.com then resolved to Cloudflare addresses on 1.1.1.1
  // and answered HTTPS with Server: cloudflare and a CF-RAY (404 until the name is claimed in
  // Obsidian).
  // #1335's two creates, linkie_go and linkie_go_verification, applied on
  // 2026-10-24 (HCP Terraform commit status Success on fb73b30e) and were
  // deleted here. Both records then answered on 1.1.1.1 and 8.8.8.8, the CNAME
  // with app.linkie.bio and the TXT with Linkie's ownership value.
  //
  // Applied and deleted here on 2026-11-01, as the header asks. The plan check
  // on the run for 1ccc72a (run-BN7KzWpfvXom9SFC, read by actions run
  // 41200891363 as the Code Conductor retirement beside the permanent diff and
  // nothing else) listed each of these as "declared, not in this plan", and
  // each is set unconditionally in infra/, so no diff means it is in state:
  // - the Second Brain's brain_records and brain_search creates and its five
  //   BRAIN_* settings, and the Doc Vault's doc_vault create (owner request
  //   2026-10-26);
  // - #1302's CLOUDFLARE_ANALYTICS_TOKEN reference, CF_WEB_ANALYTICS_SITE_TAG
  //   and CF_ACCOUNT_ID as "", and the audience timer's flag catalogued
  //   disarmed; #1403's sweep flag catalogued disarmed and CODER_BROKER_TOKEN's
  //   reference;
  // - alert-timer-overdue's three rows (ambassadorAudienceMonthly,
  //   brainIndexReconcile, sweepVisitorSessions), folded into
  //   TIMER_SCHEDULES_APPLIED above, so a later row is declared against the
  //   query the rule holds today;
  // - #1479's Code Conductor retirement: the two deletes and five CODE_BRAIN_*
  //   removals. The owner confirmed run-BN7KzWpfvXom9SFC on 2026-10-31, and
  //   the plan check read it back as status "applied" on 2026-11-01 (actions
  //   run 41256643007).
  // Kept then, because "not in this plan" cannot tell them from applied: the
  // three arming plans, #953 stage 3's two entries and #1302's Web Analytics
  // site, each a value the owner sets in the workspace. #953 stage 3 and the
  // site (an import since #1923) applied and were deleted on 2026-11-27,
  // above; the arming plans stay.
  //
  // #1530's four declared changes (the Cosmos request-log filter moved into a
  // workspace transformation rule) applied in run-fQRFPxBy7CowV6zG on
  // 2026-11-04 (HCP Terraform commit status Success on d53add0e at 02:57Z)
  // and were deleted here, as the header asks:
  // - the delete of azapi_update_resource.cosmos_data_plane_table (no API
  //   call: destroying an azapi_update_resource leaves the live table as it
  //   is);
  // - the create of azurerm_log_analytics_workspace_table.cosmos_data_plane,
  //   which now owns the table's retention, 90 days as before;
  // - the create of azurerm_monitor_data_collection_rule.workspace_transforms,
  //   the rule that carries the filter;
  // - the create of alert-logs-overquota.
  // The run's fifth change, azurerm_log_analytics_workspace.hcw's
  // data_collection_rule_id "" -> (known after apply), was never declared
  // (the header: an unknown difference cannot be) and was read by hand
  // against the list in the pull request.
  //
  // #1463's github_manifest_window_storage_firewall[0] and #1590's
  // github_arc_run_operator[0] (the two role assignments counted on
  // storage_firewall_remover_enabled and lab_arc_run_command_enabled in
  // infra/oidc.tf) applied: the owner confirmed on 2026-11-27 that both
  // workspace variables are true, and both assignments were read live that
  // day (HCW Storage Firewall Writer for github_manifest_window on the
  // functions storage account, created 2026-11-04; HCW Arc Run Command
  // Operator for github_arc_run on rg-lab-hybrid-prod-cus, created
  // 2026-11-09). Both were deleted here that day, as the header asks; a plan
  // that creates or destroys either now is UNEXPECTED and is read.

  // #1617, PR 1's six creates (github_frontend_deploy, its two `production`
  // environment credentials and HCW Static Web App Deployer on the one site,
  // and the deploy identity's two `production-backend` credentials) applied
  // on 2026-11-09 from the merge of #1633 (HCP Terraform commit status
  // Success on 3ba8f791 at 23:39Z) and were deleted here, as the header asks.
  // The owner then set FRONTEND_DEPLOY_CLIENT_ID from the new identity.
  // PR 2's three deletes applied and were deleted here on 2026-11-27, above.

  // #1612: the admin Search Insights page. Its catalogue plan (the timer's
  // flag "false", the four GSC_* settings at their defaults, and its row on
  // alert-timer-overdue) applied by 2026-11-10: the plan check on the run for
  // 442a24b (actions run 42728440587) printed each of them as "declared, not
  // in this plan". #1918 deleted those entries and folded the row into
  // TIMER_SCHEDULES_APPLIED. The arming plan (false -> true) stays until the
  // owner adds SYNC_SEARCH_CONSOLE to enabled_timers and that run has
  // applied, like the other arming plans (live "false" on 2026-11-27). The
  // owner's own values for the three empty GSC_* settings ("" -> a value)
  // are workspace edits and deliberately not declared: they show as
  // UNEXPECTED and are read by hand, since this file holds no real
  // identifier.
  {
    address: "azurerm_function_app_flex_consumption.hcw",
    path: "app_settings.FEATURE_FLAG_SYNC_SEARCH_CONSOLE",
    before: "false",
    after: "true",
    reason: "#1612: SYNC_SEARCH_CONSOLE added to enabled_timers, arming the twice-daily run",
  },

  // #1777 and #1811: the two switches the owner armed on 2026-11-25,
  // PROPOSAL_STRIP_ENABLED (the yearly clean-up of talk proposals) and
  // CONTENT_ARCHIVE_ENABLED (the yearly content archive), each "false" to
  // "true". The owner confirmed that Terraform run the same day, so both
  // declarations are gone. From here on a plan that changes either setting,
  // in either direction, is read as unexpected and shown to the owner.

  // #1977: the daily clean-up of talk and older-blog pictures the image
  // mirror downloaded that no record names any more
  // (functions/src/lib/timers/mirror-image-cleanup.js). The plan after the
  // merge adds the cleanupUnusedMirrorImages timer's flag, disarmed, its
  // delete switch at "false" (a dry run even once the timer is armed), and
  // one row to alert-timer-overdue's datatable. Delete those three once that
  // run has applied, and fold the row into TIMER_SCHEDULES_APPLIED above.
  // The arming plan (false -> true) stays until the owner adds
  // CLEANUP_UNUSED_MIRROR_IMAGES to enabled_timers and that run has applied.
  // Turning the delete switch on ("false" -> "true") is a decision of its
  // own, after the dry-run counts have been read, and is not declared here.
  {
    address: "azurerm_monitor_scheduled_query_rules_alert_v2.timer_overdue",
    path: "criteria[0].query",
    before: overdueQuery(TIMER_SCHEDULES_APPLIED),
    after: overdueQuery([
      ...TIMER_SCHEDULES_APPLIED,
      ["cleanupUnusedMirrorImages", "1d", "2026-01-01 05:15"],
    ]),
    reason: "#1977: alert-timer-overdue watches cleanupUnusedMirrorImages (daily 05:15 UTC)",
  },
  {
    address: "azurerm_function_app_flex_consumption.hcw",
    path: "app_settings.FEATURE_FLAG_CLEANUP_UNUSED_MIRROR_IMAGES",
    before: undefined,
    after: "false",
    reason: "#1977: the daily mirror image clean-up catalogued, disarmed",
  },
  {
    address: "azurerm_function_app_flex_consumption.hcw",
    path: "app_settings.MIRROR_IMAGE_CLEANUP_DELETE",
    before: undefined,
    after: "false",
    reason: "#1977: the mirror image clean-up's delete switch, off (dry run)",
  },
  {
    address: "azurerm_function_app_flex_consumption.hcw",
    path: "app_settings.FEATURE_FLAG_CLEANUP_UNUSED_MIRROR_IMAGES",
    before: "false",
    after: "true",
    reason: "#1977: CLEANUP_UNUSED_MIRROR_IMAGES added to enabled_timers, arming the daily dry run",
  },

  // Aikido security findings (Health page tab, Dashboard item, Telegram):
  // two Key Vault references and the region. The references resolve once
  // the owner seeds the two secrets on the Keys tab (expected-unresolved.js
  // lists them until then). Delete these three once the run has applied.
  {
    address: "azurerm_function_app_flex_consumption.hcw",
    path: "app_settings.AIKIDO_CLIENT_ID",
    before: undefined,
    after: "@Microsoft.KeyVault(SecretUri=https://kv-site-prod-cus-01.vault.azure.net/secrets/AIKIDO-CLIENT-ID)",
    reason: "Aikido: the Key Vault reference for the read-only API app's client id",
  },
  {
    address: "azurerm_function_app_flex_consumption.hcw",
    path: "app_settings.AIKIDO_CLIENT_SECRET",
    before: undefined,
    after: "@Microsoft.KeyVault(SecretUri=https://kv-site-prod-cus-01.vault.azure.net/secrets/AIKIDO-CLIENT-SECRET)",
    reason: "Aikido: the Key Vault reference for the read-only API app's client secret",
  },
  {
    address: "azurerm_function_app_flex_consumption.hcw",
    path: "app_settings.AIKIDO_REGION",
    before: undefined,
    after: "eu",
    reason: "Aikido: the workspace's region, var.aikido_region's default",
  },
  // Tailscale (#2140): the two Key Vault references for the read-only OAuth
  // client the Tailscale card's Test signs in with. They resolve once the
  // owner seeds the two secrets on the Keys tab (expected-unresolved.js lists
  // them until then). Delete these two once the run has applied.
  {
    address: "azurerm_function_app_flex_consumption.hcw",
    path: "app_settings.TAILSCALE_CLIENT_ID",
    before: undefined,
    after: "@Microsoft.KeyVault(SecretUri=https://kv-site-prod-cus-01.vault.azure.net/secrets/TAILSCALE-CLIENT-ID)",
    reason: "Tailscale: the Key Vault reference for the read-only OAuth client's id",
  },
  {
    address: "azurerm_function_app_flex_consumption.hcw",
    path: "app_settings.TAILSCALE_CLIENT_SECRET",
    before: undefined,
    after: "@Microsoft.KeyVault(SecretUri=https://kv-site-prod-cus-01.vault.azure.net/secrets/TAILSCALE-CLIENT-SECRET)",
    reason: "Tailscale: the Key Vault reference for the read-only OAuth client's secret",
  },
  // Speaking email intake (#2163): the Key Vault reference for the shared
  // secret the inbound mail service sends. It resolves once the owner seeds
  // SPEAKING-INTAKE-SECRET on the Keys tab (expected-unresolved.js lists it
  // until then). Delete this once the run has applied.
  {
    address: "azurerm_function_app_flex_consumption.hcw",
    path: "app_settings.SPEAKING_INTAKE_SECRET",
    before: undefined,
    after: "@Microsoft.KeyVault(SecretUri=https://kv-site-prod-cus-01.vault.azure.net/secrets/SPEAKING-INTAKE-SECRET)",
    reason: "Speaking email intake: the Key Vault reference for the inbound mail service's shared secret",
  },
  // Session Catalog (#2161): its own Cosmos DB container, one more entry in
  // infra/cosmos-containers.json, which the for_each in infra/cosmos.tf turns
  // into a create. Delete this entry once the run has applied.
  {
    address: 'azurerm_cosmosdb_sql_container.hcw["session_catalog"]',
    action: "create",
    reason: "#2161: the Session Catalog's own container, session_catalog",
  },
];

/** The keys an update must carry for its values to be printed safely. */
const MARKERS = [
  "before",
  "after",
  "after_unknown",
  "before_sensitive",
  "after_sensitive",
];

/** address -> the paths an update there may change, whatever the values. */
function toleratedPaths() {
  const tolerated = new Map();
  for (const { address, attribute } of EXPECTED.updated) {
    if (!tolerated.has(address)) tolerated.set(address, new Set());
    tolerated.get(address).add(formatPath(["app_settings", attribute]));
  }
  return tolerated;
}

/**
 * The UNEXPECTED lines for one update (#719): every difference that is
 * neither tolerated nor declared.
 */
function checkUpdate(change, { tolerated, declared, matched, pending, secrets }) {
  const address = change.address;
  const absent = MARKERS.filter((key) => !Object.hasOwn(change.change, key));
  if (absent.length > 0) {
    // Without the markers there is no telling which values are secret, and
    // the report is published. So it stops rather than guessing.
    throw new Error(
      `${address}: update has no ${absent.join(", ")}, so its values cannot be printed safely`,
    );
  }
  const differences = attributeChanges(change.change);
  if (differences.length === 0) {
    // Terraform plans an update, and nothing this checker can see differs.
    // That is not evidence of a harmless change, so it is not passed.
    return [
      `${address}: update, but no attribute differs between before and after. Read this change in the plan.`,
    ];
  }
  const lines = [];
  for (const difference of differences) {
    if (tolerated.get(address)?.has(difference.path)) continue;
    // Which declarations cover it, and whether that can be told yet, is
    // lib/plan-declarations.mjs's (#1929); an uncovered difference is named.
    const line = `${address}: update ${difference.path}: ${describeDifference(difference, secrets)}`;
    if (!coverDifference({ declared, matched, pending }, address, difference, line)) lines.push(line);
  }
  return lines;
}

/** Whether a replacement is one of the expected or conditional azapi ones. */
function isToleratedReplacement(address, expectedReplaced) {
  return (
    expectedReplaced.has(address) ||
    CONDITIONAL_REPLACED.includes(baseAddress(address))
  );
}

/**
 * The UNEXPECTED lines for one change that is not a no-op: none for a
 * tolerated replacement or a declared create or delete, the update's own
 * differences for an update, and the action itself otherwise.
 */
function checkChange(change, action, context) {
  const { address } = change;
  if (
    action === "replace" &&
    isToleratedReplacement(address, context.expectedReplaced)
  )
    return [];

  // Every attribute of an update, not only app_settings (#719). Anything
  // changing beyond the one known app setting and what a pull request has
  // declared is exactly the drift that hides beside the trio, so it is named
  // rather than waved through on the address alone.
  if (action === "update") return checkUpdate(change, context);

  // A create or a delete can be declared too (#816), by address and action
  // alone. There are no values to match, so the address is exact.
  const declaration = findDeclaredAction(context.declared, address, action);
  if (declaration) {
    context.matched.add(declaration);
    return [];
  }
  return [`${address}: ${action}`];
}

/**
 * Compare a parsed plan against EXPECTED and DECLARED.
 *
 * `declared` defaults to `DECLARED` and is a parameter so the tests can supply
 * their own.
 *
 * @param {object} plan `terraform show -json` output
 * @returns {{ok: boolean, unexpected: string[], missing: string[],
 *            declared: object[], unused: object[]}}
 *   `declared` lists the declarations this plan matched. `unused` lists those
 *   it did not, which the caller reports without failing.
 */
export function checkPlan(plan, { declared = DECLARED } = {}) {
  if (!plan || typeof plan !== "object") {
    throw new Error("plan is not an object");
  }
  // `resource_changes` is absent from a genuinely empty plan, which is valid.
  const changes = plan.resource_changes ?? [];
  if (!Array.isArray(changes)) {
    throw new Error("plan.resource_changes is not an array");
  }

  const expectedReplaced = new Set(EXPECTED.replaced);
  const matched = new Set();
  const context = {
    expectedReplaced,
    tolerated: toleratedPaths(),
    declared,
    matched,
    pending: [],
    secrets: secretsOf(plan),
  };

  const unexpected = [];
  const seen = new Set();

  for (const change of changes) {
    const actions = actionsOf(change);
    const action = classify(actions);
    for (const note of sideEffects(change, actions)) {
      // A declared import passes (#1923); every other side effect, and an
      // import nobody declared, is named.
      const declaredImport =
        note === IMPORT_NOTE &&
        findDeclaredAction(declared, change.address, "import");
      if (declaredImport) matched.add(declaredImport);
      else unexpected.push(`${change.address}: ${note}`);
    }
    if (action === "no-op") continue;
    seen.add(change.address);
    unexpected.push(...checkChange(change, action, context));
  }

  // An expected change that has STOPPED appearing matters too: it means the
  // workaround is no longer running, and the AzureWebJobsStorage strip is what
  // stands between the app and a connection string it must not have (T-511).
  const missing = [...expectedReplaced].filter((address) => !seen.has(address));

  // A step's declarations stand or fall together (#1929); settleSteps in
  // lib/plan-declarations.mjs says what that adds to the report.
  const steps = settleSteps(declared, matched, context.pending);
  unexpected.push(...steps.unexpected);

  return {
    ok: unexpected.length === 0 && missing.length === 0,
    unexpected,
    missing,
    declared: steps.credited,
    unused: steps.unused,
  };
}

/** The plan in a file, or why there is none. */
function readPlan(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (err) {
    return { problem: `could not read a plan from ${path}: ${err.message}` };
  }
  try {
    return { plan: JSON.parse(text) };
  } catch {
    // The parser's own message quotes the text around the fault, and a plan
    // holds secrets in plaintext, so it is not printed.
    return {
      problem: `${path} is not valid JSON, so no plan could be read from it.`,
    };
  }
}

function main(argv) {
  const path = argv[2];
  if (!path) {
    console.error("usage: node scripts/assert-expected-plan.mjs <plan.json>");
    console.error("  produce it with: terraform show -json tfplan > plan.json");
    return 2;
  }

  const { plan, problem } = readPlan(path);
  if (problem) {
    console.error(problem);
    return 2;
  }

  let result;
  try {
    result = checkPlan(plan);
  } catch (err) {
    console.error(`malformed plan: ${err.message}`);
    return 2;
  }

  if (result.ok) {
    console.log(
      result.declared.length === 0
        ? "plan matches the expected permanent diff and nothing else."
        : "plan matches the expected permanent diff and its declared changes, and nothing else.",
    );
    for (const line of declarationLines(result)) console.log(line);
    return 0;
  }

  for (const line of declarationLines(result)) console.error(line);
  for (const line of result.unexpected) {
    console.error(`UNEXPECTED  ${line}`);
  }
  for (const address of result.missing) {
    console.error(
      `MISSING     ${address}: expected to be replaced every apply. If #29149 has closed, ` +
        "remove the azapi pair and this script together.",
    );
  }
  console.error("");
  console.error(
    "Do not approve this plan on the shape of the summary line. Read each change.",
  );
  return 1;
}

// Only run when invoked directly, so the exports above stay importable.
if (process.argv[1] && process.argv[1].endsWith("assert-expected-plan.mjs")) {
  process.exit(main(process.argv));
}
