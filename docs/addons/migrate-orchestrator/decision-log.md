# Decision records

MigrateOrchestrator keeps **one** numbered log of decision records (ADRs,
short documents that each record one design decision and why it was made),
shared by the App and this AddOn. That log is in the App's section of this
site, at [MigrateOrchestrator App, decision records](../../apps/migrate-orchestrator/decisions/index.md),
with the owner's decisions listed in its
[decision log](../../apps/migrate-orchestrator/decision-log.md). This page does
not copy any record: it lists the ones that shape the lab edition and links
each to the shared log.

*Until 2026-12-21 the AddOn kept copies of these records in its own `docs/adr/`
folder. The copies were removed when the AddOn's documentation moved here, so
there is one copy of each record, in the shared log.*

## Records that shape this edition

| Record | What it decides for the lab edition |
| --- | --- |
| [ADR-0008](../../apps/migrate-orchestrator/decisions/0008-hard-edition-boundary-the-demo-cannot-construct-an-azure-provider.md) | The lab edition cannot build a connection to Azure at all; a test in the AddOn (`tests/security/edition-boundary.test.mjs`) holds it to that |
| [ADR-0011](../../apps/migrate-orchestrator/decisions/0011-uploads-are-never-persisted-and-every-demo-conclusion-carries-an-evidence-state.md) | Uploads are never stored, and every conclusion says how sure it is and what evidence it rests on |
| [ADR-0017](../../apps/migrate-orchestrator/decisions/0017-three-deployables-and-the-planned-repository-split.md) | Three things are deployed separately, which led to the split into two repositories |
| [ADR-0023](../../apps/migrate-orchestrator/decisions/0023-guided-lab-handoff-with-one-time-bundle-tokens.md) | The guided lab receives a visitor's results through a one-time token ([Guided lab (Coder)](coder.md)) |
| [ADR-0027](../../apps/migrate-orchestrator/decisions/0027-two-public-repositories-app-and-addon.md) | Two public repositories, the App and the AddOn |
| [ADR-0028](../../apps/migrate-orchestrator/decisions/0028-appliance-upstream-web-front-downstream.md) | The App is upstream: the engine is written there and the AddOn adopts its releases |
| [ADR-0029](../../apps/migrate-orchestrator/decisions/0029-node-26-runtime-floor.md) | Node 26 is the lowest Node version both repositories run on |
| [ADR-0030](../../apps/migrate-orchestrator/decisions/0030-web-front-edition-runs-as-a-site-pane.md) | The website frames the lab edition as a sandboxed pane at `/tools/migration`, instead of installing the UI package; the AddOn adopts the App's release files by address and checksum |

## Notes the AddOn's copy of ADR-0028 carried

The AddOn's copy of ADR-0028 had two notes under item 5 that the shared record
does not have. They are kept here word for word, so nothing was lost when the
copy was removed. (Folding them into the shared record is a change to the App's
section, left for a separate pull request.)

> Amended 2026-10-11 (upstream ADR-0030): consequence 4's interim contract is retired. `_Addon` pins the two package tarballs
> attached to `_App`'s GitHub Release of the chosen `v*` tag by URL, with their integrity hash in `package-lock.json`;
> `core-update.yml` bumps the tag and re-locks. No sibling checkout, no `APP_REF`, no registry on the path. The Cloud
> Assessor and NetworkEyes pairs use the same method (a release wheel pinned by URL and sha256).
>
> Note, 2026-10-31 ([pull request 58](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/pull/58), this edition only): the decision in item 3 stands; how it is enforced
> changed. The `compatible` / `needs-adaptation` label comes from the bump job, which runs the new upstream code, so it
> is not trusted and no longer turns auto-merge on. With `CORE_AUTOMERGE=true`, auto-merge is turned on for every bump
> pull request, and GitHub merges only a bump whose required checks pass on that pull request; auto-merge waits for
> them. The required checks are that independent gate: they cover the compatibility check's suites and the repository's
> other required checks, and they run again on the pull request itself. A bump that really breaks this edition fails
> them and does not merge until it is fixed. The label can also say `needs-adaptation` after a one-off failure in the
> bump job (its compatibility step is allowed to fail), and such a bump merges once its own checks pass; select
> **Disable auto-merge** on the pull request to hold one.

The other differences between the AddOn's copies and the shared records were
only the status lines the shared records add, links the App rewrote to point at
this site, a local folder path the App took out of ADR-0027, and a note on ADR-0029 that the shared record has and the copy did
not.

## Other numbers you may meet

The "ADR-0032 / LAB-5" that the Coder template cites is the website's own
lab-host decision, not part of this numbering.

## Writing a new decision record

A decision that concerns the AddOn is written in the shared log, in the
website repository's `docs/apps/migrate-orchestrator/decisions/` folder, with
the next number in the shared sequence (**0036** at the time of the move),
added to that folder's index and to the site's navigation, in a pull request in
the website repository. If it shapes the lab edition, add a row to the table
above in the same pull request.
