# Assessment scope

This page says what the Cloud Assessor measures, what it hands back, who it
is for and how often it runs. Most of it comes from one owner decision,
R-001, made on 2026-10-09 and recorded in the App's
[REVIEW.md](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/REVIEW.md#r-001--assessment-deliverable-format-is-undefined).

## What it measures

The assessment checks an Azure estate against three published sets of
recommended practice (frameworks):

| Framework | What it looks at |
| --- | --- |
| FinOps Foundation Framework | Cost visibility, allocation, optimisation and how the cost practice is run |
| Azure Well-Architected Framework, Cost Optimization pillar | Cost-focused architecture review points |
| Zero Trust security principles | Identity, network and workload security posture |

**Azure is the only target.** AWS, Google Cloud and Oracle Cloud are out of
scope and not planned (R-001).

The checks themselves are in a criteria catalog, a data file shipped inside
the engine:
[`criteria.json`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/packages/cloud-assessor-core/catalog/criteria.json).
On `main` (catalog version 1.1.0, read on 2026-12-20) it holds 25 criteria:
7 FinOps, 7 Well-Architected cost and 11 Zero Trust. Each criterion has an
id, a framework and pillar, a severity, the Azure resource types it applies
to, the checks that decide it, a remediation and a reference link. The
criteria are written in the project's own words and credited to their
source, never copied (owner decision R-005, 2026-12-18; see the
[decision log](decision-log.md)). Every reference link stays marked
`[VERIFY]` until the owner confirms it.

## What it does not see yet

- **Identity posture.** The Zero Trust identity criteria need Microsoft
  Graph (Entra ID) reads and role-assignment reads, which the appliance does
  not do in this version. Those criteria come back as `unknown` in both
  editions until
  [TODO.md T-033](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/TODO.md#t-033--microsoft-graph-reads-for-the-identity-posture-criteria)
  is built.
- **Management groups and whole tenants.** The appliance reads whole
  subscriptions or single resource groups only. The owner decided on
  2026-12-20 that version 1 has no management-group traversal
  ([TODO.md T-027](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/TODO.md#t-027--implement-azure-scope-enumeration-and-the-identity-collector)).
- **Anything without evidence.** When the engine cannot read what a check
  needs, the criterion is `unknown`. An unknown lowers **coverage** (how much
  of the catalog could be judged), never the **score**. So a low coverage
  means "not enough evidence", not "failing".

## What it produces

R-001 fixed the deliverable as a web pane plus Markdown, JSON, CSV and a zip
bundle; the bundle also carries `NOT-AN-AUDIT.md`. All are made by the
engine
([`report/bundle.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/packages/cloud-assessor-core/src/cloud_assessor_core/report/bundle.py)):

| Output | What it is |
| --- | --- |
| The pane | The web page that shows the scorecards and findings |
| `report.md` | The report as Markdown, for reading |
| `report.json` | The full result, for tools |
| `findings.csv` | One row per finding, for a spreadsheet |
| `NOT-AN-AUDIT.md` | A notice that the result is an engineering review, not an audit |
| `bundle.zip` | The four files above (`report.md`, `report.json`, `findings.csv`, `NOT-AN-AUDIT.md`) in one download |

**Scoring.** Each pillar gets a score out of 100: the weighted share of the
judged findings that passed. Severity sets a finding's weight (critical 4,
high 3, medium 2, low 1), and each pillar has its own weight in
[`scoring.json`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/packages/cloud-assessor-core/catalog/scoring.json).
A request may adjust pillar weights, but each is held between 0 and 10
([`score.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/packages/cloud-assessor-core/src/cloud_assessor_core/score.py)).

## Who reads it, and how often it runs

- **Readers:** client engineers (R-001).
- **The appliance** runs continuously. A timer collects and assesses the
  client's own scope every `CA_REFRESH_MINUTES` minutes (60 by default) and
  replaces the previous result in memory.
- **The lab edition** is point-in-time: one assessment per uploaded export,
  kept for at most 120 minutes.

## Who may see results

Results carry the client's resource ids and spend, so the appliance keeps
them behind two locks:

1. **Sign-in.** Every route except the health check needs a Microsoft Entra
   ID access token when sign-in is turned on (owner decision R-009,
   2026-10-24).
2. **The release gate.** The results routes answer
   `403 results_not_public` until `CA_PUBLIC_RESULTS` is `true`. It is
   `false` today, and setting it to `true` is a separate owner step that has
   not been taken.

[Data handling](data-handling.md) says how the data itself is treated.
