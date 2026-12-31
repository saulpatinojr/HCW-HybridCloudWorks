# Releases and images

This page covers how the NetworkEyes App turns a commit into signed images and a release: the tag names, the four
workflows that publish and clean up, the steps the owner takes to cut a release, and how the engine wheel is released
with its provenance. The workflow files are in
[`.github/workflows/`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/tree/main/.github/workflows) of the App
repository; their numbers are stable and they are referred to by file name.

## Tags in the image repository

All four images share one Docker Hub repository, `docker.io/hybridcloudworks/img-ne-appliance-app`. The name is written
once per workflow (`IMAGE_REPOSITORY`), and
[`test_image_repository_name.py`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/tests/security/test_image_repository_name.py)
fails if a workflow or script names another repository. The retired `cna` repository holds a different image and is
never used.

| Component | Each build (immutable) | Floating | Each release |
| --- | --- | --- | --- |
| CLI | `sha-<7>` | `latest` | `X.Y.Z` |
| API | `api-sha-<7>` | `api-latest` | `api-X.Y.Z` |
| Web | `web-sha-<7>` | `web-latest` | `web-X.Y.Z` |
| Migrator | `migrator-sha-<7>` | `migrator-latest` | `migrator-X.Y.Z` |

`<7>` is the first seven characters of the commit. A floating `*-latest` tag moves only while the built commit is
still current: it is the tip of `main`, or an earlier commit with nothing after it that changes a file the build reads.
Otherwise the run attaches its sha tags only. The `worker` image was retired on 2026-10-27; nothing builds it, and the
weekly cleanup deletes its old tags.

## The four workflows

```mermaid
flowchart LR
    push[push to main<br/>touching a build path] --> b200[200 · Build Container Images<br/>push by digest, scan, sign, attest, tag]
    b200 --> hub[(Docker Hub<br/>img-ne-appliance-app)]
    vtag[v*.*.* tag] --> r310[310 · Release CLI Tool<br/>verify, add version tags, GitHub Release]
    r310 --> hub
    etag[engine-v* tag] --> r320[320 · Release Engine Package<br/>build, test, attest, upload]
    r320 --> rel[(GitHub Releases)]
    cron[Mondays 06:00 UTC] --> c370[370 · Docker Hub Registry Cleanup]
    c370 --> hub
```

| Workflow | Starts on | What it does |
| --- | --- | --- |
| [`200-build-images.yml`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/.github/workflows/200-build-images.yml) | A push to `main` that changes a file the images are built from | Builds the four images and pushes each by digest only. Docker Scout scans them, each digest is signed with cosign and gets a SLSA provenance attestation, and only when all four pass does the `tag-images` job verify each digest again and attach the tags. The record of the build is the table in that job's step summary. A manual run can rehearse the Docker Hub sign-in; it leaves one `rehearsal-<run id>` tag that nothing prunes and is removed by hand. |
| [`310-release-version.yml`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/.github/workflows/310-release-version.yml) | A `v*.*.*` tag, or a manual dry run | Finds the four images `200` built for that commit (or the last build before it, when only documents, tests or another workflow changed since), verifies each, adds the version tags and creates the GitHub Release listing each tag and digest. It checks all four tags first and creates none if one already exists with another digest. A tag on a commit that changed a build file without a build fails and names the nearest built commit. |
| [`320-release-engine.yml`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/.github/workflows/320-release-engine.yml) | An `engine-v*` tag only (no dry run) | Checks the tag matches the engine's declared version, builds the wheel and source archive, installs the wheel on Python 3.15 and runs the engine's tests, makes the provenance, then attaches all three files to the GitHub Release. |
| [`370-registry-cleanup.yml`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/.github/workflows/370-registry-cleanup.yml) | Weekly, Mondays 06:00 UTC, or a manual run | Keeps, per component, the newest 10 sha tags, the `*-latest` tags, every release tag and any sha tag that shares an image with a non-sha tag; deletes the rest. A manual run is a dry run unless `dry_run` is set to `false`. |

Two more workflows are not part of publishing: `300-test-codebase.yml` (the tests and scans on every pull request,
whose job names are required checks) and `380-drawio-pin-check.yml` (a weekly reminder when the pinned draw.io editor
is behind). `390-repository-admin.yml` is the one owner-approved exception: manual, dry run by default, approved per run;
it deploys nothing.

!!! note "Builds that were never released can age out"
    The cleanup keeps only the newest 10 sha tags of each component. A deployer that runs a build between releases
    should copy that image to its own registry when it adopts it.

## Cutting a release

Releases are cut by the owner, dry run first.

