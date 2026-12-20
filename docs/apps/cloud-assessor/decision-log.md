# Decision log

The owner's decisions about the Cloud Assessor App, newest first, with the
date each was made. The record of each question, with its full reasoning,
is in the App's
[REVIEW.md](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/REVIEW.md)
(the file of questions only the owner can answer) and the matching item in
[TODO.md](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/TODO.md).
This page is the short list; when the two disagree, REVIEW.md wins.

## Decisions of 2026-12-20

Five decisions made by the owner on the same day, recorded in the App's
REVIEW.md.

| Decision | What it means |
| --- | --- |
| **qlty is kept and connected.** | qlty is a code-quality service. Its cloud check had errored on every commit with a log only a signed-in account could read (R-008). The owner keeps it: a CI job in the App now runs qlty itself, and the owner reconnects the project in Qlty Cloud. |
| **The wiki is retired; the documentation lives on this site.** | The App's GitHub wiki "does not exist anymore", and the App has no documentation folder of its own. Long-form documentation, such as the pages in this section, lives on [docs.hybridcloudworks.com](https://docs.hybridcloudworks.com/). This replaces the plan in R-007, T-029 and T-030 to write wiki pages. The Cloud Assessor App is the first App to move. |
| **`dependency-review` becomes a required check now; `pip-audit` later.** | `dependency-review` checks each pull request for new dependencies with known vulnerabilities. It is to be added to the required checks of the App's `Protect main` ruleset (its list of merge rules) now; that ruleset change is the owner's step and is not done yet (T-006). `pip-audit`, which checks the installed packages against vulnerability databases, is to be made required later. |
| **R-002 stays open.** | No test subscription or read-only access is provisioned yet. See [Azure access requirements](azure-access-requirements.md). |
| **No management-group traversal in version 1.** | The appliance assesses the subscriptions and resource groups listed in `CA_SCOPES`, and does not walk management groups or a whole tenant ([T-027](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/TODO.md#t-027--implement-azure-scope-enumeration-and-the-identity-collector)). |

## Earlier decisions

| Date | ID | Decision |
| --- | --- | --- |
| 2026-12-18 | [R-006](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/REVIEW.md#r-006--assessment-output-data-classification-is-undecided) | Assessment inputs and outputs are **client confidential**: memory only, no real-environment fixtures, logs with counts and codes only, subscription ids hashed in the report summary. Opening the results routes stays a separate owner step. See [Data handling](data-handling.md). |
| 2026-12-18 | [R-005](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/REVIEW.md#r-005--benchmark-framework-content-usage-rights-are-unconfirmed) | Framework content is **paraphrased and credited, never copied**. A working rule of the owner's, not a permission from the FinOps Foundation or Microsoft; reopened if either states other terms. Reference links stay `[VERIFY]` until the owner confirms each. |
| 2026-11-14 | (README) | The project needs **Python 3.15.2 or a later 3.15 release**. |
| 2026-10-25 | [R-004](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/REVIEW.md#r-004--third-party-integration-adoption-is-not-approved) | **All three proposed third-party integrations are declined** (see "Integration evaluations" below). Recorded in REVIEW.md on 2026-12-20. |
| 2026-10-25 | [R-003](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/REVIEW.md#r-003--license-and-repository-visibility) | The licence is **MIT** and the repository is **public** (confirming the interim choice of 2026-10-10). |
| 2026-10-25 | [#33](https://github.com/saulpatinojr/HCW-CloudAssessor_App/issues/33) | **One version** for the engine, the appliance and the image; one `vX.Y.Z` tag publishes all three. |
| 2026-10-24 | [R-009](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/REVIEW.md#r-009--anonymous-appliance-results-versus-entra-token-validation) | **Results must be authenticated** (option b): every route except the health check needs a Microsoft Entra ID token when sign-in is on, and the `CA_PUBLIC_RESULTS` release gate stays as a second lock. Not yet tested against a real tenant. |
| 2026-10-10 | [T-011](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/TODO.md#t-011--define-the-azure-credential-handling-standard) | **Managed identity only**: no client secret, certificate or password; password-style variables stop the appliance at startup. |
| 2026-10-09 | [R-001](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/REVIEW.md#r-001--assessment-deliverable-format-is-undefined) | **The deliverable** is a web pane plus Markdown, JSON, CSV and a zip bundle, for client engineers. The appliance runs continuously against the client's own scope; the lab edition is point-in-time from an upload. Azure is the only target platform. See [Assessment scope](assessment-scope.md). |

## Integration evaluations

Three issues proposed building on existing tools instead of, or beside, the
App's own collectors and criteria. Each was to get a short evaluation spike
(a time-boxed trial) before a decision:

| Issue | Proposed tool | Spike |
| --- | --- | --- |
| [#1](https://github.com/saulpatinojr/HCW-CloudAssessor_App/issues/1) | Azure Quick Review (AzQR) | [T-020](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/TODO.md#t-020--evaluation-spike-quick-review--azqr-integration) |
| [#2](https://github.com/saulpatinojr/HCW-CloudAssessor_App/issues/2) | Zero Trust Assessment and Prowler | [T-021](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/TODO.md#t-021--evaluation-spike-zero-trust-assessment-and-prowler-integration) |
| [#3](https://github.com/saulpatinojr/HCW-CloudAssessor_App/issues/3) | Azure Governance Visualizer | [T-022](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/TODO.md#t-022--evaluation-spike-governance-visualizer-integration) |

**All three were declined on 2026-10-25**, with the owner's approval (row A5
in [HCW-HybridCloudWorks#1373](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1373)).
The issues were closed as "not planned", and **no spike was run**, so there
are no findings to report. No third-party tool is run, copied, forked or
reimplemented by the App, so no licence review was needed. Proposing one of
these tools again would be a new decision.
