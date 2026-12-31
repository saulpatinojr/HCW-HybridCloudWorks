# Network assessment: `HCW-NetworkEyes_App` and `HCW-NetworkEyes_AddOn`

The second pair of the [App-to-AddOn program](README.md). Its catalogue row has
been `available` since 2026-10-12 (#1089): `/tools/network-assessment` frames
the AddOn and the Tools menu lists it. Until then the row was `coming`.

| Fact | Value |
| --- | --- |
| Catalogue id | `network-assessment` |
| Site route | `/tools/network-assessment` (in the Tools menu) |
| AddOn origin | `https://network-assessment.lab.hybridcloudworks.com` (`panePath` `/`, `healthPath` `/api/health`) |
| Image | `docker.io/hybridcloudworks/img-ne-lab-addon`; the tag, the digest and the attestation identity are pinned in the `network-assessment` row of `lab-host/ansible/group_vars/all.yml`, which is the one place they are written down. Since 2026-12-31 the row pins `v0.2.1`, index digest `sha256:f738608c162dcd3e1e103c0ac0e57d843f16b792534dbb72028b11b6a51efef3`, published by the AddOn's `publish-images.yml` on its `v0.2.1` tag ([run 52893520373](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/actions/runs/52893520373)), and `gh attestation verify` accepted its signature on 2026-12-31. The release stops writing the text of an unexpected error to the log, and one upload no longer holds up every other request; the engine is unchanged. From 2026-12-29 to 2026-12-31 the row pinned `v0.2.0`, index digest `sha256:cdde831c202a96db19df24eb5fd04db0b81cb6ce722145046aba18079ae88e35`, published by the AddOn's `publish-images.yml` on its `v0.2.0` tag ([run 52446206013](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/actions/runs/52446206013)); Docker Hub's tag record gave the same digest on 2026-12-29, and GitHub's attestations API holds one build provenance record for it naming that workflow at `refs/tags/v0.2.0` and that run (the lab host's cosign check verifies the signature on deploy). The release gives the pane the look the website and every HCW app now share and moves the engine from 0.1.5 to 0.1.6, which rewords its rule texts and changes no rule id, severity or result. From 2026-12-16 to 2026-12-29 the row pinned `v0.1.6`, index digest `sha256:668027bf703211fc4931c59269c8f5637e30cfbaa4dd4e18bb959e27c05deaa6`, published by the AddOn's `publish-images.yml` on its `v0.1.6` tag ([run 49744764429](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/actions/runs/49744764429)); Docker Hub's tag record gave the same digest on 2026-12-16, and GitHub's attestations API holds one build provenance record for it naming that workflow at `refs/tags/v0.1.6` and that run (the lab host's cosign check verifies the signature on deploy). The release republishes the add-on on `python:3.15.3-slim-trixie`, whose Debian packages already carry the glibc fix (`libc6` and `libc-bin` `2.41-12+deb13u6`) for CVE-2026-136270 and CVE-2026-84243 ([#2196](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2196)): the build's `apt-get upgrade` had no libc package left to upgrade, and the run's Trivy scan found no HIGH or CRITICAL finding in the Debian packages. It also carries the dependency updates the AddOn merged since `v0.1.5`. From 2026-12-05 to 2026-12-16 the row pinned `v0.1.5` (digest `sha256:9b56efb88dadf935ab81703bdbf8acf32615c830f38b8298add6aec047c711cb`, [run 47458551003](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/actions/runs/47458551003)), a rebuild with no code change that picked up Debian's openssl fix (`openssl`, `libssl3t64` and `openssl-provider-legacy` `3.5.10-1~deb13u1`) for CVE-2026-107494 and CVE-2026-124709 and its zstd fix (`libzstd1` `1.5.7+dfsg-1+deb13u1`) for CVE-2026-124851 ([#2009](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2009)). From 2026-11-23 to 2026-12-05 the row pinned `v0.1.4` (digest `sha256:42cc86dfa9ed983600f6e116af87963fb116f34f684a88257a091bc2859b2844`, [run 45220987361](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/actions/runs/45220987361)), a rebuild that picked up Debian's glibc fix for CVE-2026-19499 and CVE-2026-5435 ([#1779](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1779)). From 2026-11-09 to 2026-11-23 the row pinned `v0.1.3` (digest `sha256:a7d77470c9f965da019696b7e30b25007b7c98b348c3fc4f38ea47855c6bf6b2`, [run 42563530777](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/actions/runs/42563530777)), the release that carries engine 0.1.5 (an upload whose resource names contain a word such as "may" no longer fails; the rule set is `2026.11.1`). From 2026-11-05 to 2026-11-09 the row pinned `v0.1.2` (digest `sha256:b8818f7a25610da372d0744f2b0584ccbea5d91a60518d02b68a48fbda99f381`), which cleared the apt CVE-2026-109518 finding ([#1562](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1562)). Before that the row pinned `v0.1.0` (digest `sha256:202bc43bba9b8842bc9594c1dbe203ff636fddf3514d4255b8a60aabcb60aa77`) from 2026-10-12; `v0.1.1` (2026-10-27) was never pinned. The host runs the new image once the owner re-runs the lab-host playbook |
| Lab host port | `127.0.0.1:18082` → container `8080` |
| Row status | `available`; capabilities granted to the pane `downloads` and `clipboard-write` (owner decision 2026-10-24, [#1354](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1354); the row held `navigate` and `downloads` before, copied from the migration row, although this AddOn never sends a `navigate` message) |
| Status proxy | `GET /api/public/addons/network-assessment/status`, reading `ADDON_NETWORK_ASSESSMENT_URL` (a plain app setting in `infra/functionapp.tf`) |
| Health `edition` | `lab`. Read from the live status route on 2026-10-24: configured, reachable, version 0.1.0. |
| Settings prefix | `NA_` |
| Vault key | `vault_addon_network_assessment_turnstile_secret` (the AddOn's own human-verification widget) |
| Site backend it calls | the lab host's Coder, to start a guided lab workspace: `CODER_URL` and `CODER_TEMPLATE_ID=na-guided-lab` in its `group_vars` row, and the `workspace` capability in its health answer |
| Pull request | App: <https://github.com/saulpatinojr/HCW-NetworkEyes_App/pull/179> (the `REFACTOR_APP.md` refactoring) |

## What the App keeps

The Cloud Network Assessment product: the web and API tiers, the
`network_assessment` Python package and the pipeline that builds, signs and
publishes the appliance images to `docker.io/hybridcloudworks/img-ne-appliance-app`,
which assess a network estate on Azure or AWS (the images read
`NETWORK_ASSESSMENT_APPLIANCE_CLOUD`, `azure` or `aws`). It also releases the engine as a wheel,
`network-assessment-azure-engine`, on `engine-v*` tags. The App's code moved
to a separate core repository on 2026-09-18 and was merged back on 2026-10-10,
so `HCW-NetworkEyes_App` is the single source again; the earlier core
repository is reference only (the App's `CLAUDE.md`, "What this repository
is"). The App's documentation is the
[NetworkEyes App section](../../apps/networkeyes/index.md).

## What the AddOn is

A Python 3.15 lab edition (`python:3.15.3-slim-trixie`): an uploaded Azure
Resource Graph export of network resources, assessed for topology,
segmentation and exposure, held in memory for two hours, with no cloud SDK in
the image and a startup refusal under any identity endpoint. The rules, model
and classifier come from the App's engine wheel, pinned on the `# ENGINE_REF`
line of the AddOn's `pyproject.toml` (engine 0.1.6 on 2026-12-29); the interim
port that used to live in the AddOn was deleted on 2026-11-08 (the AddOn's
ADR-0006). It follows the standard's health envelope, headers, pane protocol,
limits and hardening, with the `NA_` environment prefix. Its own pages are in
the [NetworkEyes add-on section](../../addons/networkeyes/index.md).

## How the row was flipped

One pull request (#1089): the row's `status`, `ADDON_NETWORK_ASSESSMENT_URL`
in `infra/functionapp.tf`, a `group_vars` row with the image digest and the
widget's site key, and the origin in `frame-src`, with the owner's widget and
vault key, as the [migration record](migration.md) and the
[runbook](../../runbooks/labs-host.md) describe.

The AddOn keeps a copy of the catalogue row in its integration guide,
`INTEGRATION.md` at its root (it was `docs/website-integration/` until
2026-12-21, and on 2026-10-24 that copy still showed the row from before the
flip). The weekly guide-drift check compares the copy with the site's row in
`frontend/src/data/addons/catalogue.js`, and the site's row is the one that
counts.
