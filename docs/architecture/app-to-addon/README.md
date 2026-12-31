# App-to-AddOn program

The program that splits each HCW product into an upstream **App** (the engine,
rules and UI, with an Azure appliance edition that runs on Container Apps under
a managed identity on a client's subscription) and a downstream **AddOn** (a
small lab edition on the lab host, where a visitor uploads an Azure Resource
Graph export and gets an assessment held in memory for two hours), and shows
each AddOn on hybridcloudworks.com as a sandboxed pane at `/tools/<id>`.
The model is [ADR 0035](../../decisions/0035-addon-pane-model.md); the
contracts are the [AddOn integration standard](../../standards/addon-integration-standard.md).

Where the pairs stand on 2026-12-21, read from the repositories:

- **Every AddOn builds its own image and installs its App's released engine.**
  The engine is never copied into the AddOn any more. Cloud Assessor and Cloud
  Crawler pin the App's release wheel on the `# CORE_REF` line of their
  `pyproject.toml` (`cloud-assessor-core` 0.3.2 and `cloud-crawler-core` 0.2.0),
  NetworkEyes pins `network-assessment-azure-engine` 0.1.6 on its
  `# ENGINE_REF` line, and MigrateOrchestrator pins the
  `@hybridcloudworks/migration-core` and `migration-ui` 0.4.4 tarballs by URL
  in `package.json`. Each AddOn's `core-update.yml` opens the bump pull request
  when the App releases.
- **The AddOns' own documentation lives on this site**, under
  [Add-ons](../../addons/cloud-assessor/index.md), since 2026-12-21; no App or
  AddOn repository keeps a `docs/` folder of prose or a wiki. The website
  integration guide each AddOn keeps is `INTEGRATION.md` at its root (it was
  `docs/website-integration/integration-guide.md`, the path older lines on these
  pages name).

## The four pairs

