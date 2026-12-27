# Product overview

Cloud Crawler keeps an architecture team honest. The team writes down a decision, for example "our production databases
are zone-redundant", and states it as a claim a program can check. Cloud Crawler then compares each claim with what
Azure reports and says whether the claim still holds.

> **First slice, not production.** The program reports `"production": false` on `GET /api/health`. Read [Known limitations](known-limitations.md) before relying on any answer.

## The idea in four steps

1. **Collect evidence.** Azure facts come in as evidence records: from an Azure Resource Graph export, a Terraform state or a Terraform
   plan you hand in, or from Azure MCP Server 3.0.0 through the standard collection sequence. Each record keeps where it came from, a hash of
   the original, and an expiry time. Azure MCP Server's own list gives each resource's name, type and region only, so checks
   of settings need one of the files. Secrets and personal values are redacted as the record arrives.
2. **Write decisions with claims.** A decision record (an ADR, a short written design decision) lists its claims. A claim
   names a detector (a fixed, rule-based check), the kind of resources it covers, and the expectation, such as "equals
   `true`" or "is one of these regions".
3. **Evaluate drift.** The drift engine runs each claim's detector over the current evidence and gives one verdict per
   claim and resource: `supported`, `contradicted`, `unknown` or `not-applicable`. The decision gets a score and a
   coverage figure.
4. **Review what changed.** A contradiction opens a review proposal. A person decides it. The decision and its approval
   trail are kept, in memory unless you choose a place that survives a restart
   ([Configuration](configuration.md#keep-the-records-across-a-restart)).

All four can be done on the web page: [Using the web page](using-the-web-page.md).

## How to read a verdict

| Verdict | Meaning |
| --- | --- |
| `supported` | The evidence says the claim holds for this resource. |
| `contradicted` | The evidence says the claim does not hold. A dated contradiction record is opened. |
| `unknown` | The evidence does not answer the question, for example a property the export left out. |
| `not-applicable` | The resource is outside what the claim covers. |

The score counts only what could be answered, weighted by severity (critical 4, high 3, medium 2, low 1). **Unknown
lowers the coverage figure and never the score**, so a gap in the evidence cannot make a decision look worse or better
than the facts allow. A language model never decides a verdict: detectors are plain code, and the same evidence always
gives the same answer.

## The detectors

There are fifteen. The last five are new in the first release after 0.3.0.

| Detector | What it checks |
| --- | --- |
| `zone-redundancy` | Whether SQL databases, storage accounts, App Service plans, PostgreSQL flexible servers, Cosmos DB accounts, AKS clusters, virtual machine scale sets and public IP addresses spread across zones. A single virtual machine answers `unknown`. |
| `public-access-disabled` | Whether public network access is off (twelve data, secret, messaging and compute types). |
| `private-endpoint-present` | Whether an approved private endpoint connection exists. |
| `managed-identity` | Whether the resource has a managed identity of the expected type. |
| `tag-required`, `sku-allowed`, `region-allowed` | Valued checks that compare a reading with `eq`, `neq`, `in`, `exists`, `absent`, `gte` or `lte`. |
| `advisor-findings` | An Azure Advisor recommendation that is `New` is a contradiction; `Dismissed` and `Postponed` are accepted risk. |
| `retirement-exposure` | Opens a retirement review with the date and Advisor's remediation. |
| `policy-assignment-present` | Whether the Azure Policy definition or initiative the claim names is assigned at the scope. |
| `type-allowed` | Whether only certain resource types exist, or one never does. |
| `name-pattern` | Whether names follow a pattern, such as `app-*`. |
| `tls-minimum` | The oldest TLS version (TLS encrypts a connection) that storage accounts, SQL servers, Cosmos DB accounts, Event Hubs and Service Bus namespaces accept. |
| `https-only` | Whether storage accounts and web apps refuse connections that are not encrypted. |
| `customer-managed-key` | Whether storage accounts, Azure AI services accounts and Cosmos DB accounts are encrypted with a key of your own. |

`region-allowed`, `type-allowed`, `name-pattern` and the three that read Advisor and Azure Policy can be answered from a
reading of Azure. The other nine need a Resource Graph export or a Terraform file, and what the file does not say is
`unknown`. The three new encryption checks cannot be answered from a Terraform file yet.

Detector ids are only ever added, never renamed, so a claim written today keeps its meaning.

## The tools other programs call

The appliance serves 18 MCP tools (19 when an Azure host is configured); version 0.3.0 has 14 (15), without `adr_retire`,
`detector_list`, `drift_history` and `report_bundle`. Names follow `namespace_action`. Each tool
declares whether it only reads, and whether it needs a person.

| Tools | Who may call | What they do |
| --- | --- | --- |
| `adr_create`, `adr_get`, `adr_list` | model | Create a draft or proposed decision with its claims, read it, list decisions. |
| `detector_list` | model | List the kinds of rule, what each asks, and whether a reading of Azure can answer it. |
| `evidence_ingest`, `evidence_list`, `evidence_get` | model | Hand in an Azure Resource Graph export, a Terraform state or a Terraform plan, list and read evidence. |
| `drift_evaluate`, `drift_list`, `contradiction_list` | model | Run the detectors, read verdicts and open contradictions. |
| `drift_history` | model | List past checks of a decision with their scores. |
| `report_bundle` | model | Write the last check of a decision as four files: `report.md`, `report.json`, `findings.csv` and `NOT-AN-AUDIT.md`. |
| `review_propose`, `review_list`, `review_get` | model | Open and read review proposals. |
| `adr_accept`, `adr_retire`, `review_decide` | **human** | Accept a decision, take one out of use, decide a review. Accepting and deciding record only a hash of the person's object id. |
| `collection_run_azure` | **human** | Run the standard collection sequence through Azure MCP. The one tool that calls Azure, so it exists only when a host is configured. |

"Model" means an AI assistant may call it. "Human" means a person must be behind it: with sign-in on, the appliance
checks that the token is a person's delegated token. See [Security](security.md).

## What it is not

- **Not an audit.** Every report bundle carries a `NOT-AN-AUDIT.md` note saying so.
- **Not a scanner.** It checks the claims you wrote, not everything that could be wrong.
- **Not a chat.** It has a [web page](using-the-web-page.md) for reading Azure, making decisions and answering reviews;
  questions in your own words need an AI assistant connected to its tools.

## Where to go next

[Using the web page](using-the-web-page.md) is the place to start working with it. [Architecture](architecture.md) shows how the pieces fit, and [Known limitations](known-limitations.md) lists what is
not built or not tested yet.
