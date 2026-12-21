# ADR-0004: Upstream/downstream for this AddOn: the Core publishes, this edition consumes and never forks

!!! note "Moved from the AddOn repository"
    Until 2026-12-21 this record lived in the AddOn repository's `docs/adr/` folder as `ADR-0004-upstream-downstream-for-this-addon.md`. That day
    the owner moved the AddOn's documentation to this site, and new decision records are written here. The
    text below is unchanged apart from its links; a path it names (such as `src/network_assessment/` or
    `PROVENANCE.md`) is a file in [HCW-NetworkEyes_AddOn](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn), or was one when the record was written.

> **Amended 2026-10-10.** The owner merged the Core lineage back into `saulpatinojr/HCW-NetworkEyes_App` the same day, so
> that repository is the App and the upstream of this edition; `Work-Cloud_Network_Core` is no longer written to. Read
> "the Core" below as the App. The engine wheel is a GitHub Release asset of each `engine-v*` tag there, pinned here by
> URL and sha256 (`core-update.yml`), so no PyPI step stands between a release and its adoption.

> **Note 2026-11-08 ([ADR-0006](../decisions/0006-the-engine-wheel-is-the-only-engine.md)).** The interim port is deleted and
> the wheel is the only engine, so "Interim: the ported engine" and the `PROVENANCE.md` clause below describe history.
> The hash pin of rule ids, severities and `applies_to` now lives in `tests/unit/test_engine.py` (it was
> `tests/unit/test_registry.py`), and the topology model marker each release must report is `MODEL_VERSIONS` in
> `tests/conftest.py` (`lab-1.0.0` left with the port).

Status: accepted, 2026-10-10. Scope: `HCW-NetworkEyes_AddOn` (downstream) and `saulpatinojr/HCW-NetworkEyes_App`
(upstream). Applies the program's ADR-0028 model (recorded in `HCW-AzMigrateOrchestrator_App`, copied into the
sibling Python AddOn) to this pair.

## Context

ADR-0028 settled the product model for every pair: the App (here the Core) is the freestanding upstream product that
owns the engine, rules and appliance edition and publishes packages; the AddOn is a strict, slim, downstream web-front
edition that depends on published, versioned artifacts and nothing else upstream, and adopts releases "if compatible".
For this pair the published artifact does not exist yet (ADR-0001), the Core is a different GitHub repository than the
archived `HCW-NetworkEyes_App` this program could write to, and the Core's refactor is specified in that archived
repository's `REFACTOR_APP.md` addressed to Core paths.

## Decision

| Repository | Holds | Publishes |
|---|---|---|
| `saulpatinojr/HCW-NetworkEyes_App` (**upstream**) | The engine (`packages/cna-azure-network-engine`: model, rules with a registry and `RULES_VERSION`, classifier, findings, Markdown/JSON report, Resource Graph normalizer; `[azure]` extra for discovery), the monorepo `cna` package, the appliance edition on Container Apps. Canonical ADR log. | `cna-azure-network-engine` (wheel, tag `engine-v*`), appliance image `docker.io/hybridcloudworks/cna` |
| `saulpatinojr/HCW-NetworkEyes_AddOn` (**downstream**) | Ingestion of uploaded exports, the in-memory store, the FastAPI lab API (`NA_*`), the pane, samples, docs, the lab image. Interim: the ported engine (ADR-0001). | Lab image `docker.io/hybridcloudworks/hcw-addon-network-assessment` |

1. **Direction.** Engine, rule, model and classifier work happens upstream. This edition changes ported code only through
   `PROVENANCE.md` entries while the port exists, and never once the wheel is pinned; a rule it wants is proposed
   upstream.
2. **Downstream flow.** A Core `engine-v*` release is the trigger. `.github/workflows/core-update.yml` (every six hours
   and on demand) compares the latest engine release with the pinned `ENGINE_REF`; when it differs it bumps the pin,
   re-locks, runs this edition's lint, unit, contract, security, catalog-drift and browser e2e suites, and opens a
   ready-for-review pull request labelled `compatible` or `needs-adaptation`. A compatible PR auto-merges only when the
   repository variable `CORE_AUTOMERGE` is `true`. Once the wheel is on PyPI, Dependabot's `uv` ecosystem proposes the
   same bumps and the interim workflow becomes redundant.

   *Note, 2026-10-31 ([pull request 68](https://github.com/saulpatinojr/HCW-NetworkEyes_AddOn/pull/68)).* The decision
   above stands; how it is enforced changed. The label comes from the bump job, which runs the new engine, so it is not
   trusted and no longer turns auto-merge on. With `CORE_AUTOMERGE` set to `true`, auto-merge is turned on for every
   bump pull request, and GitHub merges only a bump whose required checks pass on that pull request; auto-merge waits
   for them. The required checks are that independent gate: they cover the compatibility check's suites and the
   repository's other required checks, and they run again on the pull request itself. A bump that really breaks this
   edition fails them and does not merge until it is fixed. The label can also say `needs-adaptation` after a one-off
   failure in the bump job (its compatibility step is allowed to fail), and such a bump merges once its own checks pass;
   select **Disable auto-merge** on the pull request to hold one.
3. **Shared contracts the Core must keep.** Rule ids, severities and `applies_to` (hash-pinned in
   `tests/unit/test_registry.py`), `TOPOLOGY_MODEL_VERSION` (the lab's `lab-1.0.0` is declared equivalent to the Core's
   1.3.0 Azure subset), the flat `/api/health` envelope and the `hcw-addon` pane protocol, so one pane bundle serves
   both editions. The Core's `REFACTOR_APP.md` section 21 records the same table from its side.
4. **Boundary (ADR-0008 by analogy).** The Core's `[azure]` extra and discovery modules never enter this edition: the
   lock has no `azure-*`, `msal` or `boto3`; `edition.py` refuses them at import; `publish-images.yml` proves
   `import azure` fails inside the built image.

## Consequences

- This edition is freestanding in deployment (its own image, API, pane) and depends on published, versioned artifacts
  only, once they exist; until then it depends on nothing upstream at all.
- The Core's `REFACTOR_APP.md` is the contract for what it publishes; a change there that renumbers a rule or moves a
  symbol is a `needs-adaptation` PR here, never a silent fork.
- The archived `HCW-NetworkEyes_App` holds only the refactor plan; the implementation target is the Core.
