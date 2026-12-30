# Operations runbook (lab edition)

!!! note "Moved from the AddOn repository"
    Until 2026-12-21 this page lived in the AddOn repository's `docs/operations/runbook.md`. On 2026-12-20 the owner
    decided that "/docs should not [be] documentation", and on 2026-12-21 approved moving the add-ons'
    own documentation to this site, so this is now the only copy. The text below was moved unchanged apart from its
    links and one owner command, which named folders under the owner's Windows profile and now builds the same
    paths from `$HOME`; a path it names (such as `docs/api.md`) is where that file was when the text was written. See the
    [Cloud Crawler AddOn](index.md) overview for where each page went.
    Its facts were checked against the code on 2026-12-21 and corrected where they had changed.

This page holds the procedures this repository owns; the lab host that runs the container belongs to the website repository (see `infrastructure/README.md`), so there are three procedures so far: the base image
(next), Dependabot's Python updates, and releasing a version (the last section).

## Keeping the base image on the website's pin (`base-update`)

The lab image is built on a base image (the image a build starts from). The website decides which one, in its file
`lab-image/versions.env`. This repository keeps a copy of that choice in `infrastructure/docker/versions.env` and repeats
it on every `FROM` line (the line that names the starting image) of `infrastructure/docker/Dockerfile`. Once a day, at
07:37 UTC, the workflow [`base-update`](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/.github/workflows/base-update.yml) compares the two. When the website has
moved, it opens one pull request that changes `versions.env` and every `FROM` together. A person reviews and merges that
pull request; nothing is merged for you. On a normal day nothing happens: the run is green and prints `changed=false`.
Runs: <https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/actions/workflows/base-update.yml>. Open pull requests it
made: <https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/pulls?q=is%3Apr+is%3Aopen+head%3Abase-update%2Fwebsite-base>.
Until the proof at the end of this section has been run once and recorded in `VALIDATION.md`, this section describes what
the workflow is built to do, not what has been seen happening.

**When the pull request appears.** Wait for its checks (the `image` check builds the image on the new base), then merge it.
Success looks like this: the next run of the `base-follows-website` job in `security.yml` on `main` is green.

