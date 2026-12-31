# Enable and operate Second Brain

Second Brain is private and disabled by default. Its design and data boundaries
are in [the architecture record](../architecture/second-brain.md).

## Prepare the release

1. Run Functions and frontend lint/tests, frontend build and the
   `second-brain.spec.js` browser journey. Build/test `obsidian-plugin`.
2. Review the Terraform plan: it adds `brain_records` and `brain_search` with
   `/ownerId` partitioning, app settings, and the reconciliation timer's alert
   schedule. Existing content is not migrated or rewritten.
3. Deploy infrastructure and application through the usual delivery process
   with both `brain_enabled` and `brain_ai_enabled` false.

## Owner and desktop registration

Obtain the owner's existing Entra tenant and object ID through the signed-in
identity/admin registry. Do not use email as the access key or paste IDs into
this public repository. The owner must already be an active editor or higher
with the API's Admin role.

Set these Terraform inputs through the existing environment configuration:

| Input | Initial value |
| --- | --- |
| `brain_owner_oid` | The owner's Entra object ID |
| `brain_owner_tenant_id` | The existing API tenant |
| `brain_sync_client_id` | Dedicated desktop registration created below |
| `brain_enabled` | false until the first enrolled notes sync |
| `brain_ai_enabled` | false until Foundry readiness is checked |

Run `scripts/brain/configure-entra-sync.ps1` with `-ApiAppId`, `-TenantId`, and
`-OwnerOid`. Its default invocation is read-only and prints the intended
desktop manifest. After reviewing it, use `-Apply` through the normal approved
identity-change process. It preserves existing API scopes/roles/clients,
exposes only the new `brain_sync` delegated permission to this desktop client,
and refuses to repurpose a broader or credentialed registration. Record the
returned client ID as `brain_sync_client_id`.

Verify that the desktop client's required resource permissions contain only
the API's `brain_sync`, that it has no secrets, and that `access_as_admin` is
still required by existing admin routes. Record owner identity and the native
client registration in the environment's identity inventory.

## Pilot in your own vault, after a backup

1. Enable `brain_enabled` for the configured owner. Confirm the owner sees the
   Second Brain menu, then verify a different admin and an unauthenticated
   request cannot read notes, search, graph, sync, or exports.
2. Capture synthetic sample notes and a topic/project. Save an explicit link,
   inspect backlinks and the graph, archive/restore, and save concurrently in
   two browser tabs. Confirm the second save preserves local text and returns
   a conflict instead of overwriting.
3. Press **Index creator content**. Watch its checkpoint/status on Home until
   complete. Check each source format, rename/update an article, and remove a
   sample source; search must never return removed text even before indexing
   catches up. The timer resumes an interrupted queued/running checkpoint
   every 15 minutes, and starts a new full rebuild once a day (see
   *Operations and rollback* below).
