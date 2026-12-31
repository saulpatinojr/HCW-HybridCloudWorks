# Security

This page says who can call the appliance today, what it refuses to do, and how to report a problem. It is written
for someone who has not met the project before.

> **Sign-in is off by default.** With the default settings nobody is asked who they are. Anyone who can reach the port can read the evidence and accept decisions as if they were a trusted person. Run the appliance only on a trusted lab network until you turn sign-in on. Nothing on this site describes the appliance as ready for production, and `GET /api/health` reports `"production": false`.

## Report a vulnerability

Use GitHub's private reporting: open
[Report a vulnerability](https://github.com/saulpatinojr/HCW-CloudCrawler_App/security/advisories/new) on the
repository's Security tab. Please do not put exploit details, credentials, tenant identifiers or personal data in a
public issue. This is a one-maintainer project, so no response time is promised. The full policy is in
[SECURITY.md](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/.github/SECURITY.md).

## Who can call the appliance

| Setting | What happens |
| --- | --- |
| `CC_AUTH_MODE=off` (the default) | `/api` and `/mcp` answer without any sign-in. The tools meant for a person (`adr_accept`, `review_decide`, and `adr_retire` since version 0.4.0) only require that a non-empty `actorId` is supplied, so a caller can claim to be anyone. |
| `CC_AUTH_MODE=entra` | Every route except `GET /api/health` and the web page's own files needs a Microsoft Entra access token. A missing or invalid token gets `401`. The person's identity comes from the validated token, never from the request body. |

What sign-in with `entra` checks: the token's signature against your tenant's published signing keys (RS256 only), its
issuer, audience, expiry and not-before time, and that your tenant issued it. If the signing keys cannot be fetched the
answer is `503`, never a pass. The token and its claims are never logged. The design and the decisions behind it are in
[ADR 0004](decisions/0004-entra-token-validation-on-api-and-mcp.md).

The web page ([decision record 0010](decisions/0010-the-appliance-serves-its-own-web-page.md)) has to load before a person can sign in, so its files answer without a token. They
hold no Azure data: only the directory id, the client id and the scope, which every Microsoft sign-in address shows.
The token stays in the browser tab's memory and is never stored.

Four things make the default less exposed:

- The server listens on `127.0.0.1` (this machine only) unless `CC_BIND_HOST` says otherwise. With sign-in off it
  refuses to start on any other address unless `CC_ALLOW_UNAUTHENTICATED_NON_LOOPBACK=true` is set on purpose (lab
  only), and it then writes one `warning` line. The container image sets `CC_BIND_HOST=0.0.0.0` and never sets that
  opt-out, so the image starts only with `CC_AUTH_MODE=entra` (or with the opt-out added by the person running it).
- With `CC_AUTH_REQUIRED_ROLES` set (sign-in on), a valid token must also carry at least one of those app roles in its
  `roles` claim; otherwise the answer is `403` with a body that does not say which roles would have been enough.
- A request with the wrong `Host` header gets `421`, and a cross-origin request to `/mcp` gets `403`. These are useful
  protections but they are not sign-in.
- `GET /api/health` reports `"auth": "off"` or `"auth": "entra"`, so you can see which one is running.

Microsoft Learn explains the background: [access tokens](https://learn.microsoft.com/en-us/entra/identity-platform/access-tokens)
and [claims validation](https://learn.microsoft.com/en-us/entra/identity-platform/claims-validation). The steps to
register the API in Entra are in the
[repository README](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/README.md#signing-in-with-microsoft-entra). What
sign-in does not cover yet is on [Known limitations](known-limitations.md).

## What the appliance refuses to do

- **It holds no Azure secret.** It refuses to start when any of `AZURE_CLIENT_SECRET`,
  `AZURE_CLIENT_CERTIFICATE_PATH`, `AZURE_CLIENT_CERTIFICATE_PASSWORD`, `AZURE_USERNAME` or `AZURE_PASSWORD` is set.
  Identity is meant to be a managed identity or a person's delegated token forwarded per request, never a stored secret.
- **In hosted mode it holds a token for one program, in memory only.** With `CC_AZMCP_MODE=http` it asks its own managed
  identity for a token that only the Azure MCP Server accepts. That token cannot be used against Azure itself, is asked for with a
  plain HTTP request and no Azure SDK, is never sent through a proxy or along a redirect, and is never written to a
  log, a file, the ledger, an error message or a response. The connection has worked on real Azure, in one development deployment on
  2026-12-26; that the token is never written anywhere was tested against fakes only
  ([Known limitations](known-limitations.md)).
- **With the records in Azure Storage it holds a second token,** for storage, asked for and handled the same way (since
  version 0.4.0; it worked in one development deployment on 2026-12-27). It goes to Microsoft's storage address and nowhere else: the
  program refuses any other address, an account key and an access link (SAS).
- **Its logs hold no content.** Log lines carry counts, durations, flags and hashed identifiers. A rejected token is
  logged as a status and a fixed reason word.
- **It redacts what it ingests.** Payloads are redacted when they arrive, and the raw payload's hash is taken before
  redaction so a change is still noticed. The redaction patterns were tested against a hostile set of 42 text families
  at two sizes, and each took time in proportion to the length of the text. That is a test of those 42 shapes, not a
  proof for every possible text. Redaction recognises the secret shapes it knows; what it cannot see is listed on
  [Known limitations](known-limitations.md#what-redaction-does-not-promise).
- **Only read-only Azure calls are allowed.** The Azure MCP host has an allow-list of read-only tools, and a contract
  test checks it against the pinned 3.0.0 server's tool list.
- **The AddOn cannot reach Azure at all** ([ADR 0003](decisions/0003-the-addon-never-calls-azure.md)).

## The kept records

*Since version 0.4.0, and only if you turn it on
([Configuration](configuration.md#keep-the-records-across-a-restart)).*

- **What is in them:** decisions and their texts, answers and reasons, results, and what was read or uploaded after
  redaction. People are there as a hash of their object id, never by name. No token is ever in them. They name your
  resources, so treat them as confidential.
- **Who can reach them in Azure:** the deployment switches account keys, access links and anonymous access off, and
  gives the appliance's identity one role, **Storage Blob Data Contributor**, on the one container they are in. That
  identity still cannot read Azure. The storage account has a public network address; a request without the right
  identity is refused ([decision record 0011](decisions/0011-the-records-can-be-kept-and-azure-read-on-a-timer.md)).
- **On your own computer** the file is protected by your computer's own file permissions and nothing else.
- **They are not signed.** Whoever can write to the place they are in can change a decision or an answer, and the program
  would not notice. It checks only that the records have the right form.

## How the build is protected

- Every GitHub Action is pinned to a full commit identifier, and runners use a fixed label (`ubuntu-26.04`).
- The `main` branch is protected by a repository ruleset: changes arrive through a pull request, and the checks `lint`,
  `test`, `contract`, `pip-audit`, `secret-scan` and `image` must pass. A seventh check, `terraform`, runs on every pull
  request and is in the repository's list of required checks since 2026-12-18, but is not yet in the live ruleset: that
  is an owner step, written in the
  [repository README](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/README.md). A `v*` release tag
  cannot be moved or deleted once pushed.
- Dependencies are locked with hashes, audited with `pip-audit`, and reviewed by GitHub's dependency review. CodeQL and a
  secret scan run on every change.
- The container image runs as a non-root user, and a weekly Trivy scan fails on any fixable HIGH or CRITICAL finding.
  The few findings that have no fix yet are written down with a reason, an owner and an expiry date in an
  accepted-risk file, so they are decided and not forgotten.
- The image release (`publish-images.yml`) is built so that only a pushed version tag can publish, and only after
  the owner has switched it on. It signs in to Docker Hub with a short-lived proof of which repository and tag is
  asking, so no password or access token is stored anywhere. The image is pushed by its checksum with no tag,
  proved and scanned, signed without any stored key, verified, and only then tagged. A manual run builds, proves and
  scans and can publish nothing. **It has published five times:** `v0.2.1` and `v0.3.0` on 2026-12-26, `v0.4.0` and `v0.4.1` on 2026-12-27, and
  `v0.5.0` on 2026-12-29 (UTC)
  ([repository README](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/README.md#releasing-the-image)).
- The deployment code gives the program no permission to read or change your Azure. Its one possible role is on its own
  records, with `keep_records`. Only the separate Azure MCP container's
  identity can read Azure, with the built-in Reader role on the subscriptions the owner lists, and the Azure MCP
  container can never be reached from outside their shared environment. The appliance can be opened to listed addresses,
  with sign-in still required
  ([decision record 0009](decisions/0009-the-appliance-may-be-opened-to-listed-addresses.md)). It creates no password, certificate or stored secret. It was
  applied to one development environment on 2026-12-26, updated there to `v0.4.0` and removed again on 2026-12-27 ([Deploy to Azure](deploy-to-azure.md)).
- The engine release workflow (`publish-core.yml`) attaches a software bill of materials (SBOM, the list of what is
  inside the engine) to each release, and since `v0.2.0` a signed provenance file too, and it refuses to replace a
  published file. GitHub locks a published release here ([immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases)),
  and the tag of a deleted one can never be used for a release again, so a published release is never deleted. If a
  release run fails, times out or is cancelled, the release may still be public: delete only an entry marked "Draft"
  ([repository README](https://github.com/saulpatinojr/HCW-CloudCrawler_App/blob/main/README.md#if-a-release-goes-wrong)).
  The workflow has run for eight real releases, from `v0.1.0` to `v0.5.0` (2026-12-29 UTC, the latest on 2026-12-31).

## What has not been tested

The Entra sign-in was run once against a real Entra tenant, the owner's demo tenant, on 2026-10-26, and every expected
answer matched ([the result](https://github.com/saulpatinojr/HCW-CloudCrawler_App/issues/8#issuecomment-6409098598)).
It has not been verified behind HTTPS on a public host name, with a token for a service, for a user who is not assigned,
with an expired token or one from another tenant, or across a signing-key rotation. Every token in the automated tests is
still made locally. [Known limitations](known-limitations.md) lists this and the rest.
