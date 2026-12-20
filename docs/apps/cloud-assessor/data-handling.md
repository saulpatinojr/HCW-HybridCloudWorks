# Data handling

An assessment reads a client's resource inventory and spend, so its inputs
and outputs belong to the client. This page says how that data is
classified, where it is kept, how long, and what is removed before anything
is written to a log or a report.

## The classification: "client confidential"

The owner decided on 2026-12-18 (R-006 in the App's
[REVIEW.md](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/REVIEW.md#r-006--assessment-output-data-classification-is-undecided))
that assessment inputs and outputs are **client confidential**. A
classification is a label that says how carefully a kind of data must be
handled; this one means the data belongs to the client and is shown only to
people the client allows.

It covers:

- **Inputs:** the live inventory from Resource Graph and the cost evidence
  from Cost Management.
- **Outputs:** `report.json`, `report.md`, `findings.csv` and the zip
  bundle.

## The handling rules

These rules came with the decision, and the code already follows them:

| Rule | How the App keeps it |
| --- | --- |
| Held in memory only | The appliance keeps the latest result in memory, replaces it on every refresh and loses it on restart. Nothing is written to disk ([`refresh.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/src/cloud_assessor_appliance/refresh.py)). |
| No fixture from a real environment | Test and sample files are made up. Samples use the placeholder subscription `00000000-0000-0000-0000-000000000001` and `hcw-sample-*` names, and [`tests/security/test_no_secrets.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/tests/security/test_no_secrets.py) fails on credential-shaped text or another subscription id. `.gitignore` and that test also refuse `assessment-output/` and `*.report.json` files. |
| Logs carry counts and codes only | Every log line goes through one writer, which refuses visitor data and scrubs anything that looks like an identifier ([`redaction.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/packages/cloud-assessor-core/src/cloud_assessor_core/redaction.py), [`security/logging.py`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/src/cloud_assessor_appliance/security/logging.py)). The Azure SDK's own loggers are silenced. Sign-in failures log a status and a number, never a token or a claim. |
| Subscription ids hashed in the report summary | `report.json` lists the assessed subscriptions as hashes (`scope.subscriptions`). Full ids appear only inside the resource ids the findings are about. |

Every bundle also carries `NOT-AN-AUDIT.md`, which tells the reader that the
result is an engineering review, not an audit.

## Who may read results

The decision did **not** open the results. Two separate locks stay in place:

1. The release gate: the results routes answer `403 results_not_public`
   while `CA_PUBLIC_RESULTS` (and Terraform's `public_results`) is `false`,
   which is the default and today's setting.
2. Sign-in: setting the gate to `true` is refused unless Microsoft Entra ID
   sign-in is on as well (R-009).

Opening the results, and removing the "not production" labels, are separate
owner steps that have not been taken.

## Where the framework text comes from

A related rule covers the criteria rather than client data. The owner
decided on 2026-12-18 (R-005) that criteria from the FinOps Foundation and
Microsoft frameworks are paraphrased and credited, never copied word for
word, in code, documentation or reports. The catalog's `text` field is that
paraphrase, each criterion records its source link and the date it was read
(`retrievedOn`), and the App's
[`NOTICE`](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/NOTICE)
file carries the credit and trademark lines. This is the owner's own working
rule; no written permission from either organisation has been obtained.

## The lab edition

The lab edition handles a visitor's uploaded export the same way: in memory,
for at most 120 minutes, tied to an owner token that only the uploader holds,
with the same content-free log writer and `NOT-AN-AUDIT.md` in every bundle.
Its own repository,
[HCW-CloudAssessor_AddOn](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn),
holds those rules and their tests.
