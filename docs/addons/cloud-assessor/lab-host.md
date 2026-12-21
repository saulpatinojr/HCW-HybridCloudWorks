# Deployment: the lab host

!!! note "Moved from the AddOn repository"
    Until 2026-12-21 this page was `docs/deployment/lab-host.md` in the AddOn repository
    [HCW-CloudAssessor_AddOn](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn). That day the owner moved the AddOn's
    long-form documentation to this site, so there is one place to read it. The content was the
    same; only its links were updated to point where each file is now, and the website runbook this page named as `docs/labs-host.md`, which is `docs/runbooks/labs-host.md` in the website repository, is linked by its real place. A path such as
    `src/...` or `.github/workflows/...` is a path in the AddOn repository unless the page says otherwise.
    Its facts were checked against the code on 2026-12-21 and corrected where they had changed.

This AddOn is **hosted by the website repository's `addons` Ansible role** (`HCW-HybridCloudWorks/lab-host/ansible`),
as one `docker_container` named `hcw-addon-cloud-assessment` behind the host's Caddy, under
`cloud-assessment.lab.hybridcloudworks.com`. This repository ships no Terraform for the host and must not
(AddOn Integration Standard, section 3). What the role needs from here is below; everything else is the role's.

## The `addons[]` entry (website `lab-host/ansible/group_vars/all.yml`)

| Field | Value |
|---|---|
| `id` | `cloud-assessment` |
| `image` | `docker.io/hybridcloudworks/img-ca-lab-addon` |
| `image_tag` | the release tag, for humans (`v0.1.6` on 2026-12-21) |
| `image_digest` | the `sha256:…` printed by `publish-images.yml` in its run summary; the only coupling |
| `attestation_identity_regexp` | `^https://github\.com/saulpatinojr/HCW-CloudAssessor_AddOn/\.github/workflows/publish-images\.yml@refs/tags/`: before it pulls, the role checks that the image carries a signed build record (an attestation) made by this repository's `publish-images.yml` on a tag, and refuses a row that has a digest but no such line |
| `port` | `18083` (published as `127.0.0.1:18083:8080`; the role asserts loopback and uniqueness) |
| `memory` | `512m` |
| `pids_limit` | `256` |
| `env` | the public values in the table below |
| `secret_env` | `TURNSTILE_SECRET: vault_addon_cloud_assessment_turnstile_secret` (the role refuses to start the container when the vault key is unset) |
| `enabled` | `true` to run, `false` to remove the container (kill switch) |

Container flags the role applies: `read_only: true`, `tmpfs: ['/tmp']`, `cap_drop: ['ALL']`,
`security_opts: ['no-new-privileges:true']`, `restart_policy: unless-stopped`, the image's own `HEALTHCHECK`
(`/api/health` through urllib), `log_options` with a max size, one CPU, no volumes, no socket, the add-ons' own bridge network `hcw-addons` (no traffic
between containers; egress only to the verification endpoint), under the daemon's user-namespace remap. The image runs as uid 10001 and writes
nothing, so a read-only root filesystem needs no exceptions beyond `/tmp`. The role waits for
`http://127.0.0.1:18083/api/health` to answer 200.

## Environment

| Variable | Value on the host | Notes |
|---|---|---|
| `PORT` | `8080` | inside the container |
| `CA_FRAME_ANCESTORS` | `'self' https://hybridcloudworks.com https://www.hybridcloudworks.com` | must equal the host's `caddy_frame_ancestors`; the browser enforces both |
| `CA_SITE_ORIGINS` | `https://hybridcloudworks.com https://www.hybridcloudworks.com` | the role derives it from `caddy_frame_ancestors` minus `'self'` |
| `CA_ALLOWED_ORIGINS` | empty | the pane is same-origin with its API |
| `CA_TRUST_PROXY` | `1` | the first `X-Forwarded-For` value is the client address for rate limiting (Caddy sets it; nothing else can reach the port) |
| `CA_TURNSTILE_SITE_KEY` | the widget's site key | public; published by `/api/health` |
| `TURNSTILE_SECRET` | from the vault | never in `group_vars`, Git or the site |
| `CA_TTL_MINUTES` / `CA_MAX_ITEMS` / `CA_RATE_LIMIT_POSTS` / `CA_RATE_LIMIT_WINDOW_MINUTES` / `CA_MAX_CONCURRENT` | `120` / `200` / `10` / `10` / `2` | the defaults, written out in the row |
| `CA_ALLOW_NO_TURNSTILE` | **never set** | uploads fail closed without the secret |

