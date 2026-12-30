# Session Profiles: design note

**Status:** Approved by the owner and merged on 2026-12-29 (task T1 of
[#2451](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2451)),
with the recommendation of each decision at the end taken as the answer.
Every step is built. T2, the server half (merged and deployed), is
`profile.js` (with its parts `profile-checks.js`, `based-on.js` and
`profile-view.js`), `sheet.js`, and the routes in `handlers.js` and
`sheet-routes.js`, all under `functions/src/lib/session-catalog/`. T3, the
admin screens, is in `frontend/src/pages/admin/sessionCatalog/`. T4's
guardrail tests were built together with T2, and its runbook is
[Session profiles](../runbooks/session-profiles.md). One thing is open: the
checklist's default items are placeholders until the owner gives the real
list (D4).

**Small choices made while building T3:** "about" 100 and 300 words is a
fifth more or less. The count above the tracker reads "3 places: 1 approved,
1 waiting, 1 planned", because a planned talk has not been submitted. An
entry with no profile shows one **Add a profile** button; a server without
the profile routes is noticed when that is saved, and the page then says so.
The delete warning opens each entry that has a profile to see what it is
based on, because the list does not carry that link.

**Server deploys are manual.** The server code (the Azure Functions app) goes
live only when the owner runs
[`deploy-functions.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml)
and approves it. So "merged" is not "live" for T2, and the build plan below
is ordered so the website never asks the live server for something it does
not have yet.

## What this is, in two paragraphs

The owner has settled on one standard document per talk, the **session
profile sheet**. It is the talk's official record: the text a conference's
call for papers asks for, a coloured box for the year the talk was created,
a version number, the earlier talk it was based on, a pre-submission
checklist, and an appendix that lists where the talk was submitted and what
came back. The sheets are written outside the site and saved as PDFs. Each
one is meant to outlive the conference tools (Sessionize and the like) that
archive a talk after its event.

The admin portal already has a **Session Catalog** (Spotlight → Session
Catalog, `/admin/session-catalog`, built in
[#2161](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2161)): a
private list of the owner's talks, one entry per talk, with a Copy button
beside each field. This design adds the profile sheet to that entry. Version
1 **stores** the PDF and a few structured fields; it does **not** make the
PDF from the fields. Making the PDF is a possible later phase.

## What already exists, and what it changes

Reading the catalog's code before designing changed the picture the issue
starts from. Most of the sheet is already in the catalog.

| Thing the issue assumes | What the code says | Effect on the design |
| --- | --- | --- |
| The catalog holds title, abstract, learning points and a speaker snapshot; format, level, track, audience, prerequisites, demo, takeaway and committee note would be profile-only | The entry's field list (`FIELD_CHECKS` in [`functions/src/lib/session-catalog/model.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/session-catalog/model.js)) already has `sessionFormat`, `level`, `tracks` and `suggestedTrack`, `audienceRoles` and `audienceCompanyTypes`, `prerequisites`, `demoDescription`, `attendeeTakeaway` and `committeeNote` | Those fields stay on the catalog entry. Storing them again on a profile would make two copies that drift apart. The profile keeps only what the catalog has no field for (table in section 1). |
| Owner and editor roles may use the profile | Every catalog route, reads included, asks for `super_admin`, the owner's own role (`CATALOG_ROLE`, chosen in the review of
[PR #2164](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/2164) because the entry holds private reviewer notes and scores) | The profile and its PDF use the same `super_admin` role. An editor cannot open the catalog today, so an editor route for the profile would be a new way in. Listed as owner decision D1. |
| A "Version" field (for example 2.0) | The entry already has a field called `version`: a number the server adds one to on every save, with a change log | The sheet's version is a different thing (an edition the owner names). It gets its own field, `sheetVersion`, so the two are never confused. |
| A predecessor can be "archived" | The catalog has no archive. An entry's `status` can be `retired`, and `DELETE` removes an entry for good | Section 4 says what the link does in both cases. |
| The agent key cannot write profiles | No catalog route is in the agent key's allow-list (`POLICY` in [`functions/src/lib/agent-content/admin-access.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/agent-content/admin-access.js)), so a key is refused with `route-not-allowed` | The new routes are simply not added to that list, and a test holds that (T4). |

## 1. Where the profile is stored

### The two options

- **A. A `profile` block inside the catalog entry.** The entry document in
  the `session_catalog` Cosmos container (the site's database) gains one
  optional field, `profile`, an object holding the profile-only fields.
- **B. A profile record of its own,** in a new `session_profiles` container,
  with the catalog id as its id, linked to the entry.

### Recommendation: A, a `profile` block inside the entry

Reasons:

1. **One talk, one profile.** The link is always one to one, so a second
   record adds a join and nothing else.
2. **Most of the sheet is already in the entry.** A separate record would
   mostly hold pointers back to the entry. What is left (about six fields)
   is small.
3. **The privacy locks already exist.** The catalog's
   [`no-leak.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/session-catalog/no-leak.test.js)
   already proves no public route, snapshot or build step reads the
   container. A profile inside the entry is covered by it the moment it is
   stored. A new container would need its own copy of those locks.
4. **No infrastructure change.** A new container is a Terraform change
   (`infra/cosmos-containers.json`), a backup classification change and a run
   the owner has to approve. Option A needs none of that; the existing
   container is already backed up.
5. **Two tabs cannot overwrite each other** for free: the entry's etag (the
   version stamp Cosmos gives a stored document) already guards every write.

What A costs, and how the design deals with it:

- **The existing save must never wipe a profile.** Today's `PUT
  cms/session-catalog/{id}` checks every field in `FIELDS` and writes the
  whole set, filling a missing field with its empty value. If `profile` were
  added to `FIELDS`, the website that is live today (which knows nothing of
  profiles) would erase every profile on its next save. So **`profile` is
  not added to `FIELDS`.** It is written only by its own routes (section 2
  and T2). The existing save already writes `{ ...current, ...fields }`, so
  it carries a stored `profile` through untouched. A test holds this (T4).
- **A profile change bumps the entry's `version`** and adds a change-log line
  naming `profile` (the field name only, never its value), like any other
  change. Today's helper that finds changed fields (`changedFields`) only
  compares `FIELDS`, so the profile route gets its own small helper that
  compares the `profile` block and writes the same kind of change-log line. That is the record the owner wants of when a sheet changed.
- **The list query names its columns.** `LIST_QUERY` lists each column it
  reads, so the long profile text never reaches the list. T2 adds two short
  columns only, `profile.yearCreated` and the tracker rows' statuses (a
  Cosmos subquery, `ARRAY(SELECT VALUE r.status FROM r IN c.profile.tracker)`),
  and the server counts them, so the list can show the year box and
  "2 approved, 1 pending".

### Entries without a profile behave exactly as today

- A stored entry with no `profile` field is answered exactly as today: the
  entry view (`toView`) leaves `profile` out of the answer when it is not
  stored, rather than adding `profile: null`.
- Nothing is back-filled. No existing document is rewritten.
- The existing routes keep their paths, bodies and answers.

### Field mapping: sheet to catalog

"Catalog" means the field already exists on the entry and the profile reads
it from there. "Profile" means a new field inside the `profile` block. No
field is in both columns.

| On the sheet | Stored in | Field |
| --- | --- | --- |
| Title | Catalog | `title` |
| Format | Catalog | `sessionFormat` |
| Level | Catalog | `level` (100 to 400) |
| Track | Catalog | `suggestedTrack`, with `tracks` as the full list |
| Audience | Catalog | `audienceRoles` and `audienceCompanyTypes` |
| Prerequisites | Catalog | `prerequisites` |
| Short abstract (about 100 words) | Catalog | `shortDescription` |
| Full description (about 300 words) | Catalog | `abstract` |
| Exactly 3 learning objectives | Catalog | `learningObjectives` (a list) |
| Demo | Catalog | `demoDescription` |
| Attendee takeaway | Catalog | `attendeeTakeaway` |
| Program-committee note | Catalog | `committeeNote` |
| Speaker profile block | Catalog | `speaker` (name, title and company, bio, headshot) |
| Year-created box | Profile | `yearCreated` |
| Version | Profile | `sheetVersion` |
| Based on | Profile | `basedOn` |
| Pre-submission checklist | Profile | `checklist` |
| Appendix A, Submission Tracker | Profile | `tracker` |
| The sheet PDF | Profile | `sheetFile` (the file's details; the bytes are in Blob Storage) |

**Word counts and "exactly 3" are shown, not enforced.** The catalog already
allows up to 50 learning objectives, and changing that would change existing
entries. The profile view instead shows a plain warning beside the field,
such as "The sheet expects exactly 3 learning objectives; this entry has 4",
and the same for the word counts of the two descriptions (counted in the
browser). Nothing is refused.

### The `profile` block

Every field is optional, so a profile can be filled in over time. Shapes, in
the order a save checks them:

| Field | Shape | Rule |
| --- | --- | --- |
| `yearCreated` | Whole number | From 2000 to the current year plus one |
| `sheetVersion` | Text | One or two digits, a dot, one or two digits (`1.0`, `2.0`, `2.1`) |
| `basedOn` | `{ catalogId, titleWhenLinked, linkedAt }` or nothing | Section 4 |
| `checklist` | List of `{ key, label, done }`, at most 30 | Below |
| `tracker` | List of `{ venue, submittedOn, status }`, at most 50 | Section 3 |
| `sheetFile` | `{ name, bytes, sha256, blobPath, addedAt }` or nothing | Section 2; written only by the upload route. `blobPath` (where the bytes are) is never sent to the browser: the answer carries the name, size and date only, as the vault's file view does |

**The checklist.** A new profile starts with a default list of items kept in
code (`PROFILE_CHECKLIST` in `functions/src/lib/session-catalog/lists.js`,
mirrored in the browser and held by the existing `lists-mirror.test.js`).
Each item is `{ key, label }`; the profile stores `done` per item. The owner
may add an item of their own (a `key` starting `own-`) or remove one. The
default items are an owner decision (D4), because the real sheet's checklist
is the owner's format. A placeholder list for the design:

- Short abstract within its word count
- Full description within its word count
- Exactly three learning objectives
- Speaker bio and headshot current
- Demo tested end to end
- Program-committee note reviewed

Three of those (the two word counts and the three objectives) can be worked
out from the entry itself. The view shows such an
item as "checked by the page" from the entry's text, and the stored `done`
is the owner's own tick beside it, so the page never ticks a box for the
owner.

## 2. Where the sheet PDF is stored

A blob is a file kept in Azure Blob Storage, the site's file store; the
database entry only says where the blob is.

### The two options

- **A. In the Doc Vault** (the admin's private shelf for files), with the
  profile keeping a reference `{ documentId, attachmentId }`, as the
  certification editor does.
- **B. In the catalog's own place in private Blob Storage,** with routes
  under the catalog.

### Recommendation: B, the catalog's own private place

Reasons:

1. **Same role as the entry.** Every Doc Vault route needs the `publisher`
   role (`DOC_VAULT_ROLE` in
   [`functions/src/lib/doc-vault/model.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/model.js)).
   The catalog needs `super_admin`. A sheet kept in the vault could be read
   by any publisher, a wider group than can read the entry it belongs to.
2. **One file per profile, replaced in place.** The vault is built for a
   shelf of up to ten files per document. A profile has one current sheet.
3. **No new public exception.** The vault has one public route for ticked
   certification evidence (ADR 0054). Keeping sheets out of the vault keeps
   them out of reach of that route's rules entirely.

The upload checks reuse the vault's pure helpers (the byte check in
[`file-kinds.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/file-kinds.js)),
so there is still one way of telling a PDF from its bytes.

### Where the bytes live

- **Container:** `content`, the private Blob Storage container the Doc Vault
  already uses. It is not in `PUBLIC_MEDIA_CONTAINERS` in
  [`functions/src/lib/blob-paths.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/blob-paths.js),
  so the anonymous media route (`public/media/{container}/{*blobPath}`)
  refuses it.
- **Prefix:** `session-catalog/`, added to `RESERVED_BLOB_PREFIXES` in the
  same file. A reserved prefix cannot be written, read or deleted by the
  editors' upload route or the Image Gallery, however the path is spelled.
- **Name:** `session-catalog/<catalogId>/<random id>.pdf`. The random part
  means a replaced file never shares a name with the file before it.
- Storage has versioning and delete retention already
  ([`infra/storage.tf`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/infra/storage.tf)),
  so a replaced or deleted sheet can be recovered for seven days.

### What is accepted

- **PDF only.** The extension must be `.pdf` and the bytes must be a PDF; a
  file whose name and bytes disagree is refused, as in the vault. The stored
  type is always `application/pdf`, never what the browser declared.
- **At most 10 MB.** A sheet is a few pages of text. The upload travels as
  base64 (a way of writing a file's bytes as plain text) in one JSON request
  (a third larger), as the vault's does, so the
  request stays under 14 MB. (The vault allows 20 MB because it keeps scans
  and photographs.)
- **One file.** Uploading again replaces the sheet. The entry's etag is
  checked first, then the new blob is written, then the entry is saved under
  that etag, then the old blob is removed. If the entry save fails (another
  tab changed it, answer 412), the new blob is removed again before the
  answer, so no bytes are left that nothing names (the vault's own rule, in
  [`attachment-store.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/attachment-store.js)).
  Any other failure may mean the save worked and only its answer was lost, so
  the entry is read again: if it names the new blob, the upload is answered as
  a success and the old blob is removed; if it does not, the new blob is
  removed; if it cannot be read, both blobs stay, because a spare file is
  better than an entry whose file is gone.
  If removing the old blob fails after the entry is saved, the entry already
  names the new sheet, so the owner sees the right file; the old blob is
  left in place and the audit row says so (`oldSheetLeft: true`), so it can
  be found and removed. T2c adds a test for both failures.

### Routes

All three ask for `CATALOG_ROLE` (`super_admin`) and answer
`Cache-Control: private, no-store`. The audit row carries the catalog id and
the file's size, never its name or contents. Log lines carry neither the id
nor the name, because log lines in this repository hold no ids at all (the
`no-ids-in-logs.test.js` rule in CLAUDE.md).

| Route | What it does |
| --- | --- |
| `PUT cms/session-catalog/{id}/sheet` | Upload or replace the PDF `{ name, contentBase64, etag }` |
| `GET cms/session-catalog/{id}/sheet` | Download it, with `Content-Disposition: attachment`, `Content-Type: application/pdf` and `X-Content-Type-Options: nosniff` |
| `DELETE cms/session-catalog/{id}/sheet` | Remove it `{ etag }` |

Deleting a sheet, or a whole entry, checks the entry's etag first (as
today's delete route does), so a tab with an old copy is refused before
anything is touched. Then the blob is removed, then the entry is saved or
deleted. That is the order the vault uses: a failure part-way leaves an
entry whose download answers 404 (Remove finishes it), never bytes that
nothing names. When another tab changes the entry in that short gap, the 412
answer says that the PDF was deleted and nothing else was saved.

### Why there is no public path to it

Each of these is checked by a test in T4, not only stated:

1. No public route reads the `session_catalog` container (the existing
   no-leak test, extended with a poisoned `profile` block and `sheetFile`).
2. The blob is in `content`, which the anonymous media route does not serve.
3. The `session-catalog/` prefix is reserved, so no other route can address
   it.
4. The only routes that name the blob are the three above, and all three ask
   for `super_admin`.
5. No agent key can reach them: they are not in `POLICY`.
6. No snapshot, sitemap, search index or public page names the profile or the
   sheet, and no public Speaking page links to it.

## 3. The submission tracker

The sheet's Appendix A becomes rows on the profile, so the admin can show
where a talk has been submitted and what came back without opening the PDF.

### One row, exactly three things

| Column on the sheet | Field | Rule |
| --- | --- | --- |
| Vendor / Event Submitted To | `venue` | Text, 1 to 200 characters |
| Date Submitted | `submittedOn` | A date `YYYY-MM-DD`, or empty |
| Approved? | `status` | One of `planned`, `submitted`, `approved`, `not_approved` |

- **A saved row holds these three keys and nothing else.** Any other key in
  the request is dropped by the server, and a test holds that (T4). There is
  no title column, because the profile belongs to one talk already.
- **The date follows the status.** A `planned` row may have no date (the talk
  is not sent yet). Any other status needs one. A date may not be more than a
  day in the future, so a row cannot claim a submission that has not
  happened.
- **The words the owner sees:** Planned, Submitted (waiting), Approved, Not
  approved. `submitted` covers "submitted" and "pending", which are one state
  on the sheet. The list lives in `TRACKER_STATUSES` in `lists.js`, mirrored
  in the browser like the other lists.
- **Order:** the rows keep the order the owner gives them, so the admin shows
  them as the sheet does.
- **Saved by its own route.** `PUT cms/session-catalog/{id}/profile` saves
  the whole `profile` block except `sheetFile` (which only the upload route
  writes), under the entry's etag.

### How the admin shows it

- On the entry: a table of the three columns, with a coloured label per
  status, and a line above it such as "Submitted to 3: 1 approved, 1
  waiting, 1 planned".
- In the catalog list: the same short count beside the talk.
- **Kept apart from "Given at".** The entry's existing Given at box
  (`GivenAtBox`) lists events where the talk was delivered, read from the
  Events Page. The tracker is about submissions, and many places a talk is
  sent to are not on the Events Page, so `venue` is plain text in version 1.
  Linking a tracker row to an event is a possible later step, not part of
  this design.

## 4. Version and Based on

- `sheetVersion` is the edition the owner names (`2.0`). It is the owner's
  own label and has nothing to do with the entry's save counter, `version`.
- A **new edition of a talk is a new catalog entry**, with `basedOn` naming
  the earlier one. Small corrections to the same edition just replace the PDF
  on the same entry.
- `basedOn` is `{ catalogId, titleWhenLinked, linkedAt }`. It follows the rule
  in this repository's
  [CLAUDE.md](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.claude/CLAUDE.md)
  ("A record is kept once; another Page links to it and reads it live"): the
  page reads the earlier talk's title from its own entry every time.
  `titleWhenLinked` is only a dated note of what it was called when the link
  was made, shown only when the earlier entry is gone.
- **The pick.** The editor offers a pull-down of other catalog entries (the
  list the page already loads). An entry cannot be based on itself, and a
  save that would make a loop (A based on B, B based on A, or a longer
  circle) is refused; the server follows the chain at most 20 steps.

### When the earlier talk is retired or deleted

- **Retired** (`status: retired`, the nearest thing the catalog has to
  "archived"): nothing changes. The link still opens it, with a small
  "retired" label. A retired talk is usually exactly what a refresh is based
  on.
- **Deleted:** the link is kept as it was. The page shows the kept title with
  "no longer in the catalog" and no link, so the history on the sheet is not
  lost. The server does not rewrite the later entries.
- **Before deleting,** the delete confirmation lists the entries based on the
  one being deleted and suggests retiring it instead. This is a warning, not
  a refusal; deleting stays the owner's choice.
- **The backfill:** a past talk that a new edition is based on is entered as
  a catalog entry (most likely `retired`) so the link has something to name.
  `basedOn` does not accept free text in version 1 (owner decision D3).

## 5. The year-created box

- **One named place:** `YEAR_COLORS` in
  `frontend/src/pages/admin/sessionCatalog/yearColors.js`, with a function
  `yearColor(year)` that every screen uses. The server never draws colours,
  so the map lives in the browser only.

  | Year | Colour |
  | --- | --- |
  | 2025 | Red |
  | 2026 | Green |
  | 2027 | Yellow |

- **The year is always written in the box** as well as coloured, so the box
  makes sense to someone who cannot tell the colours apart. Text on the
  yellow box is dark, so it stays readable (the colours follow the
  [admin design system](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/standards/admin-design-system.md)).
- **The map is settled** (owner decision 2026-12-28, on
  [#2451](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2451)).
  These three are the only years with sessions in the owner's catalog, so
  the map holds exactly them. If a session from another year ever appears,
  its colour is decided then and added as one line to `YEAR_COLORS`; this
  design sets no rule for it now.

## 6. Build plan: T2 to T4

Each step is one reviewable pull request. Placeholder talks only
("Example Session A", `example-session-a`) in every seed, fixture and test.
The owner's real sheets are uploaded by the owner through the admin, never
committed.

### T2: data layer and API (server only)

One pull request, because the website half must wait until it is deployed.

- **T2a. Lists and checks.** `lists.js` gains `TRACKER_STATUSES`,
  `PROFILE_CHECKLIST` and the limits. A new
  `functions/src/lib/session-catalog/profile.js` checks a `profile` block
  (`validateProfile`), cleans tracker rows to their three keys, and follows
  the `basedOn` chain.
  Tests: `profile.test.js` (every rule in sections 1, 3 and 4, including
  **"a tracker row keeps exactly venue, submittedOn and status"**), and the
  existing `lists-mirror.test.js` extended to the new lists.
- **T2b. Profile route.** `PUT cms/session-catalog/{id}/profile` in
  `handlers.js`, under the etag, with an audit row naming `profile` only.
  `toView` adds `profile` only when stored; `LIST_QUERY` and `toSummary`
  gain the year and the tracker counts. `toView` never sends `sheetFile.blobPath`.
  Tests in `handlers.test.js`: save and read back; 412 on a stale etag;
  **"an entry without a profile is answered exactly as before"** (the answer
  compared key by key with today's); **"the existing PUT keeps a stored
  profile"**; a loop in `basedOn` refused.
- **T2c. Sheet routes.** `functions/src/lib/session-catalog/sheet.js` and the
  three routes in section 2, registered in `session-catalog-http.js`, and
  `session-catalog/` added to `RESERVED_BLOB_PREFIXES`. Two changes to the
  existing `no-leak.test.js` go with it: `blob-paths.js` now names the
  catalog's prefix, so it is added to that test's list of files allowed to
  name the catalog (and only for that prefix), and the test's pinned list of
  catalog routes grows by the new ones.
  Tests in `sheet.test.js`: a PDF is stored and downloaded with the right
  headers; a renamed non-PDF, a file over 10 MB and a bad etag are refused;
  replace removes the old blob only after the entry is saved; a replace whose
  entry save fails removes the new blob again; a stale etag is refused before
  any blob is touched; deleting an entry removes its blob. `blob-paths` tests gain the new prefix.
- **Deploy note for T2's pull request:** says that nothing on the website
  uses the new routes yet, and gives the owner the deploy steps.

### T3: the admin screens (website, after T2 is deployed)

- **T3a. Read view.** On the entry's view (`EntryView.jsx`): the year box,
  sheet version, Based on link (or "no longer in the catalog"), the checklist,
  the tracker table and a Download sheet button, each text field with the
  same Copy button the entry already uses (`copy.js`). The catalog list shows
  the year box and tracker count.
- **T3b. Edit.** A profile editor beside the entry form: year, version,
  Based on pull-down, checklist ticks, a tracker rows editor (add, remove,
  reorder) and the PDF upload, replace and remove. Buttons are disabled
  while a request is out, so a double press cannot save twice.
- **Against the server live today:** the profile parts appear only when the
  entry's answer includes the profile fields the server adds in T2 (an older
  server sends none), and the screen otherwise behaves as today, so T3 is
  safe even if it merges before a deploy.
  Tests: `ProfileView.test.jsx`, `ProfileForm.test.jsx`, `yearColors.test.js`
  (exactly the three years and their colours), and `catalogModel.test.js` for the new lists.

### T4: guardrail tests and the runbook

- **"A profile PDF is never reachable on a public route"**: the catalog's
  `no-leak.test.js` gains a poisoned `profile` block and `sheetFile`; every
  public route is run against a store and a blob service that answer every
  read with them, and neither reaches a response nor is read. The test also
  asks the anonymous media route for `content/session-catalog/...` and
  expects a refusal.
- **"Tracker rows hold exactly their three data points"**: in
  `profile.test.js` (T2a), repeated here over the whole route: a row sent with
  extra keys is stored and answered with the three keys only.
- **Agent key:** `admin-access.test.js` gains a check that no
  `cms/session-catalog` route, the new ones included, is in `POLICY`.
- **Runbook:** a new `docs/runbooks/session-profiles.md`: how the owner adds a
  profile, uploads a sheet, records a submission, makes a new edition, and
  what to do when an upload is refused. The CLAUDE.md "shared services"
  section is updated if T2 adds a list another Page could join.

## Decisions for the owner

Each has a recommendation. The build starts once these are answered. (D2,
the year colours, was taken off this list: the owner settled the map on
2026-12-28; see section 5.)

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | Who may open a profile and its PDF? The issue says owner and editor; the catalog is owner only today. | Owner only (`super_admin`), the same as the catalog, so a profile is never easier to reach than its entry. |
| D3 | May Based on name a talk that is not in the catalog, as free text? | No. Enter the earlier talk as a retired catalog entry, so the link always opens something. |
| D4 | What are the default checklist items? | The owner gives the list from the real sheet; the six items in section 1 are placeholders. |
| D5 | Is 10 MB enough for a sheet PDF? | Yes for a text sheet; raise it only if a real sheet is refused. |

## Related

- [#2451](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2451), this feature
- [#2161](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2161), the Session Catalog
- [ADR 0054](../decisions/0054-public-certification-evidence.md), the one public route out of the Doc Vault, which this design keeps sheets away from
- [Doc Vault runbook](../runbooks/doc-vault.md), the private-file pattern reused here