4. Use Node.js 26.13 or newer (the plugin's `package.json` `engines` line) to
   build and test. In `obsidian-plugin`, run `npm ci --ignore-scripts`,
   `npm test` and `npm run build`. Then back up your vault and install the
   plugin in it. A separate test vault is not needed (owner decision
   2026-12-15). The plugin writes only to the notes you enroll (it adds its
   own `hcw_` properties to the top of each one), to the folders it owns
   (`Reference/`, `HCW/`), to its own folder under `.obsidian/plugins`, and to
   Obsidian's `.trash` folder, where it moves a note that was archived on the
   site. Its folder under `.obsidian/plugins` keeps a copy of the enrolled
   notes' text for syncing, and travels wherever the vault is synced (such as
   OneDrive). The backup is the way back for the files on this computer.

   The lines below are PowerShell. They use the vault's path from `HCW_VAULT`
   (step 5 of the [idea notes runbook](obsidian-idea-notes.md); open a new
   PowerShell window after setting it). Each one refuses to run, and says why,
   when `HCW_VAULT` does not point at a vault.

   **Back up.** Close Obsidian first, so no file is being written while it is
   copied. This zips the whole vault, hidden folders included (PowerShell's
   `Compress-Archive` would skip any folder marked hidden,
   [Microsoft Learn](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.archive/compress-archive?view=powershell-5.1)),
   into your Documents folder. The name is the vault's folder, a short code
   made from the vault's full path (so two vaults with the same folder name
   get different backups), and the time:

   ```powershell
   if (-not $env:HCW_VAULT -or -not (Test-Path -LiteralPath "$env:HCW_VAULT\.obsidian")) { 'HCW_VAULT does not point at your vault. Do step 5 of the idea notes runbook, open a new PowerShell window, and try again.' } else { $p = (Resolve-Path -LiteralPath $env:HCW_VAULT).Path.TrimEnd('\'); $id = (Split-Path $p -Leaf) + '-' + ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($p.ToLowerInvariant()))) -replace '-','').Substring(0,8); $zip = Join-Path ([Environment]::GetFolderPath('MyDocuments')) ('vault-backup-' + $id + '-' + (Get-Date -Format yyyy-MM-dd-HHmm) + '.zip'); Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:HCW_VAULT, $zip); Get-Item $zip | Select-Object FullName, Length }
   ```

   You should see the zip's full path and its size in bytes.

   **Install.** Run this in the `obsidian-plugin` folder, after
   `npm run build`:

   ```powershell
   if (-not $env:HCW_VAULT -or -not (Test-Path -LiteralPath "$env:HCW_VAULT\.obsidian")) { 'HCW_VAULT does not point at your vault.' } elseif (-not (Test-Path dist\manifest.json)) { 'Run this in the obsidian-plugin folder after npm run build.' } else { $dest = "$env:HCW_VAULT\.obsidian\plugins\hcw-second-brain"; New-Item -ItemType Directory -Force $dest | Out-Null; Copy-Item dist\* $dest -Recurse -Force; (Get-Content "$dest\manifest.json" -Raw | ConvertFrom-Json).version }
   ```

   It prints the installed version. Copying over an earlier install keeps the
   plugin's settings and sync state. Then open Obsidian and turn the plugin on
   under **Settings → Community plugins**. The packaged plugin uses
   Obsidian's desktop runtime and needs no separate Node installation.

   **Restore, if you need to.** Close Obsidian, then put this vault's newest
   backup back over it (only zips carrying this vault's name and code are used). This overwrites the vault's files with the backup's copies;
   a file made since the backup stays, so delete it by hand if it should go.
   Notes already sent to HCW stay there until you archive them on Second Brain
   Home (see *Operations and rollback* below).

   ```powershell
   if (-not $env:HCW_VAULT -or -not (Test-Path -LiteralPath "$env:HCW_VAULT\.obsidian")) { 'HCW_VAULT does not point at your vault.' } else { $p = (Resolve-Path -LiteralPath $env:HCW_VAULT).Path.TrimEnd('\'); $id = (Split-Path $p -Leaf) + '-' + ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($p.ToLowerInvariant()))) -replace '-','').Substring(0,8); $zip = Get-ChildItem ([Environment]::GetFolderPath('MyDocuments')) -Filter ('vault-backup-' + $id + '-*.zip') | Sort-Object Name | Select-Object -Last 1; if (-not $zip) { 'No backup of this vault found in Documents.' } else { Expand-Archive -LiteralPath $zip.FullName -DestinationPath $env:HCW_VAULT -Force; ('Restored from ' + $zip.Name) } }
   ```

   Sign-in goes through Obsidian's own web requests, because the
   browser-style requests inside Obsidian are blocked from talking to
   Microsoft's sign-in service.
5. Copy the connection values from Second Brain Home (its "Connect the
   Obsidian plugin" section, one Copy button per value), sign in, and enroll
   two or three notes first. Make one new note for the tests that follow, not
   one you need: an offline edit, a rename, edits in two places at once, and
   deleting and restoring it. Also make a local edit of a site reference (new
   ones are under `Reference/<Source>/<month>`, older ones stay in
   `HCW/Site`). Confirm
   recovery notes under `HCW/Conflicts` and that published content is unchanged.
6. Verify the plugin state and Markdown files contain no access/refresh token.
   The encrypted cache is under
   `%LOCALAPPDATA%/HybridCloudWorks/Obsidian/<client-id>/tokens.cache`.
   If Windows refuses the helper, keep sync disabled and investigate the
   signed-in user's policy; do not weaken policy or enable plaintext storage.
7. Check the `brainAssistant` task in AI Engine, its enabled Foundry model,
   and usage reporting. Set `brain_ai_enabled=true`. Ask a source-backed
   question and one absent from your corpus. Verify citations, the missing
   evidence state, and that answering alone creates no note/draft/publication.
8. Review an outline and create a draft twice with the same request. Verify
   one draft exists, starts in Drafts, and links back to its private provenance.
9. Restore a sample authored note and its revisions/relationships into an
   isolated environment using the existing Cosmos backup process. Rebuild the
   index there. Do not replay restored production notes into the live workspace.

## What the browser journeys prove, and what still needs the owner

The Playwright journeys in
[`frontend/e2e/second-brain.spec.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/e2e/second-brain.spec.js)
run on every pull request that touches `frontend/`, in the two `e2e (playwright, shard N/2)` jobs under the `gate` check, on a desktop and a
phone profile, against the real frontend bundle with the identity host and the
brain API answered by fixtures (made-up notes, no model). They prove the
plumbing; they cannot judge an answer's quality. Against the acceptance lines
of [#1408](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1408):

| Line | Covered by the journeys | Still the owner's, in production |
| --- | --- | --- |
| 1. Outline stays on the selected idea | The request carries the selected idea's id and the `outline` mode; the panel names the idea it starts from. | Whether the model's outline is about that idea and not an unrelated recording. |
| 2. Citations resolve; missing evidence is honest | Both citations link to their own source, and following one opens that source in the editor (defect found and fixed here); a missing-evidence item is shown as a suggestion, not a sourced claim. | Whether the citations the model chose are the right ones, and whether its gaps are real gaps. |
| 3. **Review as a new note** fills the editor and saves | The editor holds the outline with its citation links; the save sends that text with the sources as the note's links and the note shows as saved. | Nothing. |
| 4. **Create draft** with provenance; a retry makes no duplicate | The draft route of the saved note receives the reviewed title and text; a failed attempt and its retry carry the same request id, and the button is disabled once a draft exists. That request id lives in the open editor: after a reload, a reopen of the note or **Start another draft**, a new id is minted and the API will make a second draft. The API side (the same request id returns the same draft id) is unit-tested in [`functions/src/lib/brain/brain.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/brain/brain.test.js). | Open **Drafts** once in production and confirm the draft is there with its provenance. |
| 5. Appearance controls, two-line headings, doubled canvas, full-screen X and Escape | All of it, in the `map appearance` journey. | A look in the owner's own browser, if wanted; nothing here depends on the model. |

## If sign-in fails

From plugin 1.0.4 the **Sign in** button says which step failed and why, for
example `Sign-in failed. Step: device code request. ... (Microsoft devicecode:
HTTP 400 invalid_scope AADSTS70011 ...)`, and writes the same line to the
Obsidian developer console (**Ctrl+Shift+I**, then the **Console** tab) as
`HCW Second Brain: sign-in failed.` Tokens and device codes are never shown.
Version 1.0.3 and earlier showed one fixed sentence and logged nothing
([#1812](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1812)).
The DevTools **Network** tab is not a reliable place to look: the plugin
talks to Microsoft through Obsidian's own HTTPS request function
(`requestUrl`), not the page's `fetch`.

What each step means and what to check:

| Step in the message | What it means | Check |
| --- | --- | --- |
| `settings` | A connection value is missing or not a GUID. | Copy the four values again from Second Brain Home. |
| `token cache (read)` or `token cache folder` | The plugin could not open its cache folder or lock file. | Check 1 below. |
| `token cache (Windows encryption)` | The encryption helper `dpapi.ps1` did not run, or Windows refused to encrypt. | Checks 1 to 3 below. |
| `device code request` | Microsoft refused to issue a sign-in code; the reason is the `AADSTS` code in brackets. | Look the code up in Microsoft's [error code list](https://learn.microsoft.com/en-us/entra/identity-platform/reference-error-codes). This is an Entra registration matter, not a plugin one. |
| `waiting for browser sign-in` | A code was shown and the browser sign-in was refused or ran out of time. | The `AADSTS` code, as above. |

The helper is only used once a token cache file exists (to read it) or when
a token arrives (to save it), so on a first sign-in a helper problem appears
after the code dialog, not before. All lines below are PowerShell; run them
in one window, in order.

1. See whether a cache or a leftover lock file exists. A `tokens.cache.lock`
   older than a minute is removed by the plugin itself.

   ```powershell
   Get-ChildItem "$env:LOCALAPPDATA\HybridCloudWorks\Obsidian" -Recurse -Force -ErrorAction SilentlyContinue | Select-Object FullName, Length, LastWriteTime
   ```

   Nothing listed, or one folder named after the desktop client id with
   `tokens.cache` in it, is normal.

2. Find the vault's copy of the helper and see whether Windows marked it as
   downloaded. This reads Obsidian's own list of vaults and picks the one
   whose path contains `HCW`.

   ```powershell
   $v = (Get-Content "$env:APPDATA\obsidian\obsidian.json" -Raw | ConvertFrom-Json).vaults.PSObject.Properties.Value | Where-Object { $_.path -like '*HCW*' } | Select-Object -First 1 -ExpandProperty path; $h = Join-Path $v '.obsidian\plugins\hcw-second-brain\dpapi.ps1'; Get-Item $h -Stream * | Select-Object Stream; Get-ExecutionPolicy -List
   ```

   Good: only `:$DATA` is listed, and the effective policy (the first scope
   that is not `Undefined`, from the top) is `RemoteSigned`, `AllSigned` with
   a signed helper, or `Bypass`. A `Zone.Identifier` line means the file is
   marked as downloaded; `Unblock-File $h` removes the mark. A policy of
   `Restricted` (the Windows default for desktops) stops every script,
   including this one. The plugin does not override the policy on purpose;
   changing it is the owner's decision.

3. Run the helper the way the plugin does: encrypt a made-up value and
   decrypt it again.

   ```powershell
   $ps = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"; $c = 'synthetic-test' | & $ps -NoProfile -NonInteractive -File $h -Mode Protect; "protect exit $LASTEXITCODE"; $c | & $ps -NoProfile -NonInteractive -File $h -Mode Unprotect; ""; "unprotect exit $LASTEXITCODE"
   ```

   Good: `protect exit 0`, then `synthetic-test`, then `unprotect exit 0`.
   Exit `3` means Windows' encryption (DPAPI) refused for this user; any
   other non-zero code means PowerShell did not run the script, and the text
   it printed says why.

## Enroll the real notes and retire private Publish

Once the first few notes sync cleanly (steps 5 and 6 above), preview and
select the rest of the notes to enroll. Never select the whole
vault implicitly. Existing personal notes stay in their chosen paths; notes
created in HCW download under `HCW/Notes`.

### Enrolling a whole folder (plugin 1.2.0)

**Choose existing notes** (in the plugin's settings, or the **Choose notes
to connect** command) lists folders above the notes. A folder's toggle
selects every note in it, and in its subfolders, that is not enrolled yet.
Notes under `HCW/` and the site references the plugin downloaded into
`Reference/` are never offered, so no folder toggle can pick them. The top
row, **All notes not yet enrolled**, selects the whole remaining
list. The note toggles still work one by one and stay in step with the
folder rows: a folder with only some notes picked says "Partly selected: 3
of 7 notes". The line above the lists shows the exact count.

1. Pick folders or notes, then press **Review selection**. You should see
   each folder that holds a picked note, how many of its notes are picked,
   and the total. If the total is not what you meant, press **Back**.
2. Press **Enroll N note(s)**. Nothing is enrolled before this press. You
   should see a result screen: how many were enrolled (on the site now, or
   waiting for the next sync), skipped (already enrolled) and failed, with
   each failed note's path and reason.
3. A failed note is not enrolled, and its file is unchanged. The reason is
   either "could not be read" or the site's own sentence for refusing it
   (for example the size limit). Fix it, then pick it again. "Waiting for
   the next sync" means sign-in, the network or the site's availability
   stopped the sending part way; those notes are enrolled and go with the
   next **Sync now**.

How it works: a folder toggle only ticks note toggles, and the picked notes
go through the same enroll and the same `cms/brain/sync` call as a single
note, one note at a time, so each gets its own answer. Notes already
enrolled are never offered, never re-enrolled and never sent again by this
step, so their versions do not change. Nothing enrolls on its own: not on
install, on a sync or from the site.

Confirm the hosted HCW workspace contains the intended notes and that only
the owner can read them. Then unpublish the private notes through Obsidian's
Publish interface, including checking the original Publish URL. A DNS change
alone does not unpublish upstream copies. Verify both the custom hostname and
original Publish address no longer serve those notes. Keep the local vault.
Subscription cancellation is a separate account action.

### Pausing site references (plugin 1.3.0)

Besides your own notes, the plugin downloads the site's own content as
reference notes (under `Reference/<Source>/<month>`, older ones in
`HCW/Site`). **Sync now** always includes them, and the automatic sync,
which runs every 30 seconds while Obsidian is open, includes them once five
minutes have passed since the last time.

The **Download site references** switch in the plugin's settings turns
that off. It is on by default, and an install from before plugin 1.3.0
counts as on, so nothing changes until you switch it off.

- **Off:** no sync, the automatic one or **Sync now**, asks the site for
  references, and no reference note is created, updated or removed. The
  reference notes already in the vault stay exactly as they are. Your
  enrolled notes keep syncing both ways as before.
- **On again:** **Sync now** downloads references straight away; otherwise
  the next automatic sync does, if five minutes have passed since the last
  reference download.

To check it worked, switch it off, press **Sync now**, then run this
PowerShell line. It prints how many site reference notes the vault holds
(files whose `hcw_id` starts with `ref_`) and when the newest of them last
changed, and changes nothing. Run it again after the next few syncs: neither
value should move unless you edit a reference yourself. The plugin's status
line still says "Synced" with the time.

```powershell
if (-not $env:HCW_VAULT -or -not (Test-Path -LiteralPath "$env:HCW_VAULT\.obsidian")) { 'HCW_VAULT does not point at your vault.' } else { $refs = foreach ($dir in 'Reference', 'HCW\Site') { Get-ChildItem -LiteralPath (Join-Path $env:HCW_VAULT $dir) -Recurse -File -Filter *.md -ErrorAction SilentlyContinue | Where-Object { Select-String -LiteralPath $_.FullName -Pattern '^hcw_id: "?ref_' -List -Quiet } }; $newest = $refs | Sort-Object LastWriteTime | Select-Object -Last 1; ('{0} reference notes; newest change {1}' -f @($refs).Count, $newest.LastWriteTime) }
```

The switch only changes what this plugin downloads. The site keeps its
list of references as it was. It is a setting in the plugin, not on the
site, on purpose: when the site's list comes back complete, the plugin
removes any downloaded reference that is not on it, so an empty list sent
from the site would delete your reference notes.

### A site reference that appears twice

Before plugin 1.1.2, a plugin that had lost its sync record (a reinstall, or
a vault copied from another computer) could write a second copy of a site
reference beside the one already in the vault. Both carry the same `hcw_id`,
and the plugin looks after only one of them: the one named in its record,
`data.json` in its folder under `.obsidian/plugins`. If you delete the one it
looks after, the next sync writes it again.

This PowerShell line lists, for each reference that has more than one copy,
every copy the plugin does **not** look after. It reads the record and each
copy's `hcw_id`, prints paths only, and changes nothing:

```powershell
if (-not $env:HCW_VAULT -or -not (Test-Path -LiteralPath "$env:HCW_VAULT\.obsidian\plugins\hcw-second-brain\data.json")) { 'HCW_VAULT does not point at a vault with the plugin.' } else { $pins = (Get-Content -LiteralPath "$env:HCW_VAULT\.obsidian\plugins\hcw-second-brain\data.json" -Raw | ConvertFrom-Json).state.references; $copies = foreach ($dir in 'Reference', 'HCW\Site') { Get-ChildItem -LiteralPath (Join-Path $env:HCW_VAULT $dir) -Recurse -File -Filter *.md -ErrorAction SilentlyContinue | ForEach-Object { $m = Select-String -LiteralPath $_.FullName -Pattern '^hcw_id: "?(ref_[0-9a-f]+)' -List; if ($m) { [pscustomobject]@{ Id = $m.Matches[0].Groups[1].Value; Rel = $_.FullName.Substring($env:HCW_VAULT.TrimEnd('\').Length + 1).Replace('\', '/') } } } }; $copies | Group-Object Id | Where-Object Count -gt 1 | ForEach-Object { $pin = $pins.($_.Name).path; $_.Group | Where-Object { $pin -and $_.Rel -ne $pin } | ForEach-Object { Join-Path $env:HCW_VAULT $_.Rel } } }
```

No output means there are none. Delete the listed files from inside
Obsidian. A reference with several copies and no record at all is not
listed, because there is no way to tell which one to keep; it is settled at
the next sync with plugin 1.1.2. Where a deleted file goes depends on
**Settings → Files and links → Deleted files** (Obsidian's own `.trash` folder
or the system's recycle bin).

## List the generated notes

This is the first step of rewriting the generated notes in your own voice
([#2476](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2476),
Part B). A script reads the notes that programs made and suggests what each one
is for. **It changes nothing in the vault**, and nothing is rewritten until you
approve the list.

1. Open PowerShell in this repository's folder, on `main`.
2. Run this line. It uses the vault named in the `HCW_VAULT` setting, the same
   one the [idea scripts](obsidian-idea-notes.md) use:

   ```powershell
   node scripts/brain/inventory-vault.mjs
   ```

   You should see how many notes fall in each category, and the paths of two
   new files in the `HCW-vault-inventory` folder of your own user folder. If it
   says no vault was given, set `HCW_VAULT` first (the idea notes page shows
   how).
3. Open the `categories` file and read the **Rewrite** list first. It is the
   list of candidates.

| Suggested category | What puts a note there |
|---|---|
| Rewrite | A full note that none of the rows below fits |
| Merge | A copy: the same item on the site, or the same title as another note or a draft. The other note is named |
| Reference only | Stored data, a recording, already published, brought in from a news feed and not worked on, or a title that reads like dated news |
| Retire | 60 words or fewer of its own. The file stays where it is |
| Voice sample | Your own social posts |

They are suggestions from simple rules, so expect some to be wrong. A short
news piece you drafted yourself, for example, is listed under Rewrite.

**What stays private.** The script opens `HCW/Site`, `HCW/Notes`, `Reference`
and `Drafts` (only to find copies of a draft) and no other folder. A note marked
as outreach or private is counted and never named. The mark can be a folder with
that word in its name, a property (a tag, a type, a category or `private: true`)
or a tag in the text, such as `#private`. When it is not clear, the note is left
out: one whose properties block is never closed, for example. A file that cannot
be opened, or is over 1 MB, cannot be checked, so it is counted and not named
either. The terminal shows counts only. The two files hold your notes' titles, so
the script refuses to write them inside any git repository, which can be public,
or inside the vault.

**The manifest.** The second file, `manifest-<day>.json`, has one entry for each
note. The later steps record there what became of it: approved, rewritten and
where, merged, or retired. So the script never writes over one that is there.
The rules are in `scripts/brain/vault-inventory.mjs`.

## Operations and rollback

- Home reports indexing status and the last reported completed plugin cycle, pending changes, and conflicts. The plugin
  reports local pending operations, the last completed cycle, and local errors.
  A failed/offline plugin cannot report fresh status to the server, so the
  hosted timestamp is not a proof that every local change has uploaded.
- Reindexing resumes a checkpoint; a completed run can be started again at
  any time with **Index creator content**. The timer makes no AI call. It
  fires every 15 minutes and does one of three things
  ([#1772](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1772)):
  it resumes an unfinished rebuild; it starts a new full rebuild when the last
  one finished 24 hours ago or more (`REBUILD_INTERVAL_MS` in
  `functions/src/lib/brain/indexing.js`); or it does nothing. So a new or
  changed site article, social post or recording can take up to a day to
  reach Second Brain search, unless the button is pressed. Notes are indexed
  when saved and are not affected. Removed text still never shows, because
  search re-reads the source.
- A rebuild that fails part-way is tried again from its saved place at the
  next firing, 15 minutes later. A rebuild still unfinished 24 hours after
  it started (`REBUILD_STALLED_MS`) is treated as stuck and started again
  from the beginning.
- **The timer has its own switch**
  ([#1822](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1822)).
  It runs only while three things hold: `brain_enabled` is `true`,
  `schedulers_master_enabled` is `true`, and `"BRAIN_INDEX_RECONCILE"` is in
  the `enabled_timers` list. All three are Terraform variables in the
  [`hcw-azure` workspace](https://app.terraform.io/app/hcw/workspaces/hcw-azure/variables).
  Terraform turns the list into the app setting
  `FEATURE_FLAG_BRAIN_INDEX_RECONCILE` (`"true"` when the name is listed,
  `"false"` when it is not).
  - *To pause the daily rebuild without switching Second Brain off:* remove
    `"BRAIN_INDEX_RECONCILE"` from `enabled_timers`, start a run from the
    [runs page](https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs)
    and confirm it. The plan changes one line, the flag from `"true"` to
    `"false"`; the plan check lists it as UNEXPECTED on purpose, as it does
    for every timer being switched off. Notes, search and the **Index creator
    content** button keep working; site articles, social posts and recordings
    stop reaching the index by themselves. Put the name back the same way to
    resume.
  - *How to tell it is off:* the timer still fires every 15 minutes and
    returns at once, so the overdue-timer alert stays quiet. The first firing
    after each restart writes one Warning line,
    `[brainIndexReconcile] disabled — skipping`, and every run of
    `deploy-functions.yml` shows a warning that names the flag.
  - *On a rebuilt estate:* put `"BRAIN_INDEX_RECONCILE"` in `enabled_timers`
    before the first deploy of the functions. `deploy-functions.yml` refuses
    to deploy while the app has no `FEATURE_FLAG_BRAIN_INDEX_RECONCILE`
    setting at all, which means Terraform has not applied yet.
- On an AI failure, use notes/search normally. Answers send bounded excerpts
  to Foundry only and retain no automatic conversation history.
- Set `brain_ai_enabled=false` to stop AI alone. Set `brain_enabled=false` to
  deny the brain APIs and stop index/sync processing. Disabling the feature
  does not delete Cosmos data or local notes and does not alter site articles.
- To revoke one desktop client, clear/change `brain_sync_client_id`. Revoke the
  Entra registration/permission through the identity process when retiring it.
- Sign out in the plugin to clear its cached account tokens. Uninstalling the
  plugin leaves enrolled notes intact. Keep authored backups; the search index
  is disposable and safe to rebuild.
