# Cloud assessment: `HCW-CloudAssessor_App` and `HCW-CloudAssessor_AddOn`

The third pair of the [App-to-AddOn program](README.md). Its catalogue row has
been `available` since 2026-10-12 (#1089): `/tools/cloud-assessment` frames the
AddOn and the Tools menu lists it. Until then the row was `coming`.

| Fact | Value |
| --- | --- |
| Catalogue id | `cloud-assessment` |
| Site route | `/tools/cloud-assessment` (in the Tools menu) |
| AddOn origin | `https://cloud-assessment.lab.hybridcloudworks.com` (`panePath` `/`, `healthPath` `/api/health`) |
| Image | `docker.io/hybridcloudworks/img-ca-lab-addon`; the tag, the digest and the attestation identity are pinned in the `cloud-assessment` row of `lab-host/ansible/group_vars/all.yml`, which is the one place they are written down. Since 2026-12-31 the row pins `v0.2.1`, index digest `sha256:c32329037c72f09e9fbebfb785e6f80bba2d1eb9cdb2636071260caf779ccde8`, published by the AddOn's `publish-images.yml` on its `v0.2.1` tag ([run 52893264223](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/actions/runs/52893264223)), and `gh attestation verify` accepted its signature on 2026-12-31. The release stops writing the text of an unexpected error to the log, one upload no longer holds up every other request, and the engine moves from 0.5.0 to 0.6.0 (only its version number changed). From 2026-12-29 to 2026-12-31 the row pinned `v0.2.0`, index digest `sha256:1c1f17379dcd386c09baf1160d7d4e506029cd9eb4931944aa475f9089a68622`, published by the AddOn's `publish-images.yml` on its `v0.2.0` tag ([run 52446416047](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/actions/runs/52446416047)); Docker Hub's tag record gave the same digest on 2026-12-29, and GitHub's attestations API holds one build provenance record for it naming that workflow at `refs/tags/v0.2.0` and that run (the lab host's cosign check verifies the signature on deploy). The release gives the pane the look the website and every HCW app now share and moves the engine from 0.3.2 to 0.5.0, which leaves the scores and findings of an upload as they were. From 2026-12-16 to 2026-12-29 the row pinned `v0.1.6`, index digest `sha256:ff4286cc8716030675bd24beec8ffcd80ad9b3cc13d61e214ad0af0efe072349`, published by the AddOn's `publish-images.yml` on its `v0.1.6` tag ([run 49744784500](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/actions/runs/49744784500)); Docker Hub's tag record gave the same digest on 2026-12-16, and GitHub's attestations API holds one build provenance record for it naming that workflow at `refs/tags/v0.1.6` and that run (the lab host's cosign check verifies the signature on deploy). The release republishes the add-on on `python:3.15.3-slim-trixie`, whose Debian packages already carry the glibc fix (`libc6` and `libc-bin` `2.41-12+deb13u6`) for CVE-2026-136270 and CVE-2026-84243 ([#2196](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2196)): the build's `apt-get upgrade` had no libc package left to upgrade, and the run's Trivy scan found no HIGH or CRITICAL finding in the Debian packages. It also carries the dependency updates the AddOn merged since `v0.1.5`. From 2026-12-05 to 2026-12-16 the row pinned `v0.1.5` (digest `sha256:3770b857c38ee75d59673d380583038047bd1808c38afe55cd6b2a51f094ffef`, [run 47458541559](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/actions/runs/47458541559)), a rebuild with no code change that picked up Debian's openssl fix (`openssl`, `libssl3t64` and `openssl-provider-legacy` `3.5.10-1~deb13u1`) for CVE-2026-107494 and CVE-2026-124709 and its zstd fix (`libzstd1` `1.5.7+dfsg-1+deb13u1`) for CVE-2026-124851 ([#2009](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2009)). From 2026-11-23 to 2026-12-05 the row pinned `v0.1.4` (digest `sha256:f49b35daf61795116d168c5295631d8af45b041a1b5cc8ffda92880676fc05d7`, [run 45220970802](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/actions/runs/45220970802)), a rebuild that picked up Debian's glibc fix for CVE-2026-19499 and CVE-2026-5435 ([#1779](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1779)). From 2026-11-09 to 2026-11-23 the row pinned `v0.1.3` (digest `sha256:8f4caff82721df06562c000707e23b1d243251af5721f0a9a2b60c8c358692e9`, [run 42566448057](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/actions/runs/42566448057)), a rebuild with no code change that picked up Debian's zlib fix for CVE-2026-76844 and CVE-2026-85091 ([#1600](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1600)). From 2026-11-05 to 2026-11-09 the row pinned `v0.1.2` (digest `sha256:8865ecf3115bbdeb8581ef2597290bee5e162b9dc23d5c34f5c1d3c5b1cd404c`), which cleared the apt CVE-2026-109518 finding ([#1562](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1562)). Before that the row pinned `v0.1.0` (digest `sha256:d51be5be6496588d84bc56f843aa45971fab576bf4ee0d14968fd496888d551b`) from 2026-10-12; `v0.1.1` (2026-10-27) was never pinned. The host runs the new image once the owner re-runs the lab-host playbook |
| Lab host port | `127.0.0.1:18083` → container `8080` |
| Row status | `available`; capabilities granted to the pane `downloads` and `clipboard-write` (owner decision 2026-10-24, [#1354](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1354); the row held `navigate` and `downloads` before, copied from the migration row, although this AddOn never sends a `navigate` message) |
| Status proxy | `GET /api/public/addons/cloud-assessment/status`, reading `ADDON_CLOUD_ASSESSMENT_URL` (a plain app setting in `infra/functionapp.tf`) |
| Health `edition` | `lab`. Read from the live status route on 2026-10-24: configured, reachable, version 0.1.0. |
| Settings prefix | `CA_` |
| Vault key | `vault_addon_cloud_assessment_turnstile_secret` (the AddOn's own human-verification widget) |
| Site backend it calls | none in its `group_vars` row |
| Pull request | App: <https://github.com/saulpatinojr/HCW-CloudAssessor_App/pull/5> (the `REFACTOR_APP.md` refactoring) |

## What the App keeps

The Cloud Assessor's Azure appliance edition and the assessment engine
(`packages/cloud-assessor-core`: a declarative criteria catalogue, severity
and pillar weights, evaluator kinds, with unknown lowering coverage and never
score). The engine was first seeded in the AddOn repository (the AddOn's
ADR-0001), the App adopted it unchanged, and the App now owns it: each App
release publishes it as a wheel, and the AddOn installs that wheel (pinned on
the `# CORE_REF` line of its `pyproject.toml`, `v0.6.0` on 2026-12-31). The
AddOn deleted its seed copy when it adopted the first wheel. The App's
documentation is the [Cloud Assessor App section](../../apps/cloud-assessor/index.md).

## What the AddOn is

A Python 3.15 FastAPI lab edition (`python:3.15.3-slim-trixie`): an uploaded Azure Resource Graph export
assessed against the criteria catalogue, scored by pillar, held in memory for
at most 120 minutes with owner-token isolation, with no cloud SDK in the
image and a startup refusal under any identity endpoint, and a
`NOT-AN-AUDIT.md` in every bundle. It follows the standard's health envelope,
headers, pane protocol, limits and hardening, with the `CA_` environment
prefix.

## How the row was flipped

One pull request (#1089): the row's `status`, `ADDON_CLOUD_ASSESSMENT_URL` in
`infra/functionapp.tf`, a `group_vars` row with the image digest and the
widget's site key, and the origin in `frame-src`, with the owner's widget and
vault key, as the [migration record](migration.md) and the
[runbook](../../runbooks/labs-host.md) describe.

The AddOn keeps a copy of the catalogue row in its integration guide,
`INTEGRATION.md` at its root (it was `docs/website-integration/` until
2026-12-21, and on 2026-10-24 that copy still showed the row from before the
flip). The weekly guide-drift check compares the copy with the site's row in
`frontend/src/data/addons/catalogue.js`, and the site's row is the one that
counts. The AddOn's own pages are in the
[Cloud Assessor add-on section](../../addons/cloud-assessor/index.md).