**If you need to change the pull request.** A commit you push to the branch `base-update/website-base` is kept: while the
branch already holds the website's pin, the daily run leaves the pull request alone. If the website moves again, the branch
is rebuilt from `main` and your commit is replaced. For a change that has to last, close the pull request and make the
change on your own branch. If the website moves back (or someone moves `main` to the website's pin by hand) while a pull
request is open, the next run closes it as no longer needed.

**When the run is red.** Open the failed step's log and look for a line that starts with `::error::`. The refusals in
the table below print one; a network failure while the website's file is being read may print only the tool's own message,
so read the log even when there is no such line. Do not rely on the weekly
`base-follows-website` job to show it: that job compares only the image and its digest (`BASE_IMAGE` and `BASE_DIGEST`), not
the Python version. It usually goes red as well when the website moves, but if the website changes only
`BASE_PYTHON_VERSION` to another minor line (for example 3.15 to 3.16), `base-update` refuses and goes red while the weekly
job stays green. So watch for failed `base-update` runs on their own (GitHub can notify the person who last changed the
workflow's `cron` line, as their notification settings allow, so do not count on an email; the Actions tab lists every run). What the run left behind depends on where it stopped:

- If the red step is in the first job, `plan`, or is the step called "Apply the move" in the second, nothing was pushed and
  no pull request was opened: those steps only read and edit files on the runner.
- If the red step is a later step of the second job (the token, the commit identity or "Open the pull request"), the branch
  `base-update/website-base` may already have been pushed without its pull request. Look before you act. Success: the first
  command lists the pull requests of that branch (open or closed; nothing is fine), and the second prints
  `refs/heads/base-update/website-base` when the branch exists. A branch without a pull request does no harm: the next
  successful run reuses it and opens the pull request.

  ```powershell
  gh pr list -R saulpatinojr/HCW-CloudCrawler_AddOn --head base-update/website-base --state all
  ```

  ```powershell
  gh api "repos/saulpatinojr/HCW-CloudCrawler_AddOn/git/matching-refs/heads/base-update/website-base" --jq ".[].ref"
  ```

| The `::error::` line says | What it means | What to do |
|---|---|---|
| `the website's base image is X, not Y` | The website switched to a different image repository. | A decision for a person: change `versions.env` and the `FROM` lines by hand if the new image is wanted here. |
| `the website moved Python from 3.15 to 3.16` | The website moved to a new Python minor line. The Dockerfile, `pyproject.toml` and `ci.yml` name the line (`python3.15`, `requires-python`, `PYTHON_VERSION`). | A decision for a person: adopt the new line by hand in one pull request, or wait. |
| `Dockerfile line N: FROM ... is neither an earlier stage nor ...` or `still carries` | The Dockerfile has a `FROM` (or another line) the script cannot move. | Fix the Dockerfile so every `FROM` that is not an earlier stage is exactly `BASE_IMAGE@BASE_DIGEST`, or move the pin by hand. |
| `expected exactly one BASE_... line`, `is not an image reference` or `is not sha256:` | A `versions.env` (the website's or this one) is malformed or repeats a key. | Read the file named in the message. If it is the website's file, tell the website's owner; do not edit this repository to match it. |
| `the registry did not show ...` | The digest does not exist, or Docker Hub did not answer. | Run it again later: `gh workflow run base-update.yml --ref main`. If it keeps failing, the website's digest is wrong: tell the website's owner. |
| `... lacks platforms that ... has` | The website's new digest dropped a platform the old one had (for example `linux/arm64`). | A decision for a person; do not merge anything until it is settled. |

**If the daily run goes quiet.** GitHub switches off scheduled workflows in a public repository after 60 days without
repository activity (a push, a merged pull request and the like count as activity). That would switch off `base-update` and
the weekly `base-follows-website` job in `security.yml` together, so in that one case the weekly job is not an independent
second check. To look, list the workflows and their state. Success: every row says `active`; a workflow GitHub has switched
off says `disabled_inactivity`. To switch the two back on, run the second command (it does no harm to a workflow that is
already on); success is that it prints a line saying the workflow was enabled.

```powershell
gh workflow list -R saulpatinojr/HCW-CloudCrawler_AddOn --all --json name,state,path | ConvertFrom-Json | Where-Object { $_.path -like ".github/workflows/*" } | Select-Object state, path | Format-Table -AutoSize
```

```powershell
gh workflow enable base-update.yml -R saulpatinojr/HCW-CloudCrawler_AddOn; gh workflow enable security.yml -R saulpatinojr/HCW-CloudCrawler_AddOn
```

**Proving it (run this once after the workflow first reaches `main`, and again after any change to `base-update.yml`).** It
uses a throwaway branch, so `main` is never touched. The commands are PowerShell. The previous digest used below is the one
this repository pinned until 2026-12-20 (`git log -p -- infrastructure/docker/versions.env`). If the registry no longer has it,
the run in step 5 stops with `the registry did not show ...`; take an older digest of the same `BASE_IMAGE` from that log.

**Read this before you start.** The workflow's pull request asks the repository owner for a review (`CODEOWNERS` names the
owner for every path), so a proof pull request looks exactly like a real one and is easy to merge by mistake. It happened
twice when the same workflow was first proved, in the Cloud Assessor add-on on 2026-10-27
([its record](https://github.com/saulpatinojr/HCW-CloudAssessor_AddOn/pull/59)): the owner's account merged the proof's pull
request into the throwaway branch about ten minutes after it opened, which is about when its checks finish, and the step
that needed it could no longer be done.
Nothing on `main` was affected, because the proof's pull requests go into the throwaway branch. To avoid it, do steps 5 to
11 in one sitting without pausing (they take about two minutes of waiting), and do not wait for the checks in step 8. If a
push in step 11 is refused because the proof's pull request was merged, reset the throwaway folder and begin again at
step 3: `git -C $wt fetch origin; git -C $wt reset --hard origin/proof/base-update`. Step 10 can be left out of a repeat.

1. Use one PowerShell window for every step (later steps use the variables set here). Set the names and a helper that starts
   the workflow on the throwaway branch and waits for the new run. Success: no output.

   ```powershell
   $repo = "saulpatinojr/HCW-CloudCrawler_AddOn"; $clone = Join-Path $HOME "Workspace\HCW-CloudCrawler_AddOn"; $wt = Join-Path $HOME "Workspace\HCW-wt-ccproof"
   ```

   ```powershell
   function Start-BaseUpdate { $before = gh run list -R $repo --workflow base-update.yml --branch proof/base-update --limit 1 --json databaseId --jq ".[0].databaseId"; gh workflow run base-update.yml -R $repo --ref proof/base-update; if ($LASTEXITCODE -ne 0) { Write-Host "the workflow could not be started (is base-update.yml on main yet?)"; return }; $global:run = $null; for ($i = 0; $i -lt 40 -and (-not $global:run -or $global:run -eq $before); $i++) { Start-Sleep -Seconds 3; $global:run = gh run list -R $repo --workflow base-update.yml --branch proof/base-update --limit 1 --json databaseId --jq ".[0].databaseId" }; if (-not $global:run -or $global:run -eq $before) { Write-Host "no new run appeared within two minutes"; return }; gh run watch $global:run -R $repo --exit-status }
   ```

2. First make sure the proof cannot meet a real update. It reuses the branch `base-update/website-base`, which a real update
   (the website's pin differing from `main`'s) uses too, and step 11 puts the throwaway branch back to what `main` holds.
   So the proof is only safe when `main` already has the website's pin. In that case the daily run at 07:37 UTC changes
   nothing while the proof is going on (it also looks only at pull requests into `main`, and the proof's pull requests go
   into the throwaway branch). Two checks. Success: the first command prints `same: the website and main hold the same pin`
   and `lines read: 3 and 3`; the second prints nothing (or `no pull requests match`).
   If the first says `DIFFERENT`, stop: a real update is due. Let the daily run open the real pull request (or start it with
   `gh workflow run base-update.yml --ref main`), merge it, and begin again. If the second lists a pull request, stop: it
   is a real one.

   ```powershell
   $a = gh api "repos/saulpatinojr/HCW-HybridCloudWorks/contents/lab-image/versions.env" -H "Accept: application/vnd.github.raw+json" | Where-Object { $_ -match "^BASE_" }; $b = gh api "repos/$repo/contents/infrastructure/docker/versions.env?ref=main" -H "Accept: application/vnd.github.raw+json" | Where-Object { $_ -match "^BASE_" }; if (-not $a -or ($a -join "|") -ne ($b -join "|")) { "DIFFERENT: stop and read the note under this step" } else { "same: the website and main hold the same pin" }; "lines read: $(@($a).Count) and $(@($b).Count)"
   ```

   ```powershell
   gh pr list -R $repo --head base-update/website-base --state open
   ```

   Then make a throwaway branch in its own folder. Success: the command prints `HEAD is now at` and a commit of `main`.

   ```powershell
   git -C $clone fetch origin; git -C $clone worktree add $wt -b proof/base-update origin/main
   ```

3. Put the pin one release back, in `versions.env` and both `FROM` lines. Success: the second line shows 2 files changed.

   ```powershell
   foreach ($p in "infrastructure\docker\versions.env", "infrastructure\docker\Dockerfile") { $f = (Resolve-Path -LiteralPath (Join-Path $wt $p)).Path; $t = [System.IO.File]::ReadAllText($f); [System.IO.File]::WriteAllText($f, $t.Replace("sha256:614f36057c9e5cc2d5e0f537d9e6986170e27bc010d05aefe969ab3e11da9f5f", "sha256:b70a7fb3e60ceaf202ec9643be7d05cfddd334840ec58c54cda64242d743e41d")) }; git -C $wt diff --stat
   ```

   If the first digest is no longer the pin in `main`'s `versions.env`, nothing changes and `git diff --stat` prints nothing: read
   the `BASE_DIGEST` line of `versions.env` and use that value in place of the first digest.

4. Commit and push it. Success: the push prints `[new branch]  proof/base-update -> proof/base-update`.

   ```powershell
   git -C $wt -c user.email=34853639+saulpatinojr@users.noreply.github.com -c user.name="saulpatinojr" commit -am "proof: base image one release back"; git -C $wt push -u origin proof/base-update
   ```

5. Run the workflow on that branch and wait for it. Success: it ends with both jobs green (`plan` and `open-pr`).

   ```powershell
   Start-BaseUpdate
   ```

   If it ends red, read the `::error::` line (table above) and stop; this is the proof failing, which is what it is for.

6. Read what the plan decided. Success: the lines show `changed=true`, `old=python:` with `b70a7fb3e60ceaf2`, `new=python:`
   with `614f36057c9e5cc2` (or the website's newer pin), and a list of platforms that includes `linux/386` and
   `linux/s390x`. (These patterns match only what the run printed, not the script text, so they cannot match by accident.)

   ```powershell
   gh run view $run -R $repo --log | Select-String "changed=true|old=python:|new=python:|linux/386|linux/s390x"
   ```

7. Find the pull request it opened. Success: exactly one pull request; its base is `proof/base-update`; its title is
   `CI: the base image follows the website's current digest (` and 12 characters and `)`; its author is `app/hcw-main-admin`;
   and the last line shows the ticked box `- [x] The new digest is an index` (an unticked `[ ]` means the registry could not
   show the old digest, which the plan log's warning would also say).

   ```powershell
   $pr = gh pr list -R $repo --head base-update/website-base --state open --json number --jq ".[0].number"; gh pr list -R $repo --head base-update/website-base --state open --json number,url,baseRefName,title,author; gh pr view $pr -R $repo --json body --jq .body | Select-String "\[.\] The new digest is an index"
   ```

8. See that its checks started. Success: the list shows `lint`, `test`, `image`, `pip-audit` and `secret-scan`, pending or
   passing; they exist only because the pull request was opened with the App token. (`dependency-review` and CodeQL run
   only for pull requests into `main`, so they are not expected on the proof's pull request, which goes into the throwaway
   branch.) Do not wait for them to finish: that takes about ten minutes, which is when the pull request is most likely to be
   merged by mistake (see above). In the Cloud Assessor add-on's proof (the same workflow, run there first) they all finished
   green. Also note whether the pull request says it needs an extra approval.

   ```powershell
   gh pr checks $pr -R $repo
   ```

9. Check the commit is credited to the App's bot user. Success: a line that names `hcw-main-admin` (GitHub may print it with
   or without `[bot]` after it).

   ```powershell
   gh pr view $pr -R $repo --json commits --jq ".commits[].authors[].login"
   ```

10. Check that a person's commit on the pull request branch survives a second run. Success: the run is green; a line shows
    `left alone` (matched on the run's own notice, not on the script text); the job list shows `open-pr: skipped`; the last
    line printed is the commit you pushed. (An empty commit proves the guard; it does not prove what happens to a changed file.)

    ```powershell
    git -C $wt fetch origin base-update/website-base; git -C $wt switch -c proof/person-fix origin/base-update/website-base; git -C $wt -c user.email=34853639+saulpatinojr@users.noreply.github.com -c user.name="saulpatinojr" commit --allow-empty -m "proof: a fix a person pushed"; git -C $wt push origin HEAD:base-update/website-base; Start-BaseUpdate; gh run view $run -R $repo --log | Select-String "##\[notice\].*left alone"; (gh run view $run -R $repo --json jobs | ConvertFrom-Json).jobs | ForEach-Object { "$($_.name): $($_.conclusion)" }; git -C $wt fetch origin; git -C $wt log origin/base-update/website-base -1 --format=%s
    ```

11. Check that a pull request that has become unnecessary is closed. Move the throwaway branch to the website's pin (undoing
    the commit of step 4 does that, because step 2 checked that `main` holds the website's pin) and run again. Success: the run is green; a line shows `obsolete`; the job list shows `open-pr: success`; the last line prints
    `CLOSED`. The workflow closes it by deleting the branch `base-update/website-base`. If the last line prints `OPEN` or
    `MERGED`, the proof has found a fault: record it and do not clean up before reading the `open-pr` log.

    ```powershell
    git -C $wt switch proof/base-update; git -C $wt -c user.email=34853639+saulpatinojr@users.noreply.github.com -c user.name="saulpatinojr" revert --no-edit HEAD; git -C $wt push origin proof/base-update; Start-BaseUpdate; gh run view $run -R $repo --log | Select-String "##\[notice\].*obsolete"; (gh run view $run -R $repo --json jobs | ConvertFrom-Json).jobs | ForEach-Object { "$($_.name): $($_.conclusion)" }; gh pr view $pr -R $repo --json state --jq ".state"
    ```

12. Clean up. This deletes only what the proof made: the branch `base-update/website-base` (step 11 may already have deleted it,
    and then the delete command answers that the reference does not exist, which is fine), the throwaway branch and its
    folder. First check that the branch has not become a real one since step 2 (for example because the website moved while
    you were working). Success: the first command prints nothing (or `no pull requests match`). If it lists a pull request
    into `main`, stop and do not delete the branch: it is a real pull request, and the proof must be cleaned up by hand around
    it. Success of the second command: it prints nothing (or `no pull requests match`), so no pull request is left open.

    ```powershell
    gh pr list -R $repo --head base-update/website-base --base main --state open
    ```

    ```powershell
    gh api -X DELETE "repos/$repo/git/refs/heads/base-update/website-base"; git -C $clone push origin --delete proof/base-update; git -C $clone worktree remove --force $wt; git -C $clone branch -D proof/base-update proof/person-fix; gh pr list -R $repo --head base-update/website-base --state open
    ```

Record the run links, the pull request link and what steps 7 to 11 showed in `VALIDATION.md`.

## Keeping Dependabot's Python updates working (the engine's static metadata)

Dependabot is GitHub's service that opens a pull request when a dependency has a newer version. Every Monday at 06:00 UTC
it looks at this repository (settings: [`dependabot.yml`](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/.github/dependabot.yml)). For Python it works through `uv`
(the tool that installs Python packages here). It edits `pyproject.toml` (the file that lists what the project needs), then
asks uv to rebuild `uv.lock` (the file that records the exact version and checksum of every package), once for each package
it wants to update. If that rebuild fails, that package gets no pull request; on 2026-10-27 it failed for all four packages
Dependabot tried (`ruff`, `fastapi`, `certifi`, `coverage`), so the job finished red and no Python pull request was opened. The job's runs are listed on the
repository's [Dependabot page](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/network/updates).
Until a Dependabot run after this change has been seen green and recorded in `VALIDATION.md`, this section describes what the
change is built to do, not what has been seen happening.

**What went wrong (2026-10-26 and 2026-10-27, issue [33](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/issues/33)).**
The engine (`cloud-crawler-core`, the detector library written in the App repository) is pinned by the address of its release
file, a wheel (the Python package file, ending `.whl`). The Python job then failed for every package it tried with
`private_source_authentication_failure`, which Dependabot's
[error list](https://docs.github.com/en/code-security/reference/supply-chain-security/troubleshoot-dependabot/dependabot-errors)
describes as "can't authenticate to a private package registry". That wording is misleading here: the App repository is
public. What the [log of the failed run](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/actions/runs/40499840932)
shows, in order:

1. Dependabot runs `uv lock --upgrade-package <the package it wants to update>`.
2. uv needs the engine's metadata (its name, version and what it depends on) and, for a file at an address, its first
   request is a HEAD (a request that asks only for the file's headers, not the file;
   [uv issue 18998](https://github.com/astral-sh/uv/issues/18998) describes this habit).
3. GitHub answers the release address with a redirect (HTTP 302) to a short-lived signed download link on
   `objects.githubusercontent.com`.
4. The signed link answered uv's HEAD with `401` (HTTP's "not authorised"; the job log shows the 302 and then the 401,
   for every package it tried).
   Dependabot's uv code
   ([`lock_file_error_handler.rb`](https://github.com/dependabot/dependabot-core/blob/main/uv/lib/dependabot/uv/file_updater/lock_file_error_handler.rb),
   read on 2026-10-27) turns a uv error that mentions "authentication", "unauthorized", "forbidden" or an HTTP status of
   401 or 403 into `PrivateSourceAuthenticationFailure`, without checking that anything is private. The job log does not
   print uv's own error text, so that uv's message matched that pattern is inferred from the result.

Why the signed link refused the HEAD is also an inference (a link signed for downloading may not accept a HEAD). It was not
reproduced: from the machine used on 2026-10-27 GitHub redirected to a different host, `release-assets.githubusercontent.com`,
and that host answered both HEAD and GET with 200. A local run of the same uv version (0.13.5) did send the HEAD, so the
first half of the chain was seen on both sides. On 2026-11-13 a cloud session did see the whole chain: uv 0.13.7, locking a
copy of this project with the entry below taken out, sent the HEAD, GitHub redirected it to `objects.githubusercontent.com`,
and that host answered `401`, so the lock failed (a GET of the same address went to `release-assets.githubusercontent.com`
and downloaded). The fix does not depend on the reason for the 401.

**The fix.** `pyproject.toml` holds the engine's dependency list itself, in the entry `[[tool.uv.dependency-metadata]]`
([uv's description](https://docs.astral.sh/uv/concepts/resolution/)), copied from the wheel's own `METADATA` file (the
description file inside the wheel). With it, uv has nothing to ask the address. `uv.lock` records the entry in its
`[manifest]` block. The wheel's address and its sha256 in the lock are unchanged, so the image build still checks the
engine's checksum, and the image build's `uv export` output is byte-identical.

**Which uv versions this works for.** Measured on 2026-10-27 by locking from an empty cache and counting requests to the
engine's address (the entry is meant for packages that do not declare their metadata, so skipping the fetch is what uv
does today, not something its documentation promises):

| uv version | Requests to the engine's address before the change | With the entry |
|---|---|---|
| 0.13.5 (what Dependabot ran: the line `Package manager uv, Info : uv 0.13.5` in its job log) and 0.13.6 (the newest at the time) | a HEAD, then a GET | none |
| 0.13.8 (the version `ci.yml` pins now; measured 2026-11-13 the same way, from an empty cache, before it was adopted) | a HEAD (answered `401` from that session, so the lock failed) | none |
| 0.13.7 (the version `ci.yml` pinned from 2026-11-13 until the move to 0.13.8; measured 2026-11-13) | a HEAD (answered `401` from that session, so the lock failed) | none |
| 0.12.0 and 0.11.32 (the version `ci.yml` pinned until 2026-11-13) | one GET (a full download); never a HEAD | one GET |

So only the newer uv sends the HEAD, and the entry is what keeps it away from the address. Since CI moved to uv 0.13.7 (0.13.8 now),
this matters for CI too: without the entry, the `uv lock --check` step in `ci.yml` would send the same HEAD. If Dependabot's image moves to a uv that behaves differently, the job could fail again; the log
line above tells you which uv it used.

Things that look like fixes and are not:

- **Telling Dependabot to ignore `cloud-crawler-core`.** The failures were raised while updating `ruff`, `fastapi`,
  `certifi` and `coverage`, not the engine: uv re-reads the engine's metadata whatever package is being updated. An
  `ignore` entry changes which pull requests Dependabot wants, not what uv does while it rebuilds the lock.
- **A `registries` entry in `dependabot.yml`.** That setting gives Dependabot a login for a private package index or
  private repository. The App repository is public, so there is nothing to log in to, and it would mean keeping a secret for
  no gain.
- **Pinning the engine with `git+https://`.** A git pin has no checksum, and the image build installs with
  `pip --require-hashes`, so it would break the build (the header of `core-update.yml` says the same).
- **Publishing the engine to a package index** would work but is a separate decision about where the engine is published.

**What you do when the engine moves.** Normally nothing. When the App tags a new release, `core-update.yml` opens a pull
request ([open ones](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/pulls?q=is%3Apr+is%3Aopen+label%3Acore-update))
and moves the pin and the entry's `version` line (the one that ends in `# CORE_METADATA`) together, with
`scripts/bump_core_pin.py`. The run has two jobs: `bump` runs the tests against the new engine with no secret, and
`pull-request` checks `bump`'s files against ones it makes itself before it uses the App key. If `pull-request` stops with
"the bump artifact is refused", the two did not match: read that job's log and do not simply re-run it. The entry's
`requires-dist` list (what the engine depends on) and its `provides-extra` list (the optional extras the engine offers, none
today) are copies, so the test `test_static_metadata_matches_the_installed_wheel` compares them with the wheel that really
got installed, extras and all (`pydantic[email]` is not `pydantic`: the image installs the lock without resolving anything,
so an extra that is missing from the lock is missing from the image). Two more tests look at the new release:
`test_engine_requires_only_pydantic` fails for any dependency other than a plain `pydantic`, and
`test_wheel_accepts_every_python_the_project_allows` fails if the engine's `Requires-Python` refuses a Python version the
project's own `requires-python` allows. If one of them fails, the compatibility check in the workflow run goes red and the
pull request carries the label `needs-adaptation`. Then:

1. Print the new wheel's metadata. These are two PowerShell commands, run one after the other in the same window from any
   folder; the first downloads the latest release's wheel into a new temporary folder, the second reads it. The latest
   release is the one the pull request adopts unless the App has tagged another since, so check that the `Version:` line
   equals the version in the pull request's title. Success: the second prints lines starting `Name:`, `Version:`,
   `Requires-Python:` and `Requires-Dist:` (one `Requires-Dist:` line per dependency, and a `Provides-Extra:` line only if
   the engine gained extras).

   ```powershell
   $dir = Join-Path $env:TEMP ("engine-wheel-" + (Get-Date -Format "yyyyMMdd-HHmmss")); gh release download -R saulpatinojr/HCW-CloudCrawler_App --pattern "*.whl" --dir $dir
   ```

   ```powershell
   Add-Type -AssemblyName System.IO.Compression.FileSystem; $zip = [IO.Compression.ZipFile]::OpenRead((Get-ChildItem "$dir\*.whl").FullName); $entry = $zip.Entries | Where-Object { $_.FullName -like "*.dist-info/METADATA" }; (New-Object IO.StreamReader($entry.Open())).ReadToEnd() -split "`n" | Select-String "^(Name|Version|Requires-Python|Requires-Dist|Provides-Extra):"; $zip.Dispose()
   ```

2. Look at every `Requires-Dist:` line that is not a plain `pydantic`, and at every `Provides-Extra:` line. A new
   dependency, or an extra on `pydantic` (for example `pydantic[email]`, which brings in more packages), is new code in the
   image and needs a person's decision before the pull request is merged. Check it against the edition's rules: the
   "Never weaken" bullet in [`CLAUDE.md`](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/CLAUDE.md) (no cloud SDK and no way to build a cloud credential, proved by
   `tests/security/test_edition_boundary.py`; nothing that fetches evidence or opens connections), its licence, and whether
   it is maintained. `security.yml` audits the locked packages with `pip-audit`. If it is not acceptable, do not merge; tell
   the owner. If it is approved, change `test_engine_requires_only_pydantic` in `tests/security/test_engine_adoption.py`
   in the same pull request so that it allows exactly that dependency (it fails on purpose for anything else), and write
   who approved it in the pull request description.
3. On the pull request's branch, edit the entry `[[tool.uv.dependency-metadata]]` in `pyproject.toml` so that its
   `requires-dist` list says what step 1 printed on the `Requires-Dist:` lines (all of them, including any that end in
   `; extra == "..."`) and, if step 1 printed `Provides-Extra:` lines, set `provides-extra = ["name", ...]` to exactly
   those names (replace the old list; if step 1 printed no `Provides-Extra:` line, remove the `provides-extra` field, or
   the tests will find a stale one). Python writes the same range in a different order (`pydantic<3,>=2.14` and `pydantic>=2.14,<3` are the same
   range), and the test accepts either order, but not a missing extra or a different spelling of the requirement. Leave
   `requires-python` out of the entry: Dependabot copies the first `requires-python` in `uv.lock` over every other one, so a
   different range there would break the lock of its pull requests (`test_static_metadata_does_not_set_requires_python`
   holds this).
4. Compare the `Requires-Python:` line from step 1 with the project's own `requires-python` in `pyproject.toml`
   (`>=3.15.2,<3.16` today). The test `test_wheel_accepts_every_python_the_project_allows` tries every version from 3.0.0
   to 3.40.99 that the project range allows and fails if the engine refuses any of them. If it fails, a person decides:
   either raise the project's `requires-python` to what the engine accepts (and change every place that names a Python
   version: `.python-version`, the Python in `infrastructure/docker/Dockerfile`, `PYTHON_VERSION` in `ci.yml`, and the
   `python-version: "3.15"` lines in `.github/workflows/core-update.yml` and `.github/workflows/security.yml`; search
   for `python-version` and `3.15` to catch any added later), or do not adopt that release.
5. Rebuild the lock with the uv version `ci.yml` names in `UV_VERSION` (0.13.8 today; use the number that file shows). It
   runs `uv` from a temporary environment, in the folder of the pull request's branch, and prints `Resolved` and a package
   count when it worked. Then push the change.

   ```powershell
   uvx uv@0.13.8 lock
   ```

   Success: the pull request's `lint` and `test` checks go green, including `test_static_metadata_matches_the_installed_wheel`.

**How to check that Dependabot is healthy.** Success is a run called `uv in /. - Update` with the result `success`. This
PowerShell command lists the latest runs (the outer brackets matter in Windows PowerShell 5.1, which otherwise prints
empty values). A failed run of the old kind has `private_source_authentication_failure` in its log, naming the engine's
release address.

```powershell
(gh run list -R saulpatinojr/HCW-CloudCrawler_AddOn --workflow "Dependabot Updates" --limit 6 --json displayTitle,conclusion,createdAt,url | ConvertFrom-Json) | Select-Object createdAt, conclusion, displayTitle, url | Format-List
```

To make Dependabot look now instead of waiting for Monday, open the
[Dependabot page](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/network/updates), find the row for the `uv`
manifest (`/pyproject.toml`) and click **Check for updates**
([GitHub's steps](https://docs.github.com/en/code-security/how-tos/secure-your-supply-chain/manage-your-dependency-security/re-run-dependabot-jobs);
the page needs a sign-in, so its exact layout was not checked when this was written).
Success: a new `uv in /. - Update` run appears and ends in `success`, and pull requests for the outdated packages open
(at the time of writing: `fastapi`, `certifi`, `coverage` and the `dev` group). If the run is red again and still names
the engine's release address, open its log and look for two things. First, the line `Package manager uv, Info : uv ...`:
the table above says which uv versions were measured. Second, a line such as
`HEAD https://github.com:443/saulpatinojr/HCW-CloudCrawler_App/releases/download/...`: it means uv is still asking the
address, usually because the entry's `version` is not the pinned wheel's version (the test
`test_static_metadata_carries_the_marker_core_update_moves` and `uv lock --check` in `ci.yml` should have said so).

**When another engine is adopted the same way.** The Cloud Assessor and Network Eyes add-ons keep their engines inside the
repository today, so their Dependabot jobs pass. The day one of them pins its engine's release file by address, this same
failure will start there. Copy the entry, the `CORE_METADATA` marker, the `core-update.yml` line and the tests, not a
workaround.

## Releasing a version (the dry run, then the owner's tag)

A release is a tag `vX.Y.Z` on a commit of `main`. The tag starts [`publish-images.yml`](https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/blob/main/.github/workflows/publish-images.yml),
which builds the image, checks the edition boundary inside it, scans it and pushes it to the registry by digest. A tag
cannot be taken back once it is pushed (the ruleset that protects `v*` tags lets nobody move or delete one), so the
version is checked before anything is built, and the same checks run on a dry run first.

**What the guard checks.** `scripts/check_release_version.py` (standard library only; `make lint` and the `lint` job of
`ci.yml` run it on every pull request without a tag) refuses the run when:

| Message | What it means | What to do |
| --- | --- | --- |
| `the version differs between files (...)` | `pyproject.toml`, `__version__` in `src/cloud_crawler_lab/__init__.py` and the `cloud-crawler-lab` entry of `uv.lock` do not say the same version. | Set all three to the same `X.Y.Z` (edit the first two, then `uvx uv@0.13.8 lock` rewrites the third) in a pull request. |
| `tag vA.B.C does not match the package version X.Y.Z` | The tag that was pushed names a version the code does not. | Nothing was published. Raise the version everywhere to a number that was never tagged, in a pull request, and tag that commit; the wrong tag stays as history. |
| `CHANGELOG.md has no '## [X.Y.Z] - YYYY-MM-DD' section`, `has no release date`, `is empty` | The release notes for this version are missing, undated or empty. | Add the dated section with the entries in a pull request, then dry-run again. |
| `CHANGELOG.md still has entries under [Unreleased]` | Something merged after the release pull request and left notes under `[Unreleased]`. | Fold them into the version's section (or raise the version if they change behaviour) in a pull request, then dry-run again. |
| `commit ... is not on origin/main` | The run was started on a branch, or the tag points at a commit `main` does not contain. | Dry-run from `main`; tag only a commit of `main`. |
| `the tag vX.Y.Z already exists` (dry run only) | This version was already released, or its tag was pushed and refused. | Raise the version everywhere; a tag is never reused. |

**The release pull request** (what a session prepares; the owner decides the tag):

1. Move the version in `pyproject.toml` and `src/cloud_crawler_lab/__init__.py`, then run `uvx uv@0.13.8 lock` so
   `uv.lock` follows (that is the uv version `ci.yml` pins; `uv lock --check` in CI fails with another one).
2. In `CHANGELOG.md`, add `## [X.Y.Z] - YYYY-MM-DD` under `## [Unreleased]`, move every entry under it, and leave
   `[Unreleased]` empty. Update the status paragraph of `README.md`, the rows of `VALIDATION.md` and
   `UPSTREAM.md` (until 2026-12-21 `docs/whats-new-upstream.md`) that name the version, and this runbook if the procedure changed.
3. Run `make lint` and `make test` (or the three `uv run` commands in `README.md`). The guard's line
   `release version consistent: X.Y.Z` is part of a green `make lint`. Then
   `uv run python scripts/check_release_version.py --rehearse` runs the tag's checks against the branch: everything but
   the ancestry check (which only `main` can pass) must be green before the pull request is opened.
4. Open the pull request ready for review and merge it as any other (every required check green; every thread answered and resolved).

**The dry run, then the tag** (owner steps, after the merge; PowerShell, in your clone of this repository):

1. Start the dry run on `main` and wait for it to finish (a few minutes). It builds, checks and scans, and never pushes
   (its header comment says so: the Docker connection only trusts tags). This line notes the newest manual run, starts a
   new one, and then checks every 30 seconds until a newer run has finished. At the end it prints that run.

   ```powershell
   $before = (gh run list --repo saulpatinojr/HCW-CloudCrawler_AddOn --workflow publish-images.yml --event workflow_dispatch --branch main --limit 1 --json databaseId | ConvertFrom-Json).databaseId; gh workflow run publish-images.yml --repo saulpatinojr/HCW-CloudCrawler_AddOn --ref main; if ($LASTEXITCODE -ne 0) { Write-Host "STOP: the dry run did not start" } else { do { Start-Sleep -Seconds 30; $r = gh run list --repo saulpatinojr/HCW-CloudCrawler_AddOn --workflow publish-images.yml --event workflow_dispatch --branch main --limit 1 --json databaseId,headSha,status,conclusion,url | ConvertFrom-Json } while (-not $r -or $r.databaseId -eq $before -or $r.status -ne 'completed'); $r }
   ```

   Success looks like `conclusion : success`. In the run, the step "The tag, the versions and the changelog agree"
   prints `release version consistent: X.Y.Z, tag vX.Y.Z`, and the gate step says
   `is not a v* tag: built and scanned, not pushed`. If the run is red, nothing was published and the tag would fail
   the same way. The failing step names what disagrees (see the table above). Fix it in a pull request and dry-run
   again.
2. Tag the commit the dry run passed on. This one line first fetches `main`. It then refuses with `STOP` unless the
   newest manual run of `publish-images.yml` on `main` is green **and** ran on the exact commit `main` points at now (a
   green dry run is evidence only for its own commit). Otherwise it creates the annotated tag for the version on the
   `[project]` line of `pyproject.toml` on `main`. The pattern needs the line to end right after the closing quote,
   which leaves out the `# CORE_METADATA` line further down. The line pushes the tag only if creating it worked; a tag
   of that name left over in your clone makes `git tag` fail, and then nothing is pushed. **A pushed tag cannot be
   undone, and it publishes the image.**

   ```powershell
   git fetch origin main --tags; $run = gh run list --repo saulpatinojr/HCW-CloudCrawler_AddOn --workflow publish-images.yml --event workflow_dispatch --branch main --limit 1 --json headSha,conclusion | ConvertFrom-Json; $main = git rev-parse origin/main; $v = ((git show origin/main:pyproject.toml) | Select-String '^version = "([^"]+)"\s*$' | Select-Object -First 1).Matches[0].Groups[1].Value; if ($run.conclusion -ne 'success' -or $run.headSha -ne $main) { Write-Host "STOP: the newest dry run ($($run.headSha), $($run.conclusion)) is not a green run on origin/main ($main)" } else { git -c user.email=34853639+saulpatinojr@users.noreply.github.com -c user.name="saulpatinojr" tag -a "v$v" $main -m "v$v"; if ($LASTEXITCODE -eq 0) { git push origin "refs/tags/v$v" } else { Write-Host "STOP: git tag failed, nothing was pushed" } }
   ```

   Success: `git push` prints `* [new tag] vX.Y.Z -> vX.Y.Z`, and within a minute a `publish-images` run for the tag
   appears at <https://github.com/saulpatinojr/HCW-CloudCrawler_AddOn/actions/workflows/publish-images.yml>. The tag run repeats every check of the dry
   run, then pushes. Its summary ends with the image's digest (`## Published`), which the website's
   `lab-host/ansible/group_vars/all.yml` pins next. Record the digest and the run in `VALIDATION.md` and on the
   release's tracking issue.
   - If you see `STOP`, nothing was pushed. Dry-run again on `main` (step 1), then repeat this step.
   - If the `STOP` says `git tag failed`, a tag of that name already exists in your clone (`git tag -l "v*"` lists
     them). Ask before deleting it, because the same name may already be on GitHub.
