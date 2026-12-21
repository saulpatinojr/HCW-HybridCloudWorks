# ADR-0021: Rule refresh from Microsoft Learn

*A decision record of the MigrateOrchestrator App and AddOn (one shared, numbered log). Moved from `docs/adr/ADR-0021-rule-refresh-from-microsoft-learn.md` in the App repository on 2026-12-20; see the [decision records](../decisions/index.md).*

**Status:** Accepted · **Date:** 2026-10-03

## Context
Rules were authored from documentation knowledge with retrieval dates but no mechanism to detect drift from Microsoft Learn.

## Decision
`parseLearnMoveSupport` parses the Learn move-support tables; `diffRulesAgainstMatrix` compares them with `rules/azure`;
`scripts/refresh-rules-from-learn.mjs` writes `rules/reports/learn-diff.{json,md}`; `rules-refresh.yml` runs weekly and
opens a PR carrying the report. **Rules are never changed automatically** — a human applies accepted changes through the
authoring tool, bumps versions and re-snapshots.

## Consequences
Drift is visible within a week; the parser is tested offline with fixtures; the source path in the azure-docs repository is
marked [VERIFY] and the script accepts `--from <file>` for offline runs.

## Amendment (2026-11-18)
The source is the article `articles/azure-resource-manager/management/move-support-resources.md`; the include-file path
answered 404 and was removed, so the path is no longer marked [VERIFY]. The article's tables sit inside quote blocks, which
the parser now reads. A run that parses 0 rows exits with an error and writes no report, because an empty matrix otherwise
reads as agreement. A plain "Yes" for resource group or subscription move under a section note that links move guidance is
treated as `conditional`, matching the rule that any qualifier makes a Learn cell conditional.

## Amendment (2026-11-23)
A disagreement that a person has reviewed and decided to keep is recorded in `rules/reports/learn-diff-reviewed.json` with
its reason and a link to the decision (issue 132). The report still lists every disagreement, but new ones come first and
reviewed ones carry their reason, so a new row is not lost among rows that were already decided. A decision is keyed on the
rule, the field and both values, so it never covers a difference that appeared later. Rules are still never changed
automatically, and the file is edited by a person only.
