# ADR-0003: The lab edition runs on the lab host; the appliance on Azure Container Apps

!!! note "Moved from the AddOn repository"
    Until 2026-12-21 this record was `docs/adr/ADR-0003-lab-edition-on-the-lab-host-appliance-on-container-apps.md` in the AddOn repository
    [HCW-CloudAssessor_AddOn](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn). That day the owner moved the AddOn's documentation to this site,
    and new decision records for the AddOn are written in this folder. The text below is unchanged; a path it names
    (such as `packages/` or `edition.py`) is a path in the AddOn repository as it was when the record was written.
    The upstream decisions it cites by analogy (ADR-0008, ADR-0011 and ADR-0028) are the MigrateOrchestrator App's:
    [0008](../../../apps/migrate-orchestrator/decisions/0008-hard-edition-boundary-the-demo-cannot-construct-an-azure-provider.md),
    [0011](../../../apps/migrate-orchestrator/decisions/0011-uploads-are-never-persisted-and-every-demo-conclusion-carries-an-evidence-state.md) and
    [0028](../../../apps/migrate-orchestrator/decisions/0028-appliance-upstream-web-front-downstream.md).

Status: accepted, 2026-10-10. Scope: this repository (lab); `HCW-CloudAssessor_App` (appliance, by its `REFACTOR_APP.md` sections 12 and 15).

## Context

The website already operates a lab host (`*.lab.hybridcloudworks.com` behind Caddy, configured by the website
repository's Ansible) with a pane model, a status proxy and a hardening baseline, and ADR 0032 there reserves Compose
for Coder. The program decided that every AddOn is one hardened container on that host, published by digest to Docker
Hub, framed by the site. The appliance edition, by contrast, must run inside the client's Azure tenant under a managed
identity, which the lab host can neither offer nor should.

## Decision

- **Lab edition: the lab host.** One `docker_container` named `hcw-addon-cloud-assessment`, image
  `docker.io/hybridcloudworks/hcw-addon-cloud-assessment` by digest, loopback port 18083, hostname
  `cloud-assessment.lab.hybridcloudworks.com`, env from `group_vars`, secret from the host vault
  (`vault_addon_cloud_assessment_turnstile_secret`), run by the website repository's generic `addons` role with
  read-only root, `tmpfs /tmp`, `cap_drop ALL`, `no-new-privileges`, 512m, 256 pids, one CPU, the image's own
  `HEALTHCHECK`, no volumes, no socket, user-namespace remap composing with the image's uid 10001. This repository ships
  no Terraform for the host and only a local `docker-compose.yml` for development.
- **Appliance edition: Azure Container Apps**, specified upstream: one Consumption Container App per client scope with
  a user-assigned managed identity holding `Reader` and `Cost Management Reader`, image by digest, `min_replicas 1`,
  `max_replicas 1` recommended (scale-to-zero is an owner option because the in-memory snapshot is lost), Terraform in
  the App repository. The lab image refuses to start there (`edition.py`), and the appliance image is a different build
  target that is never framed by the site.
- **Publishing** for both is tag-driven, scanned before push (Trivy HIGH/CRITICAL, fixed only), with provenance, SBOM
  and attestation, through the Docker OIDC connection rather than long-lived registry credentials.

## Consequences

- The site's coupling to this AddOn is one digest in `group_vars` plus one app setting; rollback is the previous digest.
- The lab host's resource ceiling gains one container (512m / 256 pids); the website records it next to the Coder
  capacity assertion.
- Running the lab anywhere that offers an identity endpoint is impossible by construction, which keeps the two editions
  from being confused in deployment as well as in code.
