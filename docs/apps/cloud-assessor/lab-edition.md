# Lab edition

The website carries a small **lab edition** of the Cloud Assessor, the
[Cloud Assessor add-on](../../addons/cloud-assessor/index.md). Anyone can try it at
[hybridcloudworks.com/tools/cloud-assessment](https://hybridcloudworks.com/tools/cloud-assessment), with no Azure
access and nothing to install.

## What it is

The lab edition runs the same engine (`cloud-assessor-core`) and the same criteria catalogue as this App. Instead of
reading Azure, it takes a file the visitor uploads: an Azure Resource Graph export (the list of resources and their
settings that `az graph query` or the portal can save), or the built-in fictional sample. It scores that export
against the FinOps, Well-Architected cost and Zero Trust criteria and hands back the scorecards, the findings and a
download of four files. The engine reaches it as this App's release wheel, pinned by address and checksum, so the lab
only ever runs an engine this App has released.

## What it cannot do

- **It cannot reach Azure.** It installs no cloud SDK and refuses to start where Azure offers an identity, so it reads
  only what is uploaded.
- **It cannot see what an export does not carry**: spend and forecasts, budgets, role assignments, diagnostic
  settings, policy compliance and Defender plans. The criteria that need them answer `unknown`, which lowers coverage,
  never the score. This App also reads Cost Management, so spend data is within its reach.
- **It keeps nothing.** A result lives in memory for two hours (or until the visitor deletes it), and is shown only to
  the browser that uploaded it.
- **It has hard limits**: 5 MB and 5,000 rows per upload, 200 results held at once, 10 uploads per visitor every 10
  minutes.
- **It is not production**, and every report says it is not an audit.

The lab edition's own user guide, threat model, runbook and decision records are in the
[Cloud Assessor add-on](../../addons/cloud-assessor/index.md) section.
