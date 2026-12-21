# Lab edition

The website carries a small **lab edition** of Cloud Crawler, the
[Cloud Crawler add-on](../../addons/cloud-crawler/index.md). Anyone can try it at
[hybridcloudworks.com/tools/cloud-crawler](https://hybridcloudworks.com/tools/cloud-crawler), with no Azure access and
nothing to install.

## What it is

The lab edition runs this App's engine (`cloud-crawler-core`) unchanged, installed from this App's release wheel and
pinned by address and checksum. A visitor uploads the evidence (an Azure Resource Graph export, a Terraform state or a
Terraform plan), picks the starter decision or writes their own claims, and gets the same four verdicts this App gives:
`supported`, `contradicted`, `unknown` or `not-applicable`, resource by resource, with a score and a coverage figure.

## What it cannot do

- **It cannot reach Azure.** It cannot build an Azure credential and refuses to start where Azure offers one. It never
  talks to Azure MCP Server; it reads only the files it is handed.
- **It keeps no ledger.** There are no stored decision records, contradictions or review proposals: each check stands
  alone, lives in memory for two hours (or until the visitor deletes it) and is shown only to the browser that sent it.
- **It has hard limits**: up to 5 files and 5 MB per check, 5,000 rows, 200 results and 64 MB held at once, 10 uploads
  per visitor every 10 minutes.
- **It is not production**, and every result says it is not an audit.

The website integrates only with the lab edition, never with this App
([decision record 0003](decisions/0003-the-addon-never-calls-azure.md)). The lab edition's own user guide, HTTP API,
threat model, runbook and decision records are in the [Cloud Crawler add-on](../../addons/cloud-crawler/index.md)
section.
