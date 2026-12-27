# Architecture

This page shows how the parts fit and where each rule is kept. The reasons behind each choice are in the
[decision records](decision-log.md). The design they come from is the owner-approved
proposal [Azure Architecture MCP Appliance on Azure MCP Server 3.0](../../architecture/azure-architecture-mcp-appliance.md)
on this site.

## The parts

```text
 callers (the website, an AI assistant, a script)
        |  HTTPS or loopback; Microsoft Entra token when sign-in is on
        v
 +--------------------------------------------------------------+
 | the appliance  (src/cloud_crawler_appliance)                 |
 |   /api/health   flat status document                         |
 |   /             the web page                                 |
 |   /mcp          18 MCP tools (19 with an Azure host)         |
 |   sign-in       Entra token check, human-only tools          |
 |   Azure MCP host  off | recorded | stdio | http              |
 |   records       in memory | one file | one Azure blob        |
 |   timer         reads Azure every so many hours, if asked    |
 +--------------------------------------------------------------+
        |  calls                                   |  stdio child process
        v                                          v
 +-----------------------------------+     +------------------------------+
 | the engine (packages/             |     | Azure MCP Server 3.0.0       |
 |  cloud-crawler-core)              |     | (separate process, read-only |
 |  models, hashing, redaction,      |     |  tools only)                 |
 |  detectors, drift, in-memory      |     +------------------------------+
 |  ledger, report bundle            |                  |
 +-----------------------------------+                  v
                                                     Azure
```

The records and timer lines, and four of the 18 tools, are new in the first release after 0.3.0.

| Part | What it owns | Rules it keeps |
| --- | --- | --- |
| **Engine** | Evidence, decision, claim, drift, contradiction and review models; canonical hashing; payload redaction; the detectors; the drift engine; the ledger; the report bundle. | Depends on `pydantic` only: no HTTP client, no cloud SDK, no file or network access. Detector ids and evidence kinds are only added, never renamed. |
| **Appliance** | The settings, the startup guard, the content-free logging, Entra sign-in, the MCP server, the web page, `/api/health`, the Azure MCP host, keeping the records and the timer. | Refuses to start with a secret-bearing Azure variable set. Every tool returns structured content plus short text and declares `callsAzure`. |
| **Azure MCP Server** | What Azure reports. | Pinned to 3.0.0 and never forked or linked; the appliance starts it as a child process, or calls one that runs in its own container. |

## The Azure MCP host

The host is how the appliance reaches Azure MCP Server. It has four modes, set with `CC_AZMCP_MODE`:

| Mode | What happens | Used for |
| --- | --- | --- |
| `off` (default) | No Azure tool exists. | Using the ledger with evidence you hand in. |
| `recorded` | Replays the fictional JSON results in `samples/azure-mcp`. | Trying the product and the tests, with no Azure access. |
| `stdio` | Starts Azure MCP Server 3.0.0 through `npx` as a child process, using the developer's own sign-in. | Development. Every call is read-only. |
| `http` | Calls an Azure MCP Server 3.0.0 that runs in its own container, over HTTP, and signs in to it with the appliance's own managed identity (an identity Azure gives to a running resource, with no password or key). | A hosted run. Run once on real Azure, in a development deployment (2026-12-26). |

A read-only allow-list refuses any other tool before a request is sent, in every mode, and two contract tests check the
real 3.0.0 tool list against one saved copy: once over the child-process route and once over HTTP.

In the `http` mode the appliance asks its container's identity endpoint for a token that only the Azure MCP Server
accepts, keeps it in memory, and never writes it anywhere. The appliance's identity cannot read Azure;
only the Azure MCP Server's identity reads Azure. When the server cannot be reached, the run answers a fixed error code
and writes no evidence ([Configuration](configuration.md), "Connect to a hosted Azure MCP Server";
[decision record 0008](decisions/0008-hosted-run-on-container-apps-with-azure-mcp-over-http.md)). Forwarding a person's own
token (on-behalf-of) is planned, not built ([Known limitations](known-limitations.md)).

One reading asks for the subscriptions, the resource groups, the open Advisor recommendations in each of its five
categories, the retirements of the next 730 days, the policy assignments, and then what is in each resource group. That
last list carries names, types and regions only. One reading runs at a time, whether a person or the timer started it;
a person who asks meanwhile gets `overloaded` at once.

## How a check flows

1. A caller sends evidence (`evidence_ingest`), or a person or the timer starts a collection (`collection_run_azure`). The engine redacts
   it, hashes the original, adds provenance and an expiry, and stores it in the ledger.
2. A person or an assistant writes a decision (`adr_create`) with claims. A person accepts it (`adr_accept`).
3. `drift_evaluate` runs each claim's detector over the live evidence and stores the verdicts. A resource that a later,
   whole list of its subscription no longer has is left out.
4. A contradiction or a retirement notice opens a review proposal; a person decides it (`review_decide`). A review that
   is still open is brought up to date rather than opened twice, and a declined one is asked again only when something new
   breaks the claim.

## Editions and where the engine goes

The App edition is the upstream product. The AddOn edition adopts the engine as a wheel (a Python package file) from a
GitHub Release of this repository, pinned by address and checksum, and **never** calls Azure.

| Decision | Summary |
| --- | --- |
| [ADR 0001](decisions/0001-pin-azure-mcp-server-3-0-0.md) | Azure MCP Server is pinned to 3.0.0 and consumed as a separate process. |
| [ADR 0002](decisions/0002-engine-moves-downstream-unchanged.md) | The engine is seeded here and moves downstream to the AddOn unchanged. |
| [ADR 0003](decisions/0003-the-addon-never-calls-azure.md) | Only the App edition and the website call Azure MCP; the AddOn never does. |
| [ADR 0004](decisions/0004-entra-token-validation-on-api-and-mcp.md) | Validate Microsoft Entra access tokens on `/api` and `/mcp`, and take the actor from the token. |

The later records (0005 to 0011) are listed with the rest in the [decision log](decision-log.md).

## State

The program works on a ledger in memory, shared by everyone who can call the appliance; it is not separated by tenant,
user or session. By default it is lost when the program stops.

From the first release after 0.3.0 it can be kept, as one JSON document, in a file or in one blob (a file in Azure
Storage). It is read whole at start-up and written whole after every change. The engine only turns the ledger into data
and back; the appliance does the reading and writing. Records that cannot be read stop the start-up. A failed save is
shown in `/api/health` and tried again every minute.

Run one copy. During an update Azure runs the old and the new one side by side for a moment. Each write names the version
it replaces; when the other copy wrote first, storage refuses it, and this copy takes in the other's records and adds its
own. If people changed the same record in both, the change stored first stands, and the page says so. The rules are in
[decision record 0011](decisions/0011-the-records-can-be-kept-and-azure-read-on-a-timer.md).
