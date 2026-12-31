# Cloud Crawler: `HCW-CloudCrawler_App` and `HCW-CloudCrawler_AddOn`

The fourth pair of the [App-to-AddOn program](README.md). Its catalogue row was
`coming` from 2026-10-24 and is `available` from the second of the two pull
requests for [#1357](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1357):
`/tools/cloud-crawler` frames the AddOn and the Tools menu lists it. (In
October 2026 the website was still deployed by hand, so the row went live on
the owner's next deploy; since 2026-11-09 a merge deploys the website by
itself, [#1613](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1613).) The first
pull request ([#1411](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1411))
made the host able to run the container and the site's backend able to reach it,
and the row stayed `coming` until the container ran and the status route
answered. The site-side row was added when the pair was introduced, ahead of a
release, the same way the network and cloud assessment rows were.

| Fact | Value |
| --- | --- |
| Catalogue id | `cloud-crawler` |
| Site route | `/tools/cloud-crawler` (in the Tools menu) |
| AddOn origin | `https://cloud-crawler.lab.hybridcloudworks.com` (the wildcard `*.lab` name resolves to the lab host's address; read from a public resolver on 2026-10-26) |
| Image | `docker.io/hybridcloudworks/img-cc-lab-addon:v0.5.1`, index digest `sha256:bcc8beb7cf1c5ebfc5c0b53f8137e0d4fa10ad483a0490e349b922dcc5588f68`, published by the AddOn's `publish-images.yml` on its `v0.5.1` tag ([run 52893513572](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/actions/runs/52893513572)), and `gh attestation verify` accepted its signature on 2026-12-31. The release stops writing the text of an unexpected error to the log, and the engine moves from 0.4.1 to 0.5.0 (only its version number changed). From 2026-12-29 to 2026-12-31 the row pinned `v0.5.0`, index digest `sha256:454301d4aa1d30c81b83de03f1d519b0a6eb1ba1d06b3d63007e995a4016fe98`, published by the AddOn's `publish-images.yml` on its `v0.5.0` tag ([run 52446622318](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/actions/runs/52446622318)); Docker Hub's tag record gave the same digest on 2026-12-29, and GitHub's attestations API holds one build provenance record for it naming that workflow at `refs/tags/v0.5.0` and that run (the lab host's cosign check verifies the signature on deploy). `v0.5.0` gives the pane the look the website and every HCW app now share and moves the engine from 0.4.0 to 0.4.1; no verdict changes. From 2026-12-27 to 2026-12-29 the row pinned `v0.4.0`, index digest `sha256:661fd29491a293822fc10d6abef49ad82b042f1b86eb0d26098330e38351a233`, published by the AddOn's `publish-images.yml` on its `v0.4.0` tag ([run 52077867268](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/actions/runs/52077867268), 2026-12-27); Docker Hub's tag record gave the same digest that day, and `gh attestation verify` accepted its signed build record, which names that workflow at `refs/tags/v0.4.0`. `v0.4.0` adds the findings as a spreadsheet file and five more decision rules, and carries engine `cloud-crawler-core` 0.4.0. From 2026-12-16 to 2026-12-27 the row pinned `v0.3.4` (digest `sha256:cd691659a0bee42b115dcdcb8fafbffd536f97c4ecd41787829c47c3ae9a109d`, [run 49744801121](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/actions/runs/49744801121)), a republish on `python:3.15.3-slim-trixie` whose Debian packages carry the glibc fix (`libc6` and `libc-bin` `2.41-12+deb13u6`) for CVE-2026-136270 and CVE-2026-84243 ([#2196](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2196)). From 2026-12-05 to 2026-12-16 the row pinned `v0.3.3` (digest `sha256:a51c88d3d7606dc514aa6f8a853a91295942c54ca0135b4587495271cef244e1`, [run 47458545948](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/actions/runs/47458545948)), a rebuild with no code change that picked up Debian's openssl fix (`openssl`, `libssl3t64` and `openssl-provider-legacy` `3.5.10-1~deb13u1`) for CVE-2026-107494 and CVE-2026-124709 and its zstd fix (`libzstd1` `1.5.7+dfsg-1+deb13u1`) for CVE-2026-124851 ([#2009](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2009)). From 2026-11-23 to 2026-12-05 the row pinned `v0.3.2` (digest `sha256:7438eb9992c8796a6726b56f8a1130748208afccb31d78801936ebcfffaf8958`, [run 45220993628](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/actions/runs/45220993628)), a rebuild that picked up Debian's glibc fix for CVE-2026-19499 and CVE-2026-5435 ([#1779](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1779)). From 2026-11-09 to 2026-11-23 the row pinned `v0.3.1` (digest `sha256:262784f9c3a9350eda1730d2e2bc57959f178b6334f9b0dc0d6861c008dd5e4b`, [run 42566470461](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/actions/runs/42566470461)), a rebuild of `v0.3.0` that picked up Debian's zlib fix ([#1600](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1600)). From 2026-11-05 to 2026-11-09 the row pinned `v0.3.0` (digest `sha256:7660672a10b2196630f2a97edc804f8013ab1c70e0d7b8091f9430ae3ef01f4c`, [run 42070419839](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/actions/runs/42070419839)). Before that, `v0.2.0` (digest `sha256:5a43c90bda9bed1d3472847f492b7c05405e6a6ce2d4aa7f4d9b519bb72daf28`, [run 40318349978](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/actions/runs/40318349978)) from 2026-10-26 |
| Lab host port | `18084` on `127.0.0.1` (the website's call, per the AddOn's ADR 0003; the next after the Cloud Assessor's 18083) |
| Lab host row | in `lab-host/ansible/group_vars/all.yml` since [#1411](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1411); on 2026-12-31 the status route named version 0.5.0, and the host runs the `v0.5.1` image the row pins since that day only after the owner's next playbook run. The steps are [the runbook's](../../runbooks/labs-host.md#cloud-crawler-the-host-steps) |
| Row status | `available`; the pane is granted `downloads` and `clipboard-write`, not `navigate` (why, below the table) |
| Status proxy | `GET /api/public/addons/cloud-crawler/status`, reading `ADDON_CLOUD_CRAWLER_URL` (a plain app setting in `infra/functionapp.tf`, applied by the owner's HCP Terraform run). On 2026-10-26 (its `asOf` was 16:06Z) it answered `configured: true, reachable: true`, version 0.2.0, edition `lab`, with the upload capabilities listed in the AddOn's guide |
| Settings prefix | `CC_` (the AddOn's `.env.example`) |
| Vault key | `vault_addon_cloud_crawler_turnstile_secret` (the AddOn's ADR 0003); the owner states it is in the host's vault, which no session can read. Whether it pairs with the widget's site key is proved only by one real upload (below) |
| Pull requests | App: <https://github.com/saulpatinojr/HCW-CloudCrawler_App>; AddOn: <https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn> |

**Why the pane gets `downloads` and `clipboard-write` and not `navigate`.** The
rule is that a pane is granted what it uses (website issue
[#1354](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1354)). The
pane's own code (`web/app.js` and `web/index.html` in the AddOn, read on
2026-10-26) saves the report and the sample files through download links and a
file made in the browser, which needs `downloads`; it copies the report with the
clipboard's write call, which needs `clipboard-write` and never the read call;
and it has no code that sends a `navigate` message, opens a window or changes the
page's address. It sends the site only its own state (`loading`, `ready`,
`working`, `unavailable`).

## Where it stands, read on 2026-10-26 and updated on 2026-11-05

- **The App has released.** [`v0.1.0`](https://github.com/saulpatinojr/HCW-CloudCrawler_App/releases/tag/v0.1.0)
  was released on 2026-10-26 and the AddOn adopted its engine unchanged.
- **The AddOn has an image with the upload route.** `v0.1.0` (engine adopted,
  no upload route) and `v0.2.0` (the first with the upload route) are on Docker
  Hub; `v0.2.0` was pinned here from 2026-10-26, because a row that promises an
  upload needs an image that can take one, and `v0.3.0` (the first that reads
  Terraform) replaced it on 2026-11-05 (the table above). The `v0.2.0` digest and attestation check are in
  [the tracking issue](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/issues/17#issuecomment-6415375789)
  and were re-checked for #1357 (`gh attestation verify` exited 0, and the
  signing certificate names `publish-images.yml` at `refs/tags/v0.2.0`). The
  AddOn's GitHub Release pages for `v0.1.0` and `v0.2.0` were published on
  2026-10-26 ([releases](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/releases)).
- **The host runs it.** The owner reported running the vault check and the
  lab-host playbook on 2026-10-26; [a session's note on #1357](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1357#issuecomment-6420765765)
  records it (the pasted `PLAY RECAP` showed the run completed, and the host
  recorded commit `cab8bcc4`). HCP Terraform's commit status on the merge commit
  of #1411 read Success that day, and a session then read the status route
  (`configured: true, reachable: true`, version 0.2.0) and the pane's address,
  which answers with `X-Addon-Id: cloud-crawler` and a `frame-ancestors` that
  allows the pane itself and the site's two origins only. The vault key and the
  certificate were not read by any session. The status answer and the pane's
  headers show the container started and the name is served over a certificate
  the site's backend accepts. The key was not empty (the playbook stops
  otherwise), but whether it is the right secret for the widget is not known
  until the first real upload (below).
- **Terraform reading arrived with the AddOn's `v0.3.0` (2026-11-05).** Until
  then the upload accepted a Terraform state or plan but the engine 0.1.0 did
  not read it, so the row's first summary ("or your Terraform") and the
  `terraform` entry in its `technology` list were taken out when the row was
  flipped, so that the row promised only what the lab did. The App released the
  readers as [`v0.1.1`](https://github.com/saulpatinojr/HCW-CloudCrawler_App/releases/tag/v0.1.1)
  (engine `cloud-crawler-core` 0.1.1), the AddOn took that engine and published
  `v0.3.0`, and the website's lab-host row moved to that image's digest and the
  row's summary and `terraform` entry came back in the same pull request as the
  digest, with the AddOn's integration guide changed in step (the weekly
  guide-drift check compares the two field by field). The whole thread is
  [HCW-CloudCrawler_AddOn#29](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/issues/29).
  The host runs the new image only after the owner re-runs the lab-host
  playbook ([the runbook's host steps](../../runbooks/labs-host.md#cloud-crawler-the-host-steps)).
- **Not verified by any session when the row was flipped:** the pane inside the
  site's frame in a real browser (the empty state and the theme), and one real
  upload with the human check, which is the only thing that proves the
  widget's secret pairs with its site key. Both are the owner's first
  checks after the deploy
  ([the runbook](../../runbooks/labs-host.md#cloud-crawler-the-first-real-upload)).

## What the App keeps

The Cloud Crawler engine (`cloud-crawler-core`) and the App edition, which runs
on Azure Container Apps beside an Azure MCP Server under a managed identity or
on-behalf-of authentication. The engine is seeded and versioned in the App and
adopted unchanged by the AddOn when the App releases: the AddOn installs the
App's release wheel, pinned on the `# CORE_REF` line of its `pyproject.toml`
(`cloud-crawler-core` 0.2.0, released and adopted on 2026-12-18). The App's
documentation is the [Cloud Crawler App section](../../apps/cloud-crawler/index.md).

## What the AddOn is

The lab edition. It **collects evidence but never fetches it**: a visitor
uploads an Azure Resource Graph export or a Terraform state or plan (read by
the engine since the AddOn's `v0.3.0`; a plan is read as what Terraform would
build); it validates,
hashes, redacts and normalises it, runs
deterministic drift detectors against the decision records in the session, and
answers with evidence, drift findings, draft decision records and review
proposals. Everything lives in memory and expires after two hours. It is
technically unable to reach Azure: no cloud SDK is installed, it refuses to
start if `azure`, `msal` or `boto3` can be imported or if any Azure identity
variable is set, and its health answer reports `azureConnectivity:
"disabled-by-design"`. Its README also describes a lab chat path in which the
site hands it evidence it obtained on the visitor's behalf; that path is
planned, not built (on 2026-12-21 the AddOn's routes are health, samples,
static files and uploads only), and would be reached by the site's Function App
over https exactly as `/api/health` is. The AddOn's own pages are in the
[Cloud Crawler add-on section](../../addons/cloud-crawler/index.md).

## How the row was flipped

The migration and cloud assessment rows flipped in one pull request
([migration](migration.md), [cloud assessment](cloud-assessment.md)). Here it
took two, so that the public catalogue never said `available` before the
container ran (owner decision of 2026-10-26, written on
[#1357](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1357) when
the first pull request was opened).

**First pull request,
[#1411](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/1411) (the host
side; the row stayed `coming`):**

- a `group_vars/all.yml` row with the image digest, the loopback port 18084, the
  `CC_` environment and the attestation identity;
- `vault_addon_cloud_crawler_turnstile_secret` in the vault-key table
  (`lab-host/README.md`) and the runbook's list of keys set by hand (the count
  of keys is stated in both and changed);
- `ADDON_CLOUD_CRAWLER_URL` in `infra/functionapp.tf`, declared in
  `scripts/assert-expected-plan.mjs` as exactly one added app setting;
- the owner's steps after the merge: the HCP Terraform run, the playbook run on
  the host and the status check ([the runbook](../../runbooks/labs-host.md#cloud-crawler-the-host-steps)).

**Second pull request (after the status route answered `configured: true,
reachable: true`):**

- the row's `status` set to `available` (`comingSince` and `comingReason`
  removed), `capabilities` set to what the pane uses (`downloads` and
  `clipboard-write`) and the summary and `technology` worded for what the lab
  does today (above);
- the origin in `frame-src` and in the three delegations of `Permissions-Policy`
  (`frontend/staticwebapp.config.json`), with the tests that list the available
  origins (`catalogue.test.js`, `csp.test.js`) and every count of available
  rows moved from three to four;
- in the AddOn's repository, `docs/website-integration/integration-guide.md`
  (now `INTEGRATION.md` at the AddOn's root; "Where it stands", the Image row,
  the loopback port and the pasted row),
  whose pasted row and loopback port the weekly drift check holds equal to the
  site's ([the runbook](../../runbooks/addon-guide-drift.md));
- what the review of the first pull request asked for: a test title and the
  API surface note that still said the setting was not provisioned; the
  `scripts (operations)` path filter in `.github/workflows/ci.yml` (the list of
  changed files that makes that CI job run), which now includes the registry
  file that `assert-expected-plan.test.mjs` reads; and the plan check's entry
  for `ADDON_CLOUD_CRAWLER_URL`, deleted now that the setting is applied, as its
  own comment said to do.

`lab-host/` is not touched by the second pull request on purpose: the site
counts every commit under `lab-host/` that merges after the host's last
playbook run as "the host is behind" (`functions/src/lib/labs/drift.js`), so a
wording change there would ask the owner for a playbook run that changes
nothing.