| Pair | App (upstream) | AddOn (downstream) | Site route | Row status |
| --- | --- | --- | --- | --- |
| [Migration](migration.md) | `HCW-MigrateOrchestrator_App` | `HCW-MigrateOrchestrator_AddOn`, `migration.lab.hybridcloudworks.com` | `/tools/migration` (Tools menu: Migration Hub) | `available`. Since 2026-12-31 the lab-host row pins `v0.4.1`, which stops writing the text of an unexpected error to the log, refuses to start with a cloud identity in its environment, and moves the upstream packages to v0.5.0 (no engine or rule change); before it, from 2026-12-29, `v0.4.0`, which gives the pane the look the website and every HCW app now share and fixes a request that could stop the lab API for every visitor; before it, from 2026-12-20, `v0.3.8`, built on Node 26.15.1, which fixes the critical CVE-2026-143945 found in `v0.3.7` ([#2246](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2246)); before it, from 2026-12-16, `v0.3.7`, built on Node 26.15.0 (which fixes CVE-2026-143941, CVE-2026-143942, CVE-2026-143943 and CVE-2026-143948) with Debian's glibc fix (`libc6` and `libc-bin` `2.41-12+deb13u6`) for CVE-2026-136270 and CVE-2026-84243 ([#2196](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2196)); before it `v0.3.6`, a rebuild that picked up Debian's openssl and zstd fixes ([#2009](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2009)), and before that `v0.3.5`, a rebuild that picked up Debian's glibc fix ([#1779](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1779)), and before that `v0.3.4`, a rebuild that picked up Debian's zlib fix ([#1600](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1600)), and before that `v0.3.3`, which cleared the apt CVE-2026-109518 finding, [#1562](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1562); the host runs it once the owner re-runs the playbook |
| [Network assessment](network-assessment.md) | `HCW-NetworkEyes_App` | `HCW-NetworkEyes_AddOn`, `network-assessment.lab.hybridcloudworks.com` | `/tools/network-assessment` | `available` since 2026-10-12 (#1089). Since 2026-12-31 the lab-host row pins `v0.2.1`, which stops writing the text of an unexpected error to the log, and one upload no longer holds up every other request; the engine is unchanged; before it, from 2026-12-29, `v0.2.0`, which gives the pane the look the website and every HCW app now share and carries engine 0.1.6; before it, from 2026-12-16, `v0.1.6`, a republish on `python:3.15.3-slim-trixie` that carries Debian's glibc fix (`libc6` and `libc-bin` `2.41-12+deb13u6`) for CVE-2026-136270 and CVE-2026-84243 ([#2196](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2196)); before it `v0.1.5`, a rebuild that picked up Debian's openssl and zstd fixes ([#2009](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2009)), and before that `v0.1.4`, a rebuild that picked up Debian's glibc fix ([#1779](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1779)), and before that `v0.1.3`, the release that carries engine 0.1.5, and before that `v0.1.2`, which cleared the apt CVE-2026-109518 finding, [#1562](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1562); the host runs it once the owner re-runs the playbook |
| [Cloud assessment](cloud-assessment.md) | `HCW-CloudAssessor_App` | `HCW-CloudAssessor_AddOn`, `cloud-assessment.lab.hybridcloudworks.com` | `/tools/cloud-assessment` | `available` since 2026-10-12 (#1089). Since 2026-12-31 the lab-host row pins `v0.2.1`, which stops writing the text of an unexpected error to the log, one upload no longer holds up every other request, and the engine moves from 0.5.0 to 0.6.0 (only its version number changed); before it, from 2026-12-29, `v0.2.0`, which gives the pane the look the website and every HCW app now share and carries engine 0.5.0; before it, from 2026-12-16, `v0.1.6`, a republish on `python:3.15.3-slim-trixie` that carries Debian's glibc fix (`libc6` and `libc-bin` `2.41-12+deb13u6`) for CVE-2026-136270 and CVE-2026-84243 ([#2196](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2196)); before it `v0.1.5`, a rebuild that picked up Debian's openssl and zstd fixes ([#2009](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2009)), and before that `v0.1.4`, a rebuild that picked up Debian's glibc fix ([#1779](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1779)), and before that `v0.1.3`, a rebuild that picked up Debian's zlib fix ([#1600](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1600)), and before that `v0.1.2`, which cleared the apt CVE-2026-109518 finding, [#1562](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1562); the host runs it once the owner re-runs the playbook |
| [Cloud Crawler](cloud-crawler.md) | `HCW-CloudCrawler_App` | `HCW-CloudCrawler_AddOn`, `cloud-crawler.lab.hybridcloudworks.com` | `/tools/cloud-crawler` | `available` from the second pull request of [#1357](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1357): the host has run the `v0.2.0` image (the first with the upload route, port 18084) since the owner's playbook run of 2026-10-26, and the row grants `downloads` and `clipboard-write`. Since 2026-12-31 the lab-host row pins `v0.5.1`, which stops writing the text of an unexpected error to the log, and the engine moves from 0.4.1 to 0.5.0 (only its version number changed); before it, from 2026-12-29, `v0.5.0`, which gives the pane the look the website and every HCW app now share and carries engine 0.4.1; before it, from 2026-12-27, `v0.4.0`, which adds the findings as a spreadsheet file, five more decision rules and engine 0.4.0; before it `v0.3.4`, a republish on `python:3.15.3-slim-trixie` that carries Debian's glibc fix (`libc6` and `libc-bin` `2.41-12+deb13u6`) for CVE-2026-136270 and CVE-2026-84243 ([#2196](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2196)); before it `v0.3.3`, a rebuild that picked up Debian's openssl and zstd fixes ([#2009](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2009)), and before that `v0.3.2`, a rebuild that picked up Debian's glibc fix ([#1779](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1779)), and before that `v0.3.1`, a rebuild of `v0.3.0` (whose engine reads Terraform, [HCW-CloudCrawler_AddOn#29](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/issues/29)) that picked up Debian's zlib fix ([#1600](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1600)); the host runs it once the owner re-runs the playbook |

The first three were read from the live site on 2026-10-24: the status route
answered `configured: true, reachable: true` for each, with `version` 0.3.1
(migration) and 0.1.0 (the other two). Cloud Crawler's route answered
`configured: true, reachable: true`, version 0.2.0, when read on 2026-10-26,
after its Function App setting was applied and the host ran the container.

### What each AddOn needs from the site's backend

The site is the integration layer, so this is the list of backend things each
pair uses. "Human verification" is the AddOn's own widget and vault key, never
the site's. Read from `lab-host/ansible/group_vars/all.yml`, the catalogue and
each pair's page on 2026-10-24.

| Pair | Human verification | Site backend the AddOn is configured to call | The site calls the AddOn |
| --- | --- | --- | --- |
| Migration | yes (`vault_addon_migration_turnstile_secret`) | none (`AMO_WORKSPACE_PROVIDER` is `disabled`) | status route reading `ADDON_MIGRATION_URL` |
| Network assessment | yes (`vault_addon_network_assessment_turnstile_secret`) | the lab host's Coder, to start a guided lab workspace (`CODER_URL`, template `na-guided-lab`) | status route reading `ADDON_NETWORK_ASSESSMENT_URL` |
| Cloud assessment | yes (`vault_addon_cloud_assessment_turnstile_secret`) | none in its `group_vars` row | status route reading `ADDON_CLOUD_ASSESSMENT_URL` |
| Cloud Crawler | yes (`vault_addon_cloud_crawler_turnstile_secret`, per the AddOn's ADR 0003; the owner states it is in the host's vault, unchecked by any session) | none; it is built never to reach Azure (its README) | status route reading `ADDON_CLOUD_CRAWLER_URL` (applied by the owner's HCP Terraform run; the route answered on 2026-10-26); a trusted-caller path for lab chat evidence is planned and not built |

Each pair's page records what the App keeps, what the AddOn is, its origin,
port, image and status on the site, and links the refactoring pull requests
the program opened in each repository. The program's closing documents are
the [final architecture package](final-package.md) (twenty sections: the
reference model, the responsibility and dependency maps, the contract,
security, deployment, Container Apps, versioning, testing and documentation
standards, the technical-debt backlog, next actions and risks) and the
[validation report](validation-report.md) (integration, security and
deployment evidence, the compatibility matrix and the rollback procedures).

## What lands where

The website is the integration layer and changes once, in one pull request,
from the written specification (owner decision 2026-10-09). Everything an
AddOn needs on the site is derived from one catalogue row:

| Side | What | Where |
| --- | --- | --- |
| Site, data | One frozen row per AddOn: id, title, origin, pane and health paths, status, capabilities | `frontend/src/data/addons/catalogue.js` |
| Site, page | The generic pane page: status gate, sandbox and `allow` from the row's capabilities, the `hcw-addon` message filter, an allow-listed `navigate`, the 30-second watchdog, one unavailable sentence; a `coming` row renders an explainer | `frontend/src/pages/tools/AddOnPanePage.jsx`, one lazy wrapper per row in `pages/tools/` |
| Site, routing | One hand-declared route per row, the pre-render list and the Tools menu, all derived | `frontend/src/App.jsx`, `frontend/src/lib/routeFactory.ts`, `frontend/scripts/prerender-entry.jsx`, `frontend/src/components/shared/Header.jsx` |
| Site, policy | One exact origin per available row in `frame-src`; `connect-src` unchanged | `frontend/staticwebapp.config.json`, held by `lib/csp.test.js` |
| Function App | `GET /api/public/addons/{id}/status`: a closed registry of ids, a 5-second https-only read of the AddOn's `/api/health`, a one-minute cache per id, a six-field projection | `functions/src/lib/addons/`, `functions/src/functions/addons-public-http.js` |
| Terraform | One plain app setting per available AddOn, `ADDON_<ID>_URL` (public, no vault) | `infra/functionapp.tf` |
| Admin | The Tool add-ons group: a service card tested through the status route, a Health probe, a directory row; the AddOn's vault key on Credentials | `components/admin/integrations/serviceRegistry.jsx`, `config/integrationsDirectory.js`, `pages/admin/health/probeGroups/enhanced.js`, `functions/src/lib/credentials/register.js` |
| Lab host | The generic `addons` Ansible role: one hardened container per `group_vars` row by digest on the loopback, a Caddy route per name with the site's sentence at 503 and a per-name direct-visit redirect, the vault key check, the end-of-run privilege checks | `lab-host/ansible/roles/addons/`, `group_vars/all.yml`, `roles/caddy/templates/Caddyfile.j2`, `roles/privilege_checks/` |
| Docs | The standard, this package, ADR 0035, the labs host record, the runbook's "Tool add-ons", the lab host README | `docs/standards/`, `docs/architecture/app-to-addon/`, `docs/decisions/`, `docs/architecture/labs-host.md`, `docs/runbooks/labs-host.md`, `lab-host/README.md` |

Nothing from an AddOn is installed into the site: no package, no secret, no
site credential. The only coupling is the image digest the host pins and the
address the status proxy reads.

## The pane, in one picture

```text
visitor's browser                       site (Static Web App)        Function App              lab host
───────────────                         ─────────────────────        ────────────              ────────
GET /tools/migration  ─────────────────▶ AddOnPanePage (pre-rendered)
                                          │ fetchAddonStatus('migration') ─▶ GET public/addons/migration/status
                                          │                                   │ ADDON_MIGRATION_URL (https only)
                                          │                                   │ GET /api/health, 5 s ───────────▶ Caddy ─▶ 127.0.0.1:18081 hcw-addon-migration
                                          │ { configured, reachable, … } ◀────┘ cached 60 s per id
                                          │ mounts <iframe sandbox="allow-scripts allow-same-origin allow-forms allow-downloads">
                                          ▼
GET https://migration.lab.hybridcloudworks.com/  (inside the pane only) ─────────────────────────────▶ Caddy: frame-ancestors = the site; 503 sentence if stopped
                                          ◀── postMessage { type: 'hcw-addon', id: 'migration', state } to the site origins only
```

The site sends the pane nothing. A top-level visit to the AddOn's name is
redirected by Caddy to the AddOn's page on the site.

## Review items the program leaves open

- Confirmed 2026-10-10: ADR 0035 decision 8 (AddOn containers beside Coder on
  the lab host, amending ADR 0032's "Compose is for Coder only" line) and
  decision 9 (`allow-downloads` on AddOn panes; the migration row now grants
  `downloads` and the accepted-risk row in `TODO.md` applies)
  ([#1044](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1044)).
- One human-verification widget per AddOn, created by the owner, and its
  secret key put in the lab host's vault with `hcw-vault-set`
  ([runbook](../../runbooks/labs-host.md), "Tool add-ons"). The `migration`
  widget (`hcw-addon-migration`) was created on 2026-10-11. Its secret key,
  `vault_addon_migration_turnstile_secret`, is set on the host and is not
  visible from this repository. It must be in place before the first
  bootstrap that deploys the row, because the `addons` role refuses to start
  the container while it is unset. Each later AddOn needs its own widget and
  key.
- The migration row's `image_digest` and `AMO_TURNSTILE_SITE_KEY` in
  `lab-host/ansible/group_vars/all.yml` were [VERIFY] and are answered,
  written in on 2026-10-11: the `v0.3.0` image index (its build-provenance
  attestation verifies against the AddOn's repository) and the widget's site
  key.
- The per-name direct-visit redirect's directive ordering was [VERIFY] and is
  answered: `caddy adapt` with the pinned Caddy runs in CI
  (`lab-host/ansible/roles/caddy/tests/caddy-adapt.test.sh`).

## Related

- [ADR 0035](../../decisions/0035-addon-pane-model.md) and
  [ADR 0032](../../decisions/0032-learner-labs-platform.md)
- [AddOn integration standard](../../standards/addon-integration-standard.md)
- [Labs host](../labs-host.md): the estate record, with the AddOn containers
  and ports
- [Required inputs §4.5 and §4.7](../../standards/required-inputs.md): the app
  setting and the vault key