## Caddy

The role renders `20-addons.caddy` with `@addon_cloud_assessment host cloud-assessment.lab.hybridcloudworks.com`,
`handle @addon_cloud_assessment { reverse_proxy 127.0.0.1:18083 }` and a `handle_errors` that answers 503 with
`This tool isn't available right now.` `lab_panes_only` already applies site-only `frame-ancestors` and the top-level
redirect to every lab name; this AddOn never sets `lab_top_level_allowed`. No DNS or certificate change: the `*.lab`
record and the wildcard certificate cover one-label names.

## Owner steps (once per AddOn)

1. **Create the human-verification widget** for `cloud-assessment.lab.hybridcloudworks.com` (managed challenge,
   hostname exactly that name) in the verification provider's dashboard, in the same account the site's widget lives
   in: `https://dash.cloudflare.com/?to=/:account/turnstile`. Copy the site key and the secret.
   `[REVIEW REQUIRED]` one widget per AddOn (standard section 21).
2. **Seed the secret in the lab-host vault** (bash on the host checkout of the website repository, the way its
   [labs-host runbook](../../runbooks/labs-host.md) describes; this line is bash):

   ```bash
   hcw-vault-set vault_addon_cloud_assessment_turnstile_secret
   ```

   The command prompts for the value; never paste it into a chat or a commit.
3. **Put the site key and the row in `group_vars/all.yml`** (`addons[]` above; `CA_TURNSTILE_SITE_KEY` in `env`).
4. **Docker Hub publishing** (the website's [Docker Hub publishing runbook](../../runbooks/docker-hub-publishing.md) has the shape): in Docker Home
   create an OIDC connection for this repository trusting `repo:saulpatinojr@34853639/HCW-CloudAssessor_AddOn@<repo-id>:ref:refs/tags/*`
   (the repository id is printed by the command below), then set the repository variables. PowerShell:

   ```powershell
   gh api repos/saulpatinojr/HCW-CloudAssessor_AddOn -q .id
   gh variable set DOCKERHUB_ENABLED --repo saulpatinojr/HCW-CloudAssessor_AddOn --body true
   gh variable set DOCKERHUB_CONNECTION --repo saulpatinojr/HCW-CloudAssessor_AddOn
   ```

   The last command prompts for the connection UUID. Until both variables exist, `publish-images.yml` builds and scans
   but does not push, and the website row stays `coming`.
5. **Release a version** the way the [runbook](operations-runbook.md#releasing-a-version-the-dry-run-then-the-owners-tag) describes (a dry run, then the
   owner's guarded tag), read the digest from the tag run's summary, pin it in `group_vars/all.yml`, and run the
   website's `bootstrap.sh`; the role checks the attestation, pulls by digest and recreates the container.
   A successful result: `curl -s http://127.0.0.1:18083/api/health` on the host prints `"ok":true` with
   `"id":"cloud-assessment"`, and `https://hybridcloudworks.com/tools/cloud-assessment` shows the pane.

## Update and rollback

Update: new tag, then its new digest, then one website pull request moving `image_tag` and `image_digest`, then `bootstrap.sh`. Rollback: the
previous digest in the same file and another run. A restart purges every in-memory assessment by design; the pane says
so before an upload.