1. In the browser, open
   [Actions, 310 · Release CLI Tool](https://github.com/saulpatinojr/HCW-NetworkEyes_App/actions/workflows/310-release-version.yml),
   choose **Run workflow**, branch `main`, and leave **dry_run** ticked (the default). The run finds and verifies the
   image of the latest build, prints what it would promote and the commit it was built from, and creates nothing.
2. If the summary looks right, tag that commit and push the tag from a clone of the App repository (bash or
   PowerShell; use the commit the summary shows and the next version number):
   `git tag vX.Y.Z <sha>` then `git push origin vX.Y.Z`.
3. The tag run adds the four version tags and creates the GitHub Release with the tags and digests.

The release workflow signs in to Docker Hub through its own ruleset on the Docker Hub OIDC connection, one that matches
release tags only (`refs/tags/v*`). The owner added it on 2026-12-18, and
every release since [`v0.9.0`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/releases/tag/v0.9.0) went through it; the
current one is [`v0.9.2`](https://github.com/saulpatinojr/HCW-NetworkEyes_App/releases/tag/v0.9.2). The one-time Docker Hub steps and what to do when a run fails are in
[`TODO.md` T-728](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/TODO.md).

Version `1.0.0` is reserved for the release made after the Critical and High rows of the 1.0 findings register are
closed and the `byo-api` firewall review is recorded
([`REVIEW.md` R-022](https://github.com/saulpatinojr/HCW-NetworkEyes_App/blob/main/REVIEW.md#r-022--version-100-release-identity)).

## The engine wheel and its provenance

Each `engine-v*` release attaches three files: the wheel (a ready-built Python package), the source archive
(`.tar.gz`), and `network_assessment_azure_engine-<version>.intoto.jsonl`, a keyless build-provenance attestation
that names the other two by their sha256 fingerprints and says which workflow run, from which commit, built them.

- Only the `attest` job may sign. It has `contents: read`, `id-token: write` and `attestations: write`, and does not
  check out the code. The build job stays read-only.
- The `release-upload` job creates no release until the provenance names exactly the files about to be attached, each
  with its sha256, and verifies against them.
- Releases up to `engine-v0.1.5` were made before this and have no provenance file. `engine-v0.1.6` (2026-12-21) is
  the first release that carries it, and its release run checked the file against the wheel and the sdist before it
  published them ([run 50751066910](https://github.com/saulpatinojr/HCW-NetworkEyes_App/actions/runs/50751066910)).
  The by-hand commands below have not yet been run against it.

To check a wheel before installing it, download the three files of one release and verify each package with a current
GitHub CLI. bash; set `VERSION` to the release you are checking (the example shows `engine-v0.1.6`, the first release with the file):

```bash
VERSION=0.1.6
REPO=saulpatinojr/HCW-NetworkEyes_App
NAME=network_assessment_azure_engine-$VERSION
gh release download "engine-v$VERSION" --repo "$REPO" --pattern "$NAME*"
gh attestation verify "$NAME-py3-none-any.whl" --repo "$REPO" --bundle "$NAME.intoto.jsonl" --signer-workflow "$REPO/.github/workflows/320-release-engine.yml" --source-ref "refs/tags/engine-v$VERSION"
gh attestation verify "$NAME.tar.gz" --repo "$REPO" --bundle "$NAME.intoto.jsonl" --signer-workflow "$REPO/.github/workflows/320-release-engine.yml" --source-ref "refs/tags/engine-v$VERSION"
```

Each `gh attestation verify` ends with exit code 0 when the file matches; any other exit code means the file is not the
one that workflow built, and it must not be installed. The command is described in the
[GitHub CLI manual](https://cli.github.com/manual/gh_attestation_verify), and the attestations themselves in GitHub
Docs, [artifact attestations](https://docs.github.com/en/actions/concepts/security/artifact-attestations).

### If a release run fails

GitHub locks a published release in this repository
([immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases);
the setting was on when it was read on 2026-12-31): its files and its tag cannot be changed. The tag of a deleted one can never be used for a release
again, so a published release is never deleted, not even a wrong one.

When a job of `310` or `320` that makes a release fails, times out or is cancelled, the release may already be public,
also when the job left no message. GitHub's answer can get lost after it has published, and a person can publish a draft
by hand. Open the [Releases page](https://github.com/saulpatinojr/HCW-NetworkEyes_App/releases) and find the entry for the tag:

- **Marked "Draft"**: it is not public, and only people who can write to the repository see it. Delete the entry (the tag
  stays), then press **Re-run failed jobs** if the cause was temporary, or release the next version.
- **Not marked "Draft"**: it is published. Leave it as it is. For an engine release, check it with the commands above. If
  they pass, it is complete; if not, release the next version.
- **No entry**: nothing was made public. Press **Re-run failed jobs** if the cause was temporary, or release the next
  version.

The [lab edition](lab-edition.md) pins the wheel by its release address and sha256, and its own scheduled workflow
opens a pull request for each new `engine-v*` release.
