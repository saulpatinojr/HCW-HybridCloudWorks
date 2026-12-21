# Deployment: the lab host

!!! note "Moved from the AddOn repository"
    Until 2026-12-21 this page lived in the AddOn repository's `docs/deployment/lab-host.md`. On 2026-12-20 the owner
    decided that "/docs should not [be] documentation", and on 2026-12-21 approved moving the add-ons'
    own documentation to this site, so this is now the only copy. The text below is unchanged apart from its
    links; a path it names (such as `docs/api.md`) is where that file was when the text was written. See the
    [Cloud Crawler AddOn](index.md) overview for where each page went.

The lab edition runs on the website's lab host (the server behind `*.lab.hybridcloudworks.com`), as one container
named `hcw-addon-cloud-crawler`, reached at `https://cloud-crawler.lab.hybridcloudworks.com` through the host's
reverse proxy (the program that receives web requests and passes them on). The host is configured by the website
repository's Ansible (a tool that applies written settings to a server): `HCW-HybridCloudWorks/lab-host/ansible`, role
`addons`. This repository ships the image and nothing for the host: no Terraform, and a `docker-compose.yml` for local
development only ([ADR 0003](decisions/0003-runs-on-the-lab-host.md), `infrastructure/README.md`).

## The website's row

The website decides what runs, in one entry of `addons` in its
[`lab-host/ansible/group_vars/all.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/lab-host/ansible/group_vars/all.yml).
The website's file is the authority; this table says what each field is, and the values are as read there on
2026-12-17.

| Field | Value | Meaning |
| --- | --- | --- |
| `id` | `cloud-crawler` | Names the container and the lab name. |
| `enabled` | `true` | Whether the role runs the container. |
| `image` | `docker.io/hybridcloudworks/img-cc-lab-addon` | The image `publish-images.yml` publishes on a `v*` tag. |
| `image_tag` | `v0.3.4` | The release, for people to read. |
| `image_digest` | a `sha256:` value | The digest (a fingerprint of the exact image). The role pulls and runs the image by this value, not by the tag; the tag run prints it in its summary. |
| `attestation_identity_regexp` | this repository's `publish-images.yml` on a tag | The role checks, before it pulls, that the image carries a signed build record (an attestation) made by that workflow. |
| `port` | `18084` | Published on the host's loopback address only (`127.0.0.1:18084` to the container's `8080`), so only the reverse proxy can reach it. |
| `memory`, `pids_limit` | `512m`, `256` | The container's ceilings; the role also gives it one CPU. |
| `env` | the table below | Public settings. |
| `secret_env` | `TURNSTILE_SECRET` from the vault key `vault_addon_cloud_crawler_turnstile_secret` | The human-verification secret. It is never in Git; the role refuses to start the container when the vault key is not set. |

The role runs the container with a read-only root filesystem, `/tmp` in memory, every Linux capability dropped,
`no-new-privileges`, no volume and no mount, capped logs, a restart policy of `unless-stopped`, and the image's own
health check. The image runs as user id 10001 and writes nothing to disk (results live in memory), so the read-only
filesystem needs no exception. After starting it, the role waits for `http://127.0.0.1:18084/api/health` to answer.

## Environment

Every variable is listed in [`.env.example`](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/.env.example) and read in `src/cloud_crawler_lab/config.py`.

| Variable | On the lab host | Notes |
| --- | --- | --- |
| `PORT` | `8080` | Inside the container. |
| `CC_FRAME_ANCESTORS` | the host's `caddy_frame_ancestors` | Which pages may show the pane in a frame. The default is `'none'`. |
| `CC_SITE_ORIGINS` | the same list without `'self'` | The website origins the pane posts its state to; `/api/health` serves it as `siteOrigins`. |
| `CC_ALLOWED_ORIGINS` | empty | Other origins allowed to call the API. Empty because the pane and its API share one origin. |
| `CC_TRUST_PROXY` | `1` | The first `X-Forwarded-For` value, written by the host's reverse proxy, is the client address for the rate limit. |
| `CC_TURNSTILE_SITE_KEY` | the widget's site key | Public; `/api/health` serves it to the pane. |
| `TURNSTILE_SECRET` | from the host vault | Read once and never echoed. |
| `CC_RATE_LIMIT_POSTS`, `CC_RATE_LIMIT_WINDOW_MINUTES` | `10`, `10` | Uploads per client per window. |
| `CC_MAX_CONCURRENT` | `2` | Evaluations at once. |
| `CC_TTL_MINUTES`, `CC_MAX_ITEMS`, `CC_MAX_STORE_MB` | `120`, `200`, `64` | How long results are held, how many, and how many megabytes in all. |
| `CC_ALLOW_NO_TURNSTILE` | **never set** | It switches human verification off, for local runs only, and works only when no secret is set. Without it, uploads answer `503` until a secret is configured. |

The image itself sets `CC_STATIC_DIR=/app/web` and `CC_SAMPLES_DIR=/app/samples`. `CC_LOG_SILENT` is for tests.

## The reverse proxy

The role adds one route: the name `cloud-crawler.lab.hybridcloudworks.com` is passed to `127.0.0.1:18084`. When the
container is down, the proxy answers `503` with `This tool isn't available right now.` A direct visit to the lab name
is sent to the tool's page on the website, `https://hybridcloudworks.com/tools/cloud-crawler`, because the pane is
meant to be seen only inside that page.

## Update and rollback

1. Release a version here: [the operations runbook](runbook.md), "Releasing a version". The tag run
   publishes the image and prints its digest.
2. In the website repository, one pull request moves `image_tag` and `image_digest` in the row.
3. The owner runs the lab-host playbook; the role verifies the attestation, pulls by digest and recreates the
   container. It worked when `curl -s http://127.0.0.1:18084/api/health` on the host prints `"ok":true` with
   `"id":"cloud-crawler"` and the new `"version"`.

Rollback is the previous digest in the same row and another playbook run. Setting `enabled: false` in the row makes
the role remove the container. A restart empties every result held in memory, by design.
