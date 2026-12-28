# Certification Tracker: design note

**Status:** Proposed design, for the owner's review. Nothing here is built
yet. This is task T1 of
[#2436](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2436);
tasks T2 to T5 build it once this note is merged.

**In one paragraph.** The Certification Tracker is a new, owner-only Page in
the admin portal. It is where the owner keeps every certification they are
*working on*: the access they hold (a voucher, a pre-approval, a course), the
dates that matter, how studying is going, and what happens when they pass. It
does not hold the long list of every certification that exists (that is the
owner's Notion database), and it does not hold the public list of earned
certifications (that is the existing Certifications page). On a pass, it
hands the certification over to the Certifications page as a hidden entry,
and from then on that page owns it.

All examples below are made up. "Example Cloud Associate", exam code
`EX-100` and "Example Vendor" are placeholders, not real holdings.

## What already exists, and what this means for the design

Reading the code before designing turned up five things the issue did not
know. Each changes the design, so they come first.

1. **The site already has a Certifications page, and it already tracks
   renewals.** [Certifications](https://hybridcloudworks.com/admin/certifications)
   (Spotlight → Certifications, editor role) keeps every certification the
   site can show, in the `certifications` container. Each record has an
   issue date, an expiry date (`expDate`) and a renewal date (`renewalDate`),
   and a **Renewals** tab lists the ones coming due. The Calendar already shows
   both dates
   ([`collectCertifications`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/calendar/collectors.js)).
   A record is shown on the public site only when its **Display** box is
   ticked (`display: true`); an unticked record is private.
   *So:* the issue's "Passed view with renewal reminders" is already built.
   The tracker does not copy it. After a pass, the tracker creates (or links)
   a Certifications record with Display unticked, and renewals live there. The
   tracker keeps only a link to that record.
2. **The "admin key store" cannot hold voucher codes.** The Keys tab
   ([Integrations → Keys](https://hybridcloudworks.com/admin/integrations?tab=keys))
   only lists secrets that code and Terraform already declare
   ([`secret-catalog.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/secret-catalog.js)
   says why: "the page cannot invent a new name"). Each voucher would need its
   own code change and Terraform change.
   *So:* in v1 **no voucher code is stored anywhere in the site.** The record
   keeps a pointer to where the code already is (the mailbox and folder, or
   the vendor portal), and the code stays there. Storing codes in the site
   would be a new kind of secret store and is listed under "Decisions for the
   owner" below.
3. **There is no CRM in this repository.** Nothing in the site's code or
   admin navigation is a CRM. The nearest thing is the
   [Ambassador page](https://hybridcloudworks.com/admin/ambassador), which
   tracks community programs and can already record a certification as
   evidence (its "Attach from Pages" import reads certifications).
   *So:* the pass transition's "CRM note" becomes an offer to record the new
   certification as evidence on Ambassador, through the import that already
   exists. If the owner means a CRM outside this site, the tracker can only
   give copy-ready text; it writes nothing outside the site.
4. **There is no Notion connection today.** No Notion connection, credential
   or service card exists (Notion appears only in comments and help text). See "Notion: read-only, and is a read even
   possible?" below.
5. **Session Catalog and Events are owner-only, not editor.** The request asks
   for "editor-role admin routes", but the two features it names as the
   pattern both require the owner's own role, `super_admin`, on every route,
   reads included
   ([`session-catalog/model.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/session-catalog/model.js)
   `CATALOG_ROLE`,
   [`attend-events/lists.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/attend-events/lists.js)
   `EVENTS_ROLE`). They are also stored differently: Session Catalog has its
   own container (`session_catalog`), while Events keeps one document per
   event inside the shared `admin_config` container.
   *So:* this design follows them where they agree (owner-only, no public
   route, no agent key) and picks one of the two storage patterns, with the
   reason. See "Roles" and "Storage".

## One job per system

This is the boundary from the issue, unchanged. The last column says how the
tracker touches each system, so nothing is kept twice.

| System | Its one job | How the tracker touches it |
|---|---|---|
| Notion Certification database | Catalog and backlog: what certifications exist, targeting decisions, bounties, long-range notes | Stores the Notion page's link only. Never copies the catalog's fields (tier, bounty, targeting). Never writes to Notion in v1. |
| HCW admin Certification Tracker (this feature) | Live personal tracking: holdings, deadlines, scheduling, study log, pass transition | Owns these records. |
| HCW CRM | People and programs: sponsors, ambassadors, speaking contacts | In this site that is the Ambassador page. The tracker stores the program's id only and offers the existing evidence import. |
| Email and vendor portals | Where grants arrive | The tracker records *where* a grant is (mailbox and folder, or portal name). It never copies a voucher code. |
| Content Forge and Second Brain | Study content and public drafts (draft until the owner chooses) | The tracker starts drafts in the Pipeline and opens the Second Brain's capture. It lists what it started; it never stores the text. |
| Certifications page (already in the site) | The list of earned certifications the public site may show, and their renewals | Gets a hidden record on a pass. The tracker stores its id and reads it live. |

The last row is not in the issue's table. It is added because the
Certifications page already does the "earned and renewing" job (point 1
above), and without it the tracker would grow a second copy.

## 1. Data model

### Storage

**Recommendation: a new container, `cert_tracker`, partitioned on `/id`,**
exactly like `session_catalog`
([`infra/cosmos-containers.json`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/infra/cosmos-containers.json)).
The request asks for a new container, and the records grow over time (a study
log, a list of links), which suits a container of their own better than the
shared settings container. It also makes the Calendar and Dashboard queries
plain indexed reads.

What it costs: one Terraform change (`cosmos-containers.json`, plus the two
backup lists
[`archive-classification.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/backup/archive-classification.js)
and
[`export-classification.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/backup/export-classification.js),
and the migration manifest `scripts/lib/migration-manifest.mjs`). The
container exists only after a Terraform apply, which is the owner's to run
([ADR 0048](../decisions/0048-terraform-from-github.md) says how applies run
today). Until then the server routes answer a clear "not set up yet" error.

The other way, used by Events: one document per record in `admin_config`
(id `cert_tracker_<uuid>`), with no Terraform change at all. It is the
fallback if the owner would rather not wait for an apply.

### One record per certification being worked on

Field names are the stored names. "Required" means a save without it is
refused.

| Field | Type | Meaning |
|---|---|---|
| `id` | `cert_tracker_<uuid>` | Made by the server, never by the browser (the Events rule). |
| `name` | text, required, 200 max | The certification's name, e.g. "Example Cloud Associate". |
| `vendor` | text, 100 max | Who issues it, e.g. "Example Vendor". Spelled as the Certifications page spells its issuer, so the pass hand-off can match. |
| `examCode` | text, 40 max | e.g. `EX-100`. |
| `notionUrl` | `https://` link to `notion.so` or `notion.site`, optional | The matching row in the owner's Notion catalog. A link only; nothing from the row is copied. |
| `obtainedVia` | one of `voucher`, `portal-preapproval`, `course-registration`, `renewal-eligibility`, `paid` | How access was obtained. |
| `source` | object | Where the grant can be found again (next table). |
| `dates` | object of labelled calendar days (`YYYY-MM-DD`), each optional | `eligibilityExpires`, `courseAccessExpires`, `examScheduled`, `passed`, `retakeFrom` (the first day a retake is allowed, after a fail). The certification's own expiry and renewal are **not** here: after a pass they are the Certifications record's `expDate` and `renewalDate`. |
| `status` | one of the statuses below, required | Where it is in the lifecycle. |
| `study` | object | `targetDate` (a day), `resources` (at most 50 links, each `{ label, url }`), `log` (dated entries, next table). |
| `contentHooks` | object of three booleans with optional notes | `blogDraft`, `socialPost`, `brainNotes`, each `{ done: boolean, note: text 500 max }`. A note may hold a link to the draft or the Second Brain note. These are the owner's ticks; the pieces themselves are listed live (see section 4). |
| `ambassadorProgramId` | text, optional | The id of a program on the Ambassador page this certification counts toward. A reference only. |
| `certificationId` | text, optional | The id of the Certifications record made or linked on a pass. Set only by the pass action. |
| `transition` | object | The state of the pass transition (section 3). |
| `notes` | text, 4000 max | The owner's free notes. Never shown anywhere but this Page. |
| `_etag`, `_createdAt`, `_updatedAt`, `version`, `changeLog` | server-kept | As in the Session Catalog: a save that changes something adds one to `version` and a change-log line naming the fields changed, never their values. |

**`source`, the pointer to where the grant lives:**

| Field | Type | Meaning |
|---|---|---|
| `kind` | `mailbox`, `vendor-portal`, `other` | Where to look. |
| `mailbox` | text, 100 max | Which mailbox, as the owner names it ("work", "personal"). Not an address. |
| `folder` | text, 200 max | The mail folder it is filed in. |
| `portal` | text, 100 max | The vendor portal's name. |
| `portalUrl` | `https://` link, optional | The portal's sign-in page. Never a link that carries a code or a token in it. |
| `hint` | text, 300 max | Anything else needed to find it ("search the subject line for EX-100"). |

**There is no voucher code field.** The server refuses any unknown field, so
a code cannot be saved by mistake under another name. As a second guard, a
save is refused when `hint`, `folder` or a study-log entry contains a run of
twelve or more letters and digits with no spaces (the usual shape of a
voucher code), with the message "This looks like a voucher code. Codes stay
in the email or portal; write where to find it instead." The owner can
reword and save.

**A study-log entry:** `{ id, day, text (1000 max), minutes (optional
whole number) }`. At most 500 entries; the oldest is never dropped silently:
a save that would pass the limit is refused and says so.

### Status lifecycle

Statuses are a fixed list in a `lists.js` file that imports nothing, so the
browser's copy can be held to it by a test (the Session Catalog pattern).

```text
holding ──► studying ──► scheduled ──► passed ──► (handed to the Certifications page)
   │            │             │
   │            │             └──► failed ──► studying / scheduled (retake)
   │            │
   └────────────┴──► expired-unused   (access ran out before an exam)

renewal-due: a renewal-eligibility grant, before it is used
```

| Status | Meaning | Allowed next |
|---|---|---|
| `holding` | Access is held, studying not started | `studying`, `scheduled`, `expired-unused` |
| `studying` | Working through the material | `scheduled`, `expired-unused` |
| `scheduled` | An exam date is booked (`dates.examScheduled` required) | `passed`, `failed`, `studying` (rescheduled) |
| `passed` | Passed (`dates.passed` required). Set only by the pass action, never by an ordinary save | none |
| `failed` | Did not pass; `dates.retakeFrom` noted | `studying`, `scheduled`, `expired-unused` |
| `renewal-due` | A renewal grant is held for a certification already earned | `studying`, `scheduled`, `passed`, `expired-unused` |
| `expired-unused` | The access ran out unused | `holding` (a new grant for the same certification) |

The server checks each change against this table and refuses others with a
sentence that names the allowed next steps.

**Why `renewal-due` sits outside the main line.** The issue lists it after
Passed. But renewing an earned certification is tracked by the Certifications
page (its renewal date and Renewals tab). The tracker only needs a status for
the case where the owner holds a *grant* to renew (a renewal voucher or an
eligibility window), which is live, deadline-driven work like any other
grant. Once renewed, the pass action updates the same Certifications record.

## 2. The Page, its routes and roles

### Roles

**Recommendation: owner only (`super_admin`) for every route, reads
included,** like Session Catalog and Events. These are personal records:
what the owner holds, where their grants are, how their studying is going.
No agent key can reach any route (no row in
[`agent-content/admin-access.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/agent-content/admin-access.js)),
so an agent key can neither read nor write a tracker record. That is the
"Personal Events posture" the issue asks for.

The request said "editor role". If the owner wants editors to see or edit the
tracker, that is a one-line change in `lists.js` (`TRACKER_ROLE`), but it is
a choice, so it is listed under "Decisions for the owner".

### The Page

- **Where:** a new Page, **Spotlight → Cert Tracker** (`/admin/cert-tracker`),
  one row in
  [`adminNav.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/config/adminNav.js)
  with role `super_admin`. A separate Page rather than a tab on Certifications,
  because the two have different roles (the Certifications page is open to
  editors) and a tab cannot be hidden from a role that can open its Page.
- **Opening one record:** a new link parameter, `?tracker=<id>`, added to
  `LINK_PARAM_NAMES` in
  [`itemLinks.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/lib/itemLinks.js),
  so the Calendar, the Dashboard and Telegram can all link to one record.
- **Tabs** (a `tabs.js` joined in `adminTabs.js`):
  - **Queue** (default): records in `holding`, `studying`, `scheduled`,
    `failed` and `renewal-due`, sorted by the nearest hard deadline (the
    earliest of eligibility expiry, course-access expiry and exam date that is
    today or later). Each row shows days remaining, and turns amber at 30 days
    or less and red at 7 or less.
  - **Passed:** records in `passed`, each with a link to its Certifications
    record (`certificationHref`), and the renewal date read live from that
    record. Renewal reminders are the Certifications page's, which already
    reach the Calendar.
  - **Closed:** `expired-unused`, kept for the record.
- **The editor:** a form like the Session Catalog's, with a copy button beside
  each field (exam code, portal link, folder, hint), using the Session
  Catalog's copy helper
  ([`sessionCatalog/copy.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/sessionCatalog/copy.js)).
  The study log is a list under the form with an "Add entry" box that saves
  one entry at a time.

### Routes

All on the API host, registered with `httpRouteByMethod` in a new
`functions/src/functions/cert-tracker-http.js`, semantics in
`functions/src/lib/cert-tracker/`. Every answer says
`Cache-Control: private, no-store`.

| Route | What it does |
|---|---|
| `GET cms/cert-tracker` | One page of records (`?status=`, `?limit=`, `?continuationToken=`), nearest deadline first. |
| `POST cms/cert-tracker` | Create a record `{ fields }`. |
| `GET cms/cert-tracker/{id}` | One record, with the live Certifications fields when `certificationId` is set (see "Read live" below). |
| `PUT cms/cert-tracker/{id}` | Save `{ fields, etag }`. Refused with 409 if the record changed since it was read (the Events rule). `status: passed` is refused here. |
| `DELETE cms/cert-tracker/{id}` | Remove `{ etag }`. Does not touch the Certifications record or any draft. |
| `POST cms/cert-tracker/{id}/log` | Add one study-log entry. Read, change, write under the ETag, retried on a lost race (the Events trip-item rule), so two tabs both land. |
| `DELETE cms/cert-tracker/{id}/log/{entryId}` | Remove one entry, the same way. |
| `GET cms/cert-tracker/deadlines` | The next deadlines across all open records, for the Dashboard strip (at most 10, plus a count of those within 30 days). |
| `POST cms/cert-tracker/{id}/pass` | The pass action (section 3). |

**Read live, never copied.** When `certificationId` is set, `GET` reads that
Certifications record and answers its `name`, `issuer`, `issueDate`,
`expDate`, `renewalDate` and `display` in a `certification` block. Nothing is
written back (the "A record is kept once" rule in `.claude/CLAUDE.md`).

**Nothing private in a log or an audit row.** An audit row carries the record
id and the *names* of the fields changed. A log line carries an error code.
Neither carries a name, a date, a folder or a hint.

### Deadlines on the Dashboard, the Calendar and Telegram

No new notification channel. The tracker joins the three lists that already
exist, each with one entry, as the admin portal's rules ask for something the
owner must act on by a date.

- **Dashboard strip.** A small box on the
  [Dashboard](https://hybridcloudworks.com/admin), drawn only for the owner's
  role, from `GET cms/cert-tracker/deadlines`: the next three deadlines with
  their label ("Voucher expires", "Course access ends", "Exam") and days
  remaining, and anything within 30 days in amber. Each line links to the
  record with `?tracker=`.
- **Decision Center ("waiting on you").** A new source in `OTHER_SOURCES`
  ([`decision-center/sources.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/decision-center/sources.js))
  listing grants that expire within 30 days while the status is still
  `holding` or `studying`, so a grant about to be lost unused is not missed.
- **Calendar.** A collector `cert-tracker` in `COLLECTORS` and the kind in
  `CALENDAR_KINDS`
  ([`calendar/collectors.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/calendar/collectors.js),
  [`calendar.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/calendar.js)),
  listed in `OWNER_ONLY_SOURCES` like Events. One item per labelled date. It
  reads only the name and dates, never the source pointer or notes.
- **Telegram.** A reminder-row provider in `REMINDER_PROVIDERS` and
  `PROVIDED_ROWS` (prefix `cert-tracker-`, `agentSection: null` so no agent
  key ever sees the rows, `ownDashboardSource: true` because the Decision
  Center source lists the same items), built on `syncProvidedRows`. One row
  per open record's nearest deadline, titled with the name and the date's
  label only.

What each one reads is worked out once, in one pure function
(`trackerAttention`, beside the store), so the Dashboard, the Decision Center
and the reminder rows cannot disagree. That is the Ambassador pattern
(`ambassadorAttention`).

## 3. The pass transition

One button on a `scheduled` (or `renewal-due`) record: **Mark as passed**. It
opens a small dialog that asks for the pass date and shows, as ticked boxes,
what will happen. The owner can untick the optional steps.

1. **Mark the record passed.** `status: passed`, `dates.passed` set. Always
   done.
2. **Create or update the Certifications entry, hidden.** The server looks for
   an existing Certifications record with the same issuer and exam code
   (`vendor` and `examCode` against `issuer` and `code`). Older records keep
   the issuer as a one-item list and the code as `code` or `Code`, so the
   match reuses the readers the Ambassador import already has for this
   (`certificationCode` and `certificationTechnology` in
   [`ambassador/import-readers.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/ambassador/import-readers.js))
   rather than a second way of reading those fields.
   - None found: it creates one with `name`, `issuer`, `code` and `issueDate`
     from the tracker, and **`display: false`**, so nothing appears on the
     public site. This hidden record is the "draft" of the public credential:
     the Certifications page already has no other draft state, and a hidden
     record is exactly what it uses for one.
   - One found (a renewal): it updates `issueDate`, and `expDate` and
     `renewalDate` when the owner fills them in the dialog (a renewal usually
     moves both). It never changes `display`.
   - More than one found: it creates nothing and asks the owner to pick
     which, in the dialog.
   The write goes through the Certifications page's own save code
   ([`admin-crud/certifications.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/admin-crud/certifications.js)
   and its rules), not a second copy of it. The tracker stores the record's
   id in `certificationId`. Making the certification public stays the
   owner's tick of **Display** on the Certifications page, then **Update Cert
   Catalog**, exactly as today.
3. **Suggest the Notion change.** If `notionUrl` is set, the dialog's last
   screen says "In Notion, move this row to Done" with the link. Nothing is
   written to Notion. The record notes that the suggestion was shown
   (`transition.notionSuggestedAt`), so it is not shown again.
4. **Offer the Ambassador evidence.** If `ambassadorProgramId` is set, the
   last screen links to that program on the Ambassador page
   (`?program=<id>`), where the owner can record the certification as
   evidence with the import that already exists. The tracker does not file
   evidence itself, because the evidence import is the one place that does
   that. Note: that import has no rule about Display (unlike live content,
   the `certifications` reader has no `accepts` check), so the hidden record
   a pass creates can be filed as evidence at once. That is deliberate in
   this design, because the certification is earned whether or not the
   website shows it; it is listed as a decision below in case the owner
   wants evidence only for displayed certifications.
5. **Offer the "how I passed" draft.** A **Draft a piece** button (section 4)
   that starts a draft in the Pipeline. Never published.

`transition` holds `{ passedAt, certificationAction: 'created' | 'updated' |
'skipped', notionSuggestedAt, ambassadorOfferedAt }`.

**It cannot happen twice by accident.** The button is disabled while the
request is out. The server checks the record's ETag and refuses a second
pass on a record already `passed`; it also re-checks the match in step 2 so a
second try finds the record the first one made, rather than making another.

### Notion: read-only, and is a read even possible?

**v1 writes nothing to Notion and reads nothing from it.** The record keeps a
link to the Notion row, and the owner moves the row in Notion.

**A read is possible, but not today.** Notion has a public API that can query
a database
([Working with databases](https://developers.notion.com/docs/working-with-databases),
[Query a data source](https://developers.notion.com/reference/query-a-data-source)).
It needs a Notion connection (an "integration" with its own token,
[authorization](https://developers.notion.com/guides/get-started/authorization)),
and the database must be shared with that connection, or the API answers
404. The site has no such connection: no Notion code, credential or service
card exists today (checked by searching `functions/src` and
`frontend/src`; Notion appears there only in comments and help text). Adding one means a new credential, so it goes down the whole
credential checklist in `.claude/CLAUDE.md` (Keys tab, Services card,
register row, reminder, and so on). That is an owner decision, listed below,
and not part of v1.

## 4. Study-to-content hooks

The tracker makes content easy to start, and keeps none of it.

- **Capture a study note (private).** A button on a `studying` record that
  opens the [Second Brain](https://hybridcloudworks.com/admin/second-brain)'s
  capture with a title ("Study note: Example Cloud Associate") and the tag
  `cert/<examCode>` filled in, and the tracker record's link as the note's
  source. The owner writes and saves the note in the Second Brain, through
  its own route, under its own rules. The Second Brain's admission rules do
  not change: the tracker is not added to its list of indexed sources, and
  nothing is saved without the owner pressing save. T3 needs a small change
  on the Second Brain page: today its `?capture=` link opens a capture of one
  piece of content by id
  ([`SecondBrainPage.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/SecondBrainPage.jsx));
  it gains a way to open an empty note with a title, a tag and a source link
  filled in. That is a browser change only.
- **Draft a piece (public-shaped, draft only).** The tracker joins the
  Pipeline hand-off: one entry in `ORIGIN_PAGES`
  ([`page-links/origin-pages.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/page-links/origin-pages.js)),
  page id `cert-tracker`, labelled by the record's `name`, with
  **`agentSection: null`** so no agent key can send or see a reference to a
  tracker record (the Recording Hub's rule). The record's editor shows the
  shared `RecordPipeline` box: **Draft a piece** and the list of pieces sent
  from this record, each with its stage read live from the content record.
  A draft starts in `drafting` with `Live: false` and goes through Drafts →
  Review Queue → Editor → Publish like any other piece. Nothing here can
  publish or schedule.
- **"How I passed" skeleton.** On a pass, **Draft a piece** fills the draft
  with an outline built from the record: the exam code, the study resources'
  labels, and the study log's dates and minutes (not its text, which may hold
  private notes). The owner writes the rest.
- **The three ticks** (`contentHooks`) stay the owner's own notes. They are
  not ticked automatically, because "a draft exists" is already shown by the
  pieces list, and a tick that changed by itself would be a second copy of
  that state.

## 5. Guardrails, in one place

- Placeholder data only in code, fixtures and tests ("Example Cloud
  Associate", `EX-100`, "Example Vendor", `program-example`). Real records are
  entered by the owner on the Page after it ships.
- No voucher code is stored in the site, in this repository, in an issue or
  in a pull request. The server refuses a field for one and warns on text
  shaped like one.
- No agent key can read or write a tracker record, see a reference to one, or
  see its reminder rows.
- A pass creates a hidden Certifications record and a draft at most. Nothing
  public changes until the owner ticks **Display** and updates the catalog,
  or publishes a draft through the Pipeline.
- No public route, snapshot or export reads `cert_tracker` (a `no-leak` test
  holds that, as for Session Catalog and Events).
- **The server code is deployed by hand.** Merging a T2 or T4 pull request
  does not make it live: the owner runs
  [`deploy-functions.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml)
  and approves it. The website deploys on merge, so the T3 Page must say
  clearly when the server it needs is not there yet (see the build order).

## 6. Build plan: T2 to T5

Each step is one pull request, reviewed and merged before the next one that
depends on it. Test files are named so each can be found; all data in them
is made up.

### T2: data layer and API (server only)

- **T2a: storage.** `cert_tracker` in `infra/cosmos-containers.json`, the two
  backup lists and the migration manifest. Tests: the existing
  `functions/src/lib/backup/cosmos-export.test.js` count goes up by one;
  `terraform validate` and the plan check. The owner runs the apply.
- **T2b: model and lists.** `functions/src/lib/cert-tracker/lists.js`
  (statuses, `obtainedVia`, `source.kind`, `TRACKER_ROLE`, the transitions
  table) and `fields.js` (cleaning every field, refusing unknown ones and the
  voucher-shaped text). Tests: `cert-tracker/fields.test.js` (every field's
  limit, unknown field refused, a voucher-shaped run refused, dates as
  calendar days), `cert-tracker/lifecycle.test.js` (each allowed change
  passes, each other one is refused, `passed` refused on save).
- **T2c: store and routes.** `store.js` (create, replace under ETag, the
  study-log read-change-write with retries, paged list) and `handlers.js`,
  registered in `functions/src/functions/cert-tracker-http.js`. Tests:
  `cert-tracker/store.test.js` (409 on a stale save, two log entries from
  two tabs both land), `cert-tracker/handlers.test.js` (every route refuses
  below `super_admin` and any agent key, `Cache-Control` on every answer,
  audit rows carry field names only), `cert-tracker/no-leak.test.js` (no
  public route, snapshot or export reads the container), and the route
  added to `functions/src/functions/route-inventory.test.js`. The existing
  `no-ids-in-logs.test.js` and `no-raw-error-leaks.test.js` cover the new
  files.
- **T2d: read live.** The `certification` block on `GET` for a record with
  `certificationId`. Test: `cert-tracker/live-certification.test.js` (fields
  read each time, nothing written, a missing record answers `null`).

### T3: the admin Page (website)

T3 is merged only after T2 is **deployed**, not just merged, because every
screen calls the new routes; until then the Page shows "The server for this
Page is not deployed yet" and nothing else.

- **T3a: nav, tabs and list.** The `adminNav.js` row, `tabs.js` joined in
  `adminTabs.js`, `?tracker=` in `LINK_PARAM_NAMES`, the Queue / Passed /
  Closed tabs, and `frontend/src/pages/admin/certTracker/trackerModel.js`
  (the browser's copy of the lists and the deadline sort). Tests:
  `trackerModel.test.js` (sort by nearest deadline, amber at 30 days, red at
  7), `lists-mirror.test.js` (the browser's lists equal the server's),
  `CertTrackerPage.test.jsx` (hidden below the owner's role, opens one record
  from `?tracker=`).
- **T3b: the editor.** The form with a copy button per field, the source
  pointer, the dates, the study plan and the log. Tests: `RecordForm.test.jsx`
  (copy buttons copy the field's value, a 409 shows the reload sentence, a
  voucher-shaped refusal shows the server's sentence), `StudyLog.test.jsx`
  (add and remove one entry).
- **T3c: Dashboard strip.** The box on the Dashboard. Test:
  `DashboardPage.test.jsx` gains cases for the strip (owner sees it, an
  editor does not, a server without the route leaves the Dashboard usable).

### T4: pass transition and reminders (server, then website)

- **T4a: pass action.** `POST cms/cert-tracker/{id}/pass`, the
  Certifications match and hidden create through the existing save code.
  Tests: `cert-tracker/pass.test.js` (creates a record with `display: false`;
  a renewal updates `issueDate` (and `expDate`, `renewalDate` when given) and
  leaves `display`; older records with a list-shaped issuer or `Code` match; two matches create
  nothing; a second pass is refused; a pass never sets `display: true`).
- **T4b: attention, Decision Center, Calendar, Telegram.** `attention.js`
  (`trackerAttention`), the Decision Center source, the Calendar collector
  in `OWNER_ONLY_SOURCES`, and the reminder-row provider. Tests:
  `cert-tracker/attention.test.js` (which items, which dates, the 30-day
  rule), `cert-tracker/collector.test.js` (one item per date, reads no
  source pointer or notes, owner only), `cert-tracker/reminder-rows.test.js`
  (rows titled with name and label only, a second sync changes nothing), and
  the existing mirror test of `PROVIDED_ROWS` and `ROW_KEEPERS`.
- **T4c: Pipeline hand-off and the dialog (website).** The `ORIGIN_PAGES` and
  `ORIGIN_RECORD_PATHS` entries, `RecordPipeline` on the editor, the
  `NO_NEXT_STEP` reason ("once a piece is live there is nothing left to do on
  the record"), the Mark as passed dialog with the Notion and Ambassador
  links, and the Second Brain capture link. Tests:
  `functions/src/lib/page-links/origin-ref.test.js` gains the new page (a
  missing record is refused, any agent key is refused), the existing
  `pageLinks.test.js` and `nextSteps.test.js` mirrors,
  `PassDialog.test.jsx` (button disabled while busy, optional steps can be
  unticked, links shown only when set), and `SecondBrainPage.test.jsx`
  (capture with title, tag and source opens a filled note and saves nothing
  by itself).

### T5: tests across the whole and the runbook

- **T5a: end to end.** `frontend/e2e/cert-tracker.spec.js`: create a made-up
  record, move it through holding → studying → scheduled, add a log entry,
  mark it passed, check a hidden Certifications record exists and nothing
  public changed.
- **T5b: runbook.** `docs/runbooks/cert-tracker.md`: how the owner enters a
  holding, where to write the source pointer, what the pass action does, and
  that voucher codes stay in the email or portal. Linked from `mkdocs.yml`
  and from this note. The `.claude/CLAUDE.md` section "How the admin Pages
  connect" gets the tracker added to its lists (`ORIGIN_PAGES`, Calendar,
  reminders, Decision Center), as that section's checklist line 10 asks.

## Decisions for the owner

Each has a recommendation. If no answer comes, T2 goes ahead on the
recommendation.

1. **Who can open the tracker.** Recommendation: the owner only
   (`super_admin`), like Session Catalog and Events. The alternative is
   editors too, as the request worded it.
2. **Where the records are kept.** Recommendation: a new `cert_tracker`
   container (needs one Terraform apply by the owner). The alternative is
   documents in `admin_config` like Events (no apply needed).
3. **Voucher codes in the site.** Recommendation: not in v1; keep only a
   pointer to the email or portal. Holding codes in the site would need a new
   kind of secret store (a Key Vault secret per voucher with a write-only box
   on the Page), which the Keys tab is not built for.
4. **A Notion read.** Recommendation: not in v1. Possible later with a Notion
   connection and its token, which is a new credential and goes down the
   credential checklist.
5. **"CRM" means the Ambassador page.** Recommendation: treat the Ambassador
   page as the CRM for this feature. If a CRM outside this site is meant, say
   which; the tracker would only offer copy-ready text for it.
6. **Evidence from a certification the website does not show.**
   Recommendation: allow it (the import already does), because passing is
   real whether or not the certification is displayed. The alternative is to
   offer the Ambassador link only once **Display** is ticked.
