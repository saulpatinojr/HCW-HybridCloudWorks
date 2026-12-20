# Development guide

This page gets a computer ready to work on the Cloud Assessor App and runs
the same checks CI (the automated checks GitHub runs on every pull request) runs. The App's
[README](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/README.md#quick-start)
has the same commands in its quick start, with PowerShell and bash versions
side by side; the
[Makefile](https://github.com/saulpatinojr/HCW-CloudAssessor_App/blob/main/Makefile)
is where the `make` targets below are defined.

## What you need

- **Python 3.15.2 or a later 3.15 release.** The project refuses older ones
  (`requires-python = ">=3.15.2,<3.16"`, owner decision 2026-11-14).
- **[uv](https://docs.astral.sh/uv/)**, the tool that installs Python, the
  project's packages and runs its commands. Use uv 0.13.6 or newer if you
  want uv to download Python 3.15.2 for you; CI uses uv 0.13.8.
- **git**, and a clone of
  [HCW-CloudAssessor_App](https://github.com/saulpatinojr/HCW-CloudAssessor_App).
- Optional: **make** (the commands below are the targets it runs), the
  **Azure CLI** (only to run the appliance against your own subscription),
  **Terraform 1.9 or newer**, and **Docker** (only for the image checks).

## Set up once

From the folder you cloned into (bash; `make` is not installed by default on
Windows, and the PowerShell line follows):

```bash
make setup
```

```powershell
uv python install 3.15.2; uv python pin --no-project 3.15; uv sync --all-packages --extra azure
```

`make setup` pins the Python line and installs both packages with the
`azure` extra, the optional Azure libraries the appliance needs. When it
worked, the folder has a `.venv` subfolder and the command ends without an
error. If uv says the interpreter is older than 3.15.2, run
`uv python install 3.15.2` and repeat. Run `make setup` again after pulling
changes to `pyproject.toml` or `uv.lock`.

## The checks

Run these three before saying a change works. CI runs the same checks on
every pull request.

| Command | What it checks |
| --- | --- |
| `make lint` | `ruff` (a fast Python linter and formatter) lint and format; the criteria catalog (`scripts/check-catalog.py`); the documentation model (`scripts/check-docs-governance.py`); that every place naming the release version agrees (`scripts/check-release-version.py`); the pinned tool versions (`scripts/check-versions.sh`); and that `uv.lock` matches the two `requirements*.lock.txt` exports (`scripts/check-lockfiles.sh`) |
| `make test` | Every test, with coverage of the engine and the appliance. CI fails below 85 percent coverage |
| `make test-security` | The security and packaging suites on their own: the boundary tests, the no-secrets test and the wheel and lockfile tests |

The same in PowerShell, without `make`:

```powershell
uv run ruff check .; uv run ruff format --check .; uv run python scripts/check-catalog.py; uv run python scripts/check-docs-governance.py; uv run python scripts/check-release-version.py
```

```powershell
uv run pytest -q --cov=packages --cov=src --cov-report=term-missing; uv run pytest tests/security tests/packaging -q
```

The two `bash scripts/...` checks in `make lint` need bash (Git Bash on
Windows). Each command ends with a summary line: `All checks passed!` from
ruff, and `N passed` with no `failed` from pytest.

## Rules that are easy to get wrong

- **Dependencies are locked.** After changing `pyproject.toml`, run
  `make lock` and commit `uv.lock` and both `requirements*.lock.txt` files
  together. Never edit them by hand.
- **Engine changes are published changes.** A change under
  `packages/cloud-assessor-core` reaches the lab edition at the next
  release, so the pull request says so and adds a line to the add-on's
  [whats-new-upstream.md](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/blob/main/docs/whats-new-upstream.md).
  Evaluator kinds are only added, never renamed.
- **Test data is made up.** Use the placeholder subscription
  `00000000-0000-0000-0000-000000000001` and `hcw-sample-*` names. Never
  commit anything captured from a real environment (see
  [Data handling](data-handling.md)).
- **No secret, ever.** The appliance signs in with a managed identity or
  your own `az login`; a client secret in the environment stops it at
  startup.
- **Never `terraform apply` from an agent session,** and never call live
  Azure from one. `terraform validate`, `terraform test` (mock providers, no
  sign-in) and `plan` are fine.
- **Documentation goes on this site.** The App keeps its Markdown to the five root
  files and a few platform files; long-form pages belong in this section of the docs site.

## Running the appliance against your own subscription

Optional, and read-only. With the Azure CLI signed in (`az login`), this
PowerShell line works out your current subscription and starts the
appliance on port 8080:

```powershell
$env:CA_SCOPES = "/subscriptions/" + (az account show -o json | ConvertFrom-Json).id; $env:PORT = "8080"; uv run --extra azure python -m cloud_assessor_appliance
```

In a second window,
`Invoke-RestMethod http://127.0.0.1:8080/api/health | Select-Object edition, azureConnectivity, scope`
should print `appliance`, `managed-identity` (the field names the edition's design, not the sign-in in use, so it reads the same under `az login`) and the scope counts. A
`503 no_snapshot` from `/api/assessments/current` in the first minute is the
first refresh still running; a `403 results_not_public` after it is the
release gate working as intended.
