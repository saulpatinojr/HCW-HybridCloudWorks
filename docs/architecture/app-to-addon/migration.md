# Migration: `HCW-MigrateOrchestrator_App` and `HCW-MigrateOrchestrator_AddOn`

The first pair of the [App-to-AddOn program](README.md), and the first row the
site framed. Network and cloud assessment joined it on 2026-10-12.

| Fact | Value |
| --- | --- |
| Catalogue id | `migration` |
| Site route | `/tools/migration` (Tools menu: **Migration Hub**) |
| AddOn origin | `https://migration.lab.hybridcloudworks.com` (`panePath` `/`, `healthPath` `/api/health`) |
| Image | `docker.io/hybridcloudworks/img-mo-lab-addon`; the tag, the digest and the attestation identity are pinned in the `migration` row of `lab-host/ansible/group_vars/all.yml`, which is the one place they are written down. Since 2026-12-31 the row pins `v0.4.1`, index digest `sha256:5dfb05c07bab069fa52b057dd8c25d9530e4653a58fb8a2ba1c75dfa73e5fee3`, published by the AddOn's `publish-images.yml` on its `v0.4.1` tag ([run 52893527375](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/actions/runs/52893527375)), and `gh attestation verify` accepted its signature on 2026-12-31. The release stops writing the text of an unexpected error to the log, refuses to start with a cloud identity in its environment, and moves the upstream packages to v0.5.0 (no engine or rule change). From 2026-12-29 to 2026-12-31 the row pinned `v0.4.0`, index digest `sha256:350d78a85a12f944c90b4f33452f53be7c0914a5b2d03ed6779b4797dfb945f8`, published by the AddOn's `publish-images.yml` on its `v0.4.0` tag ([run 52446831590](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/actions/runs/52446831590)); Docker Hub's tag record gave the same digest on 2026-12-29, and GitHub's attestations API holds one build provenance record for it naming that workflow at `refs/tags/v0.4.0` and that run (the lab host's cosign check verifies the signature on deploy). The release gives the pane the look the website and every HCW app now share, fixes a request that could stop the lab API for every visitor, and moves the App packages from `v0.4.3` to `v0.4.4`. From 2026-12-20 to 2026-12-29 the row pinned `v0.3.8`, index digest `sha256:becf5803658f29195c26f4b998f45ff723726f3ea358c94f053f5d2fa3174d18`, published by the AddOn's `publish-images.yml` on its `v0.3.8` tag ([run 50557531371](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/actions/runs/50557531371), tag on commit `5ecee2c0`, the commit its dry run passed on); GitHub's attestations API holds one build provenance record for it (the lab host's cosign check verifies the signature on deploy). The release builds on `node:26-trixie-slim` with Node 26.15.1, which fixes the critical CVE-2026-143945 that Docker Scout reported in `v0.3.7`, and its `apt-get upgrade` installs Debian's current `libc-bin`, `libc6`, `libzstd1`, `login.defs` and `passwd`; the run's Trivy scan found no fixable HIGH or CRITICAL finding ([#2246](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2246)). From 2026-12-16 to 2026-12-20 the row pinned `v0.3.7`, index digest `sha256:6e64c6b1e46550ed291073472c1fef515207d6b393690353ed65587138fd3db5`, published by the AddOn's `publish-images.yml` on its `v0.3.7` tag ([run 49745785423](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/actions/runs/49745785423)); Docker Hub's tag record gave the same digest on 2026-12-16, and GitHub's attestations API holds one build provenance record for it naming that workflow at `refs/tags/v0.3.7` and that run (the lab host's cosign check verifies the signature on deploy). The release builds on `node:26-trixie-slim` with Node 26.15.0, which fixes CVE-2026-143941, CVE-2026-143942, CVE-2026-143943 and CVE-2026-143948, and its `apt-get upgrade` installs Debian's glibc fix (`libc6` and `libc-bin` `2.41-12+deb13u6`) for CVE-2026-136270 and CVE-2026-84243 ([#2196](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2196)); the run's log shows both, and its Trivy scan found no HIGH or CRITICAL finding in the Debian packages. It also carries the dependency and workflow updates the AddOn merged since `v0.3.6`. From 2026-12-05 to 2026-12-16 the row pinned `v0.3.6` (digest `sha256:13b50f1ff80c166b7449071f39058a0405e55e79a4d24aaee095e139cbf48df8`, [run 47458555490](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/actions/runs/47458555490)), a rebuild with no code change that picked up Debian's openssl fix (`libssl3t64` and `openssl-provider-legacy` `3.5.10-1~deb13u1`; this image has no `openssl` package) for CVE-2026-107494 and CVE-2026-124709 and its zstd fix (`libzstd1` `1.5.7+dfsg-1+deb13u1`) for CVE-2026-124851 ([#2009](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2009)). From 2026-11-23 to 2026-12-05 the row pinned `v0.3.5` (digest `sha256:0b7ef06dde10b88c3a3301abbf9a3c85bc744fcb9604f085945364e4b686ca50`, [run 45220954126](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/actions/runs/45220954126)), a rebuild that picked up Debian's glibc fix for CVE-2026-19499 and CVE-2026-5435 ([#1779](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1779)). From 2026-11-09 to 2026-11-23 the row pinned `v0.3.4` (digest `sha256:41d8ce05c164b40527f438dcfdccce56a6575842ce2bc5c8d693051940a0a61d`, [run 42566459768](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/actions/runs/42566459768)), a rebuild with no code change that picked up Debian's zlib fix for CVE-2026-76844 and CVE-2026-85091 ([#1600](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1600)). From 2026-11-05 to 2026-11-09 the row pinned `v0.3.3` (digest `sha256:7db831b3f348ce904c538881d744d8d6afa8d46f0aa4dddef913a4ecc16bf2e6`, [run 42161656096](https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/actions/runs/42161656096)), which builds on Debian 13 (`node:26-trixie-slim`, apt 3.0.4) and clears the apt CVE-2026-109518 finding in the base image ([#1562](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1562)). Before that the row pinned `v0.3.2` (digest `sha256:bd3e0a164429984d50382368f9789d47ffa1af48061221041326a0bd0ed35ade`) from 2026-10-25. The host runs the new image once the owner re-runs the lab-host playbook. These dated lines record what was pinned when; the row stays the source for the current pin |
| Lab host port | `127.0.0.1:18081` → container `8080`, container `hcw-addon-migration` |
| Row status | `available`; capabilities granted to the pane `navigate` and `downloads` (ADR 0035 decision 9, confirmed by the owner on 2026-10-10) |
| Status proxy | `GET /api/public/addons/migration/status`, reading `ADDON_MIGRATION_URL` |
| Health `edition` | `lab` since `v0.4.0`, `demo` before it (the site treats it as opaque) |
| Vault key | `vault_addon_migration_turnstile_secret` (the AddOn's own human-verification widget `hcw-addon-migration`, separate from the site's, created by the owner on 2026-10-11) |
| Pull requests | App: <https://github.com/saulpatinojr/HCW-MigrateOrchestrator_App/pull/15> (the `REFACTOR_APP.md` refactoring). AddOn: <https://github.com/saulpatinojr/HCW-MigrateOrchestrator_AddOn/pull/4> (the pane app, the standard health shape, configurable `frame-ancestors`, rate limiting, `v0.3.0`) |

## What the App keeps

The engine, the rule corpus, the `amo` CLI, the explorer UI components and the
Azure appliance edition (Container Apps, managed identity, Entra token
validation on every route). It publishes `@hybridcloudworks/migration-core`
and `@hybridcloudworks/migration-ui`; `azure-auth`, `azure-arm` and
`azure-execution` are never published, so the AddOn is technically unable to
reach Azure ([ADR-0028](../../apps/migrate-orchestrator/decisions/0028-appliance-upstream-web-front-downstream.md)).
The AddOn installs the two packages as the tarballs attached to one App
release, pinned by URL in its `package.json` and by integrity hash in its
lockfile (`v0.4.4` on 2026-12-21). The App's documentation is the
[MigrateOrchestrator App section](../../apps/migrate-orchestrator/index.md).

## What the AddOn is

The web-front edition: the CSV lab API, the pane app the site frames
(`apps/lab-web`), the browser e2e suite, the lab image and the website
integration guide (`INTEGRATION.md`; its other pages are in the
[MigrateOrchestrator add-on section](../../addons/migrate-orchestrator/index.md)). It takes an uploaded inventory of up to 5 MB and
5,000 rows, holds at most 200 assessments in memory for 120 minutes, gates
every upload with its own human-verification widget, rate-limits per client
address (the first `X-Forwarded-For` value, since Caddy sets it), bounds
concurrent assessments at two, and answers the standard health envelope with
`X-Addon-Id` and `X-Addon-Version` on every response.

## The environment the host renders

From the AddOn's lab-host deployment page (now the
[add-on section's lab-host page](../../addons/migrate-orchestrator/lab-host.md);
until 2026-12-21 it was `docs/deployment/lab-host.md` in the AddOn), as the
`migration` row's `env`
in `group_vars/all.yml`: `AMO_FRAME_ANCESTORS` and `AMO_SITE_ORIGINS` derived
from `caddy_frame_ancestors`, `AMO_TRUST_PROXY=1`, `AMO_TURNSTILE_SITE_KEY`
(public: the `hcw-addon-migration` widget's site key), `AMO_RATE_LIMIT_POSTS=10`,
`AMO_RATE_LIMIT_WINDOW_MINUTES=10`, `AMO_MAX_CONCURRENT=2`,
`AMO_ASSESSMENT_TTL_MINUTES=120`, `AMO_PUBLIC_BASE_URL`, `AMO_ALLOWED_ORIGINS`
empty, `AMO_TELEMETRY=0`, `AMO_WORKSPACE_PROVIDER=disabled`; `TURNSTILE_SECRET`
from the vault key.

## Owner steps

In the [Labs host runbook](../../runbooks/labs-host.md), "Tool add-ons":
create the widget, seed the secret, write the digest and site key in, run
`bootstrap.sh`, and read `http://127.0.0.1:18081/api/health` over SSH.
