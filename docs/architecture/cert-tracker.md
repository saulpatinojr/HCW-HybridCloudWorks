# Certification Tracker: design note

**Status:** Design, with the owner's approvals of 2026-12-28 folded in.
This is task T1 of
[#2436](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2436).
**T2 (the server side) is built**, in `functions/src/lib/cert-tracker/`: the
storage, the record model, the routes and the deadlines answer. The owner's
Terraform apply created `cert_tracker` on 2026-12-30, and the server deploy of
the same day made the routes live. **T3 (the admin Page) is built**, in
`frontend/src/pages/admin/certTracker/` and `CertTrackerPage.jsx`: the nav
row, the five tabs, the editor, the Dashboard box and the calendar file. **The
Calendar and Telegram part of T4b is built** (`collector.js`, `attention.js`
and `reminder-rows.js` in `functions/src/lib/cert-tracker/`); section 2 says
where it differs from the first plan. **The server half of the rest of T4 is
built** too: the pass and fail routes (T4a), the Decision Center source (T4b)
and the Pipeline's entry for the tracker (T4c). **The website half of T4c and
T5 are built**: the two dialogs, the pieces box, the outline, the Second Brain
capture, the browser test and the runbook, which says how to use the page:
[Cert tracker](../runbooks/cert-tracker.md). **The last part of T4b is built
too:** the exam dates and vouchers from before this tracker (the "old list" on
Certifications, once its **Dates** tab) are moved here one by one, and nothing
new is saved there (see "Since this note" in point 1 below).

**The order matters: Terraform apply first, then the server deploy.** The new
server code adds `cert_tracker` to the nightly backup's list. If that code is
live while the container does not exist, the backup's job for it fails. The
other containers' files are still written, but the run never counts as
complete: it gets no manifest (the list a restore reads), and after two days
without a complete run the "no Cosmos export" alert mails. If a Sunday falls in
that gap, that week has no complete full backup. The tracker's own routes only
answer "not set up yet". So:

1. Merge the pull request.
2. Run the Terraform apply that creates the container.
3. Check that it exists. In PowerShell this prints the name `cert_tracker`:

   ```powershell
   az cosmosdb sql container show -a cosmos-site-prod-cus -g rg-db-site-prod-cus --subscription sub-app-site-prod-cus -d hcw -n cert_tracker -o json | ConvertFrom-Json | Select-Object name
   ```

4. Run [`deploy-functions.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml).

Applying first is harmless, because the older server does not know the
container. The deploy guards most of this order itself: it refuses to start
while a Terraform run is waiting for approval or still going
([`tfc-workspace-busy.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/tfc-workspace-busy.mjs)).
It cannot tell a run that was applied from one that was discarded or failed,
or see one that has not appeared yet, which is why step 3 looks for the
container.

**What the owner's review changed** (the owner's update on #2436, 2026-12-28).
Where the approvals differed from the first draft of this note, the approvals
won:

- **Vouchers are records of their own** inside a certification's record. A
  certification can hold several over time (one used on a failed attempt, a
  new one for the retake). Each says how it was obtained, where it can be
  found, when it expires and whether it is live, used or expired. The code
  itself is still never stored.
- **Deadlines are typed**, each kind with its own warning time. Two kinds are
  new: the **booking deadline** (a grant can be lost at booking time, weeks
  before its eligibility runs out) and the **portal check date** (for grants
  that only show in a vendor's portal, with no expiry to sort by). Grants that
  need a portal check get a view of their own, so they never sink to the
  bottom of a list sorted by date.
- **No prose study log.** The tracker keeps the day of the last study
  session, topic tags and short dated "sparks" (one line each) that link to
  notes in the Second Brain. Longer writing lives in the Second Brain.
- **Each exam attempt is kept**, and passing a certification that must be
  renewed starts a separate renewal record instead of reopening the passed
  one.
- **Hard deadlines can be saved as a calendar file** (`.ics`) in the first
  phase.
- Decisions 1, 3 and 4 at the end of this note are **decided**; 2, 5 and 6
  stand as recommended.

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
   *Since this note:* the calendar redesign turned the Renewals tab into
   **Dates**, and gave the owner a small place for exam dates and vouchers
   there (`functions/src/lib/cert-plans/`, one document each in
   `admin_config`, no code stored). It is a stopgap for this tracker. T2 moves
   those few records into the tracker's own, T4b's collector takes over their
   Calendar items, and the `cert-plans` folder, its routes and its forms go, so
   that no date is kept twice.
   *Exams, decided by the owner on 2026-12-30: "Move the exam details".* The
   tracker keeps an exam's hours, time zone and place too (`exam`, section 1).
   **Move it here** (`carry-over.js`, on the Queue tab) brings each booked exam
   over, and changes nothing on the Dates tab.
   *Vouchers, 2026-12-31.* They follow the same way (`carry-over-vouchers.js`),
   used and run-out ones too. The record keeps the ids it took over
   (`voucherPlanIds`), so a second press is refused, and which of its vouchers
   each became (`carriedVoucherIds`), so two old ones with the same name and
   last day both come over. Two tabs moving one voucher into two different
   records at the same moment can both succeed; it then shows on both. Text shaped like a voucher
   code is never copied: the page and the record's notes name the box it was
   in. The Dates tab is **Renewals** again. For the owner it also shows, read
   only, what is not in the tracker yet; an exam that is already over has
   nowhere to go and stays on that list. `cms/cert-plans` only answers a list
   now. **The old documents stay** in `admin_config`, unchanged and in the
   backup, as a safety copy; the code that reads them goes with them, if the
   owner ever wants them deleted.
2. **The "admin key store" cannot hold voucher codes.** The Keys tab
   ([Integrations → Keys](https://hybridcloudworks.com/admin/integrations?tab=keys))
   only lists secrets that code and Terraform already declare
   ([`secret-catalog.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/secret-catalog.js)
   says why: "the page cannot invent a new name"). Each voucher would need its
   own code change and Terraform change.
   *So:* in v1 **no voucher code is stored anywhere in the site.** The record
   keeps a pointer to where the code already is (the mailbox and folder, or
   the vendor portal), and the code stays there. Each voucher is a record of
   its own (see "Vouchers" below), but none of them has a field for the code.
   Storing codes in the site would be a new kind of secret store; the owner
   decided against it for v1 (decision 3 below).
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
| Notion Certification database | Catalog and archive: what certifications exist, targeting decisions, bounties, long-range notes, and the history of certifications already done | Stores the Notion page's link only. Never copies the catalog's fields (tier, bounty, targeting). Never writes to Notion in v1. The certifications already marked Done in Notion are **not** moved into the tracker. |
| HCW admin Certification Tracker (this feature) | Live personal tracking: holdings, vouchers, deadlines, scheduling, study sparks, pass transition | Owns these records. It is the **only** place live deadlines and renewals are kept (owner approval 2026-12-28). It starts with the live items and active renewals only, entered by the owner. |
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
The request asks for a new container, and the records grow over time (vouchers,
attempts, sparks and links), which suits a container of their own better than the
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

A record is one *cycle* for one certification: earning it, or one renewal of
it. Field names are the stored names. "Required" means a save without it is
refused.

| Field | Type | Meaning |
|---|---|---|
| `id` | `cert_tracker_<uuid>` | Made by the server, never by the browser (the Events rule). |
| `kind` | `earn` or `renewal`, required | `earn` is working toward a certification not yet held. `renewal` is a cycle to renew one already earned; it is made by the pass action (section 3) or by hand. |
| `name` | text, required, 200 max | The certification's name, e.g. "Example Cloud Associate". |
| `vendor` | text, 100 max | Who issues it, e.g. "Example Vendor". Spelled as the Certifications page spells its issuer, so the pass hand-off can match. |
| `examCode` | text, 40 max | e.g. `EX-100`. |
| `notionUrl` | `https://` link to `notion.so` or `notion.site`, optional | The matching row in the owner's Notion catalog. A link only; nothing from the row is copied. |
| `vouchers` | list, at most 20 | The grants held for this certification, one entry each (next table). A certification can hold several over time. |
| `dates` | object of typed calendar days (`YYYY-MM-DD`), each optional | The deadlines that belong to the certification rather than to one voucher: `courseAccessExpiry` and `examDate`. Also `retakeFrom` on a failed attempt (see `attempts`). See "Typed deadlines" below for the full list and where each kind is kept. |
| `exam` | object | When and where the exam is: `startTime` and `endTime` (`HH:MM`, 24-hour), `timeZone` (a name such as `America/Chicago`), `place` (text, 200 max), `onOutlook` (also send it to the owner's Outlook; off unless ticked) and the server-kept `planId`, the exam of the old list this record took over, with `earlierPlanIds`, the ones before a retake. Hours need an exam day. Kept as booked, never as an instant, so they stay right when the clocks change. A save that leaves `exam` out keeps it. |
| `voucherPlanIds` | list of text | Kept by the server and never answered: the vouchers of the old list this record took over. An id stays when the voucher is taken off the record, so it is not offered again. |
| `carriedVoucherIds` | list of text | Kept by the server and never answered: the vouchers of this record that a move brought or joined. A later move never joins one of these again. |
| `attempts` | list, at most 10 | One entry per exam sat: `{ id, examDate, result: 'passed' \| 'failed', retakeFrom (a day, failed only), voucherId (optional) }`. Added by the server when the owner records a result, never edited afterwards, so a failed attempt is never overwritten by the retake. |
| `status` | one of the statuses below, required | Where the current attempt is in the lifecycle. |
| `study` | object | `targetDate` (a day), `lastStudiedAt` (a day, set by the server when a spark is added, or by the owner), `domains` (topic tags, at most 20, each 60 max), `resources` (at most 50 links, each `{ label, url }`), `sparks` (short dated entries, see "Study sparks" below). No long text. |
| `contentHooks` | object of three booleans with optional notes | `blogDraft`, `socialPost`, `brainNotes`, each `{ done: boolean, note: text 500 max }`. These are the owner's ticks; the pieces themselves are listed live (see section 4). |
| `ambassadorProgramId` | text, optional | The id of a program on the Ambassador page this certification counts toward. A reference only. |
| `certificationId` | text, optional | The id of the Certifications record. On an `earn` record it is set only by the pass action; on a `renewal` record it is the record being renewed, and its `renewalDate` is read live from there (see "Typed deadlines"). |
| `previousId` | text, optional | On a `renewal` record, the tracker record whose pass created it. A link only. |
| `transition` | object | The state of the pass transition (section 3). |
| `notes` | text, 4000 max | The owner's free notes. Never shown anywhere but this Page. |
| `_etag`, `_createdAt`, `_updatedAt`, `version`, `changeLog` | server-kept | As in the Session Catalog: a save that changes something adds one to `version` and a change-log line naming the fields changed, never their values. |

### Vouchers

Owner addition of 2026-12-28. A voucher here means any grant that gives
access to an exam or a course: a voucher, a pre-approval in a vendor's
portal, a course registration, a renewal eligibility window, or a paid
booking. Each is one entry in the record's `vouchers` list, so it is saved
with the record under the same ETag (two tabs cannot each save a different
list), and it is tied to its certification by living inside it.

| Field | Type | Meaning |
|---|---|---|
| `id` | made by the server | So an attempt and a reminder row can name this voucher. |
| `label` | text, 100 max, optional | The owner's short name for it ("retake voucher"). |
| `obtainedVia` | one of `voucher`, `portal-preapproval`, `course-registration`, `renewal-eligibility`, `paid`, required | How it was obtained. |
| `source` | object, required | Where it can be found again (next table). |
| `bookingDeadline` | a day, optional | The last day an exam can be *booked* with it. Often weeks before `expires`. |
| `expires` | a day, optional | The last day it can be used (the eligibility expiry). |
| `portalCheckDate` | a day | The next day to look in the vendor's portal. **Required on a live voucher that has neither `bookingDeadline` nor `expires`**; the form fills in a day 14 days ahead, which the owner can change. |
| `portalCheckedAt` | a day, server-kept | When the owner last pressed **Checked today** on it. |
| `status` | `live`, `used` or `expired`, required | `used` is set by the pass or fail action when the attempt names this voucher, or by hand. `expired` is set by hand, and is offered (not set) on the Page once `expires` has passed. |

**`source`, the pointer to where the voucher lives:**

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
save is refused when a voucher's `label`, `hint` or `folder`, or a study
spark, contains a run of twelve or more letters and digits with no spaces
(the usual shape of a voucher code), with the message "This looks like a
voucher code. Codes stay in the email or portal; write where to find it
instead." The owner can reword and save. *As built,* the run must also hold a
digit, so ordinary long words pass, and the portal link's path is checked the
same way. The record's other text and links (name, vendor, exam code, notes,
mailbox, portal, topic tags, content-tick notes, study resources, the Notion
link) are checked too, but a link there is refused only where a redemption
link carries its code (`?code=`, `/redeem/…`), because a Notion page or a
course video has a long id of its own. Ids of records on other Pages are not
checked.

The owner's update on #2436 also says that a *live* code, when one exists,
would go in the admin secret store with the voucher holding only a reference
to it. The Keys tab cannot hold such codes today (point 2 above), so v1 keeps
the pointer only (decision 3, decided). A `secretRef` field would be added
only if the owner later asks for that store.

### Typed deadlines

Every date the owner must act on is one of six kinds, from one list in
`lists.js` (`DEADLINE_KINDS`). Each kind has its own label, its own warning
time (how many days before the date it starts showing on the Dashboard, the
"waiting on you" list and Telegram) and its own place where it is kept. The
warning times are proposals; they are one number each in that list.

| Kind | Label on screen | Kept on | Warns from |
|---|---|---|---|
| `bookingDeadline` | "Book by" | each voucher | 21 days before |
| `eligibilityExpiry` | "Voucher expires" | each voucher (`expires`) | 30 days before |
| `courseAccessExpiry` | "Course access ends" | the record (`dates`) | 30 days before |
| `examDate` | "Exam" | the record (`dates`) | 7 days before |
| `renewalDue` | "Renewal due" | read live from the linked Certifications record's `renewalDate`, on a `renewal` record; never stored in the tracker | 60 days before |
| `portalCheckDate` | "Check the portal" | each voucher | on the day |

Only `live` vouchers count; a `used` or `expired` voucher raises nothing.
The certification's own expiry and renewal dates after a pass are the
Certifications record's `expDate` and `renewalDate`, not a copy here ("A
record is kept once", in `.claude/CLAUDE.md`).

**Portal checks are kept apart from dated deadlines.** A portal check is not
a deadline that something expires on; it is a reminder to go and look. So it
is never mixed into the date-sorted queue, where a grant with no expiry would
sink to the bottom. It has its own tab ("Portal checks", section 2) and its
own line on the Dashboard box.

### Study sparks

Owner approval of 2026-12-28: no prose study log in the tracker. A **spark**
is a short dated entry that *is* the thought, and the long form goes to the
Second Brain.

`{ id, day, text (280 max), brainNoteRef (optional), minutes (optional whole
number) }`. At most 500 sparks; a save that would pass the limit is refused
and says so (the oldest is never dropped silently). Adding a spark sets
`study.lastStudiedAt` to its day when that is later. `brainNoteRef` is the id
of a Second Brain note, kept as a reference and opened with a link; the
note's text is never copied into the tracker.

### Status lifecycle

Statuses are a fixed list in a `lists.js` file that imports nothing, so the
browser's copy can be held to it by a test (the Session Catalog pattern).
The status describes the *current attempt*; every attempt's result stays in
`attempts`.

```text
holding ──► studying ──► scheduled ──► passed          (record closes; a renewal record may be started)
   │            │             │
   │            │             └──► failed ──► studying / scheduled   (a new attempt, same record)
   │            │                     │
   └────────────┴─────────────────────┴──► expired-unused   (access ran out before an exam)
```

| Status | Meaning | Allowed next |
|---|---|---|
| `holding` | Access is held, studying not started | `studying`, `scheduled`, `expired-unused` |
| `studying` | Working through the material | `scheduled`, `expired-unused` |
| `scheduled` | An exam date is booked (`dates.examDate` required) | `passed`, `failed`, `studying` (rescheduled) |
| `passed` | Passed. Set only by the pass action, never by an ordinary save; the action adds the attempt | none |
| `failed` | Did not pass. Set only by the **Record a fail** action, which adds the attempt with its `retakeFrom` day | `studying`, `scheduled` (the retake is a new attempt on the same record), `expired-unused` |
| `expired-unused` | Every voucher ran out unused | `holding` (a new voucher for the same certification) |

The server checks each change against this table and refuses others with a
sentence that names the allowed next steps.

**Renewals are records of their own.** The first draft of this note had a
`renewal-due` status on the same record. The owner approved the other shape:
passing a certification that must be renewed starts a **separate** `renewal`
record, linked to the passed one (`previousId`) and to the Certifications
record (`certificationId`), instead of reopening the passed record. The
renewal record goes through the same lifecycle, holds its own vouchers (a
renewal eligibility window, say), and its `renewalDue` deadline is read live
from the Certifications record. When a renewal is passed, the pass action
updates that same Certifications record (section 3).

## 2. The Page, its routes and roles

### Roles

**Decided (owner approval 2026-12-28): owner only (`super_admin`) for every
route, reads included,** like Session Catalog and Events. These are personal
records: what the owner holds, where their vouchers are, how their studying
is going. No agent key can reach any route (no row in
[`agent-content/admin-access.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/agent-content/admin-access.js)),
so an agent key can neither read nor write a tracker record. That is the
"Personal Events posture" the issue asks for. Editors see only what the
tracker hands on: a draft in the Pipeline, or the hidden Certifications
record once the owner chooses to work on it there. The role is one constant,
`TRACKER_ROLE` in `lists.js`.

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
- **Tabs** (a `tabs.js` given to `HubTabs`):
  - **Queue** (default): records in `holding`, `studying`, `scheduled` and
    `failed`, of both kinds, sorted by the nearest dated deadline (the
    earliest of the typed deadlines in section 1, except the portal check,
    that is today or later). Each row shows the deadline's label and the days
    remaining, and turns amber once inside that kind's warning time and red
    at 7 days or less. A record with no dated deadline sorts after the dated
    ones and says "No date: see Portal checks" when it has a portal check.
  - **Portal checks:** every live voucher with a `portalCheckDate`, across all
    records, oldest check first, with the portal's name and link and a
    **Checked today** button. The button records today in `portalCheckedAt`
    and moves `portalCheckDate` on by 14 days (the owner can pick another
    day). A voucher whose check day has come is counted on the Dashboard box
    on its own line, so a grant with no expiry never sinks out of sight.
  - **Vouchers:** every voucher across all records in one list, filterable by
    status (live, used, expired), showing its certification, how it was
    obtained, where it is (the source pointer), its booking deadline and
    expiry. A row opens its record at that voucher. It is a view over the
    records, not a second store.
  - **Passed:** records in `passed`, each with a link to its Certifications
    record (`certificationHref`), the renewal date read live from that
    record, and a link to its `renewal` record when one was started.
  - **Closed:** `expired-unused`, kept for the record.
- **Save deadlines to a calendar.** A **Download calendar file** button on the
  Queue tab saves an `.ics` file of the hard deadlines (every typed deadline
  except the portal check) to the owner's own disk. It reuses the Calendar
  Alerts panel's builder,
  [`calendarAlertsIcs.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/lib/calendarAlertsIcs.js)
  (`buildIcs`, `downloadIcs`), which is built in the browser and has no
  address anyone could fetch it from. Its calendar name and the domain in
  each event's id are fixed today, so T3 gives `buildIcs` an option for both
  instead of copying the file. Each event carries the certification's name,
  the deadline's label and a link back to the record; never the source
  pointer or notes. This is the approved Phase 1 export; a feed that a
  calendar app subscribes to would be a public address and is not planned.
- **The editor:** a form like the Session Catalog's, with a copy button beside
  each field (exam code, portal link, folder, hint), using the Session
  Catalog's copy helper
  ([`sessionCatalog/copy.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/sessionCatalog/copy.js)).
  Vouchers are a list of small cards in the form, each with its own source
  pointer and dates and an **Add voucher** button. Attempts are shown
  read-only under the status. Study sparks are a list under the form with a
  one-line "Add a spark" box that saves one at a time (section 4).

### Routes

All on the API host, registered with `httpRouteByMethod` in a new
`functions/src/functions/cert-tracker-http.js`, semantics in
`functions/src/lib/cert-tracker/`. Every answer says
`Cache-Control: private, no-store`.

| Route | What it does |
|---|---|
| `GET cms/cert-tracker` | One page of records (`?status=`, `?kind=`, `?limit=`, `?continuationToken=`), nearest deadline first. |
| `POST cms/cert-tracker` | Create a record `{ fields }`. |
| `GET cms/cert-tracker/{id}` | One record, with the live Certifications fields when `certificationId` is set (see "Read live" below). |
| `PUT cms/cert-tracker/{id}` | Save `{ fields, etag }`, vouchers included. It replaces every editable field: one left out is cleared, except `kind` and `status`, and a save without the `vouchers` list is refused (an empty list removes them). Refused with 409 if the record changed since it was read (the Events rule). `status: passed` and `status: failed`, and any change to `attempts`, are refused here. |
| `DELETE cms/cert-tracker/{id}` | Remove `{ etag }`. Does not touch the Certifications record or any draft. |
| `POST cms/cert-tracker/{id}/sparks` | Add one study spark. Read, change, write under the ETag, retried on a lost race (the Events trip-item rule), so two tabs both land. |
| `DELETE cms/cert-tracker/{id}/sparks/{sparkId}` | Remove one spark, the same way. |
| `PUT cms/cert-tracker/{id}/sparks/{sparkId}` | Keep the id of the Second Brain note a spark was written up in, `{ brainNoteRef }`. Added while building T4c: section 4 keeps that id on the spark once the note is saved, and no route could write it on a spark already there. Nothing else of the spark can change. |
| `POST cms/cert-tracker/{id}/vouchers/{voucherId}/checked` | **Checked today** on a portal check, the same read-change-write way. |
| `GET cms/cert-tracker/deadlines` | The next dated deadlines across all open records, for the Dashboard box (at most 10, plus a count of those inside their warning time), and, separately, the count of portal checks due. |
| `POST cms/cert-tracker/{id}/fail` | Record a fail: adds the attempt with its `retakeFrom` day, marks the attempt's voucher `used`, sets `failed`. |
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
owner must act on by a date. Each typed deadline starts showing at its own
warning time (the table in section 1).

- **Dashboard box.** A small box on the
  [Dashboard](https://hybridcloudworks.com/admin), drawn only for the owner's
  role, from `GET cms/cert-tracker/deadlines`: the next three dated deadlines
  with their label ("Book by", "Voucher expires", "Exam") and days remaining,
  amber once inside their warning time, and below them one line "Portal
  checks due: 2" when any are due. Each line links to the record with
  `?tracker=`, and the portal line to the Portal checks tab.
- **Decision Center ("waiting on you", built).** A source in `OTHER_SOURCES`
  ([`decision-center/sources.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/decision-center/sources.js))
  listing live vouchers whose booking deadline or expiry is inside its
  warning time while the record is still `holding` or `studying` (so a
  voucher about to be lost unused is not missed), and portal checks that are
  due. *As built* (`decision-source.js`): a `failed` record counts too, because
  a voucher bought for the retake can be lost the same way; a portal check is
  listed whatever the status; and the source is `ownerOnly`, so nobody below
  the owner's role is even told it exists.
- **Calendar (built).** A collector `cert-tracker` in `COLLECTORS`
  ([`calendar/collectors.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/calendar/collectors.js),
  [`calendar.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/calendar.js)),
  listed in `OWNER_ONLY_SOURCES` like Events. *As built,* it uses the kinds
  the old list already has, `exam` for an exam and `voucher` for every other
  date, so an exam looks and filters the same wherever it is kept. An exam
  with its hours is at them, in its own time zone, and it stays once passed.
  An exam and a voucher's last day that the old list also has, on the same day
  and for the same certification, show once, from the old list
  (`same-date.js`), until it is moved: from then on it shows from the
  tracker. A moved exam keeps the id it had, so Outlook changes its entry and
  does not cancel it. Archiving the record takes its exam off the Calendar; deleting it
  brings the old list's copy back. The dates stay in HCW, because Outlook
  also invites the work address to an exam; the one exception is an exam with
  `onOutlook` ticked. One item per typed date, with
  its label. `renewalDue` is left out, because the Calendar already shows
  the Certifications record's renewal date (`collectCertifications`) and a
  second item would be a duplicate. It reads only the name, the labels and
  the dates, never the source pointer or notes.
- **Telegram (built).** A reminder-row provider in `REMINDER_PROVIDERS` and
  `PROVIDED_ROWS` (prefix `cert-tracker-`, `agentSection: null` so no agent
  key ever sees the rows, `ownDashboardSource: true` because the Dashboard box
  lists the same dates), built on `syncProvidedRows`. *As built:*
  - **One row for each date,** not only a record's nearest one. With the
    nearest alone, an exam the day after a voucher runs out would first be
    said on the morning of the exam.
  - A date is said twice: once when its warning time starts (the table in
    section 1) and once on the day. The daily check runs at 13:00 UTC, which
    is 7 or 8 in the morning Central. A date that has passed is dropped, never
    called overdue. A portal check is said on its day and then weekly until
    **Checked today** is pressed.
  - "Book by" goes once the record is `scheduled`, because the exam is booked.
  - A row is titled with the deadline's label and the certification's name
    only, and links to the record.
  - `ownerOnly: true`: the reminders sheet and the alert log are open to
    editors, so both leave the tracker's rows out for anyone below the owner's
    role.
  - An exam with its hours is titled with them, on the test center's clock and
    then on the owner's when they differ ("Exam, Feb 11, 9:00 AM PST (11:00 AM
    CST): …"), and its notes say where it is. When it starts before that
    morning's check, or less than an hour after it, the last message comes the
    day before. A changed hour is said again, and such an
    exam is never called due or overdue: its title has its own day.
  - At most 30 rows, the soonest first.

The dates and their warning times are worked out in one place
(`recordDeadlines` in `deadlines.js`, reading `DEADLINE_KINDS`), which the
Dashboard box, the Calendar and the reminder rows all use, so they cannot
disagree. What is worth reminding of is one pure function on top of it
(`trackerAttention`), the Ambassador pattern (`ambassadorAttention`), and the
Decision Center source is to read the same one.

## 3. The pass transition

One button on a `scheduled` record of either kind: **Mark as passed**. It
opens a small dialog that asks for the pass date and which voucher was used
(if any), and shows, as ticked boxes, what will happen. The owner can untick
the optional steps.

1. **Mark the record passed.** The server adds the attempt
   (`{ examDate, result: 'passed', voucherId }`), marks that voucher `used`
   and sets `status: passed`. Always done. Earlier attempts, a fail among
   them, stay as they were.
2. **Create or update the Certifications entry, hidden.** On a `renewal`
   record this is the Certifications record it already links to
   (`certificationId`). On an `earn` record the server looks for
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
   - One found, or a `renewal` record: it updates `issueDate`, and `expDate`
     and `renewalDate` when the owner fills them in the dialog (a renewal
     usually moves both). It never changes `display`.
   - More than one found: it creates nothing and asks the owner to pick
     which, in the dialog.
   The write goes through the Certifications page's own save code
   ([`admin-crud/certifications.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/admin-crud/certifications.js)
   and its rules), not a second copy of it. The tracker stores the record's
   id in `certificationId`. Making the certification public stays the
   owner's tick of **Display** on the Certifications page, then **Update Cert
   Catalog**, exactly as today.
3. **Start the renewal record.** Ticked when the Certifications record has a
   `renewalDate` (read live, or just given in the dialog). The server creates
   a new `renewal` record with the same name, vendor and exam code, status
   `holding`, no vouchers yet, `previousId` set to this record and
   `certificationId` to the Certifications record. Its "Renewal due"
   deadline is read live from that record from then on. The passed record is
   left closed; it is never reopened for the renewal. Its id is a fixed one
   worked out from the passed record's id, so a second press finds the first
   result instead of making a second renewal record.
4. **Suggest the Notion change.** If `notionUrl` is set, the dialog's last
   screen says "In Notion, move this row to Done" with the link. Nothing is
   written to Notion. The record notes that the suggestion was shown
   (`transition.notionSuggestedAt`), so it is not shown again.
5. **Offer the Ambassador evidence.** If `ambassadorProgramId` is set, the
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
6. **Offer the "how I passed" draft.** A **Draft a piece** button (section 4)
   that starts a draft in the Pipeline. Never published.

*As built (the server, `pass.js`, `pass-certification.js`, `results.js`):*

- **The order of the writes** is the Certifications entry, then the renewal
  record, then the tracker record. A passed record cannot be passed again, so
  it is written last: a press that is cut short can simply be made again.
- **The match** needs both a vendor and an exam code on the record. A record
  with neither, or only one, matches nothing and gets a new hidden entry. The
  new entry's id is worked out from the tracker record's id, so a second try
  finds it even when nothing can be matched.
- **The exam day** cannot be after today, and it becomes the record's
  `dates.examDate`, so the record says when it was sat. The Calendar shows
  open records only, so a passed exam leaves it.
- **A renewal record is started** only when the entry has a renewal day after
  the exam day. When the record passed is itself a renewal, only a new day
  given in the dialog counts: the entry still carries the one just renewed,
  and a record for that would be wrong from the start. It is not
  started when the Certifications step is unticked.
- **An entry that ran out before the exam day** is refused with a sentence
  that asks for its new expiry day.
- **The two offers** (Notion and Ambassador) are stamped when the pass is
  saved, because the dialog's last screen follows at once.

`transition` holds `{ passedAt, certificationAction: 'created' | 'updated' |
'skipped', renewalId, notionSuggestedAt, ambassadorOfferedAt }`.

**It cannot happen twice by accident.** The button is disabled while the
request is out. The server checks the record's ETag and refuses a second
pass on a record already `passed`; it re-checks the match in step 2 so a
second try finds the record the first one made, rather than making another;
and the renewal record in step 3 has a fixed id, for the same reason.

**A fail** is the smaller **Record a fail** button beside it: it asks for the
exam date, the voucher used and the first day a retake is allowed
(`retakeFrom`, which may be left empty), adds the attempt, marks the voucher
`used` and sets `failed`. The retake is then a new attempt on the same record, usually with a
new voucher added to its list.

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
register row, reminder, and so on). The owner decided against it for v1
(decision 4, decided); each record takes an optional pasted Notion page link
instead.

**If a Notion read is ever added**, the owner's condition of 2026-12-28
applies: it reads a strict allowlist of fields (named in code, one list) and
never fetches the Voucher or Notes columns, so a code that sits in Notion can
never reach the site through it.

## 4. Study-to-content hooks

The tracker makes content easy to start, and keeps none of it. Owner
approval of 2026-12-28: **writing lives in the Second Brain; the tracker
stores links.** The tracker keeps `study.lastStudiedAt`, the topic tags
(`study.domains`) and short dated sparks, and nothing longer.

- **Add a spark (the "exit ticket").** At the end of a study session the owner
  types one line on the record (at most 280 characters: the thing worth
  remembering) and presses **Add**. It is saved as a dated spark, and
  `lastStudiedAt` moves to that day. A spark that *is* the thought is fine
  to keep here; anything longer goes to the Second Brain, and the box says
  so.
- **Capture in the Second Brain (private).** Beside each spark, and on its
  own on the record, a button opens the
  [Second Brain](https://hybridcloudworks.com/admin/second-brain)'s capture
  with a title ("Study note: Example Cloud Associate"), the tag
  `cert/<examCode>` and the record's topic tags, the spark's line as the
  first line of the note, and the tracker record's link as the note's
  source. The owner writes and saves the note in the Second Brain, through
  its own route, under its own rules. Once saved, the note's id is kept on
  the spark (`brainNoteRef`) as a link; its text is never copied back. The
  Second Brain's admission rules do not change: the tracker is not added to
  its list of indexed sources, and nothing is saved without the owner
  pressing save. T3 needs a small change on the Second Brain page: today its
  `?capture=` link opens a capture of one piece of content by id
  ([`SecondBrainPage.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/SecondBrainPage.jsx));
  it gains a way to open an empty note with a title, tags, a first line and
  a source link filled in, and to hand the saved note's id back. *As built*
  (`frontend/src/lib/brainCapture.js`, `brain/useCapture.js`): the link is
  `?capture=new`, and the text travels in the router's state, never in the
  address, so no spark shows in the browser's list of visited pages. After the save the
  Second Brain page sends the note's id to the spark by itself, through one
  small route added for it (`PUT .../sparks/{sparkId}`, section 2). When that
  fails, the page says so and the next save of the note tries again.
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
  publish or schedule. Promoting study material to a draft is always this
  separate, deliberate press; a spark never becomes a draft by itself. The
  drafts are listed live from their `originRef`, so the tracker stores no
  link to them.
- **"How I passed" skeleton.** On a pass, **Draft a piece** fills the draft
  with an outline built from the record: the exam code, the topic tags, the
  study resources' labels, and the sparks' dates and minutes (not their
  text, which may hold private notes). Its first line is a reminder of the
  exam's confidentiality agreement: "Do not share exam questions or answers;
  describe how you prepared, not what was asked." Every post-exam template
  carries that line. The owner writes the rest.
- **The three ticks** (`contentHooks`) stay the owner's own notes. They are
  not ticked automatically, because "a draft exists" is already shown by the
  pieces list, and a tick that changed by itself would be a second copy of
  that state.

## 5. Guardrails, in one place

- Placeholder data only in code, fixtures and tests ("Example Cloud
  Associate", `EX-100`, "Example Vendor", `program-example`). Real records are
  entered by the owner on the Page after it ships: the live items and active
  renewals only. The certifications already marked Done in Notion are not
  migrated, and no import from Notion is built.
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

**How the steps fit the approved phases.** The owner approved a phased shape
on #2436 (2026-12-28). The tasks below map onto it like this:

| Phase | What it is | Where it is built |
|---|---|---|
| Phase 0: hygiene | Make sure no live voucher code sits anywhere it should not before real records are entered. The owner reports that the two codes in Notion's Voucher field are expired, so nothing is urgent. | No code. The T5b runbook says where codes stay. |
| Phase 1: deadline MVP | Records, vouchers, typed deadlines, the Portal checks view, the Dashboard box and the `.ics` file | T2 and T3 |
| Phase 2: alerts, pass transition, content bridge | Decision Center, Calendar and Telegram reminders, the pass and fail actions, the renewal record, the Pipeline and Second Brain hand-offs | T4 and T5 |
| Phase 3: intake and integrations | Reading grants from email (folder-agnostic, keeping no message body), and any Notion read | **Not in this plan.** Only after 30 or more days of real use of Phase 1, and each is an owner decision first. |

### T2: data layer and API (server only)

- **T2a: storage.** `cert_tracker` in `infra/cosmos-containers.json`, the two
  backup lists and the migration manifest. Tests: the existing
  `functions/src/lib/backup/cosmos-export.test.js` count goes up by one;
  `terraform validate` and the plan check. The owner runs the apply.
- **T2b: model and lists.** `functions/src/lib/cert-tracker/lists.js`
  (statuses, `kind`, `obtainedVia`, `source.kind`, voucher statuses,
  `DEADLINE_KINDS` with each kind's label and warning time, `TRACKER_ROLE`,
  the transitions table) and `fields.js` (cleaning every field, vouchers and
  sparks included, refusing unknown ones and the voucher-shaped text).
  Tests: `cert-tracker/fields.test.js` (every field's limit, unknown field
  refused, no field for a code anywhere, a voucher-shaped run refused in a
  voucher's label, hint and folder and in a spark, dates as calendar days, a
  live voucher with no booking deadline and no expiry refused without a
  portal check date, at most 20 vouchers, sparks at most 280 characters),
  `cert-tracker/lifecycle.test.js` (each allowed change passes, each other
  one is refused, `passed` and `failed` and any change to `attempts` refused
  on save).
- **T2c: store and routes.** `store.js` (create, replace under ETag, the
  spark and portal-check read-change-write with retries, paged list) and
  `handlers.js`, registered in `functions/src/functions/cert-tracker-http.js`.
  Tests: `cert-tracker/store.test.js` (409 on a stale save, two sparks from
  two tabs both land, a spark moves `lastStudiedAt` forward and never back,
  **Checked today** moves the check date on by 14 days),
  `cert-tracker/handlers.test.js` (every route refuses below `super_admin`
  and any agent key, `Cache-Control` on every answer, audit rows carry field
  names only), `cert-tracker/no-leak.test.js` (no public route, snapshot or
  export reads the container), and the route added to
  `functions/src/functions/route-inventory.test.js`. The existing
  `no-ids-in-logs.test.js` and `no-raw-error-leaks.test.js` cover the new
  files.
- **T2d: read live and the deadlines answer.** The `certification` block on
  `GET` for a record with `certificationId`, and `GET
  cms/cert-tracker/deadlines`. Tests:
  `cert-tracker/live-certification.test.js` (fields read each time, nothing
  written, a missing record answers `null`), `cert-tracker/deadlines.test.js`
  (each kind warns at its own time, a used or expired voucher raises nothing,
  portal checks are counted apart and never sorted among dated deadlines,
  `renewalDue` read from the Certifications record).

### T3: the admin Page (website)

T3 is merged only after T2 is **deployed**, not just merged, because every
screen calls the new routes; until then the Page shows "The server for this
Page is not deployed yet" and nothing else.

- **T3a: nav, tabs and lists.** The `adminNav.js` row, `tabs.js` given to
  `HubTabs`, `?tracker=` in `LINK_PARAM_NAMES`, the Queue, Portal
  checks, Vouchers, Passed and Closed tabs, and
  `frontend/src/pages/admin/certTracker/trackerModel.js` (the browser's copy
  of the lists, the deadline sort and the portal-check list). Tests:
  `trackerModel.test.js` (sort by nearest dated deadline, amber inside each
  kind's warning time, red at 7, a record with only a portal check never
  sorted among dated ones, the Vouchers view filters by status),
  `lists-mirror.test.js` (the browser's lists, `DEADLINE_KINDS` included,
  equal the server's), `CertTrackerPage.test.jsx` (hidden below the owner's
  role, opens one record from `?tracker=`).
- **T3b: the editor.** The form with a copy button per field, the voucher
  cards with their source pointers and dates, the record's dates, the
  attempts shown read-only, the study plan and the sparks. Tests:
  `RecordForm.test.jsx` (copy buttons copy the field's value, a 409 shows the
  reload sentence, a voucher-shaped refusal shows the server's sentence, a
  new voucher with no dates gets a portal check day 14 days ahead),
  `StudySparks.test.jsx` (add and remove one spark, the 280-character
  limit, the box says long writing goes to the Second Brain),
  `PortalChecks.test.jsx` (**Checked today** disabled while busy, the row
  moves on).
- **T3c: Dashboard box and the calendar file.** The box on the Dashboard,
  and the **Download calendar file** button, with `buildIcs` given an option
  for its calendar name and event id domain. Tests:
  `DashboardPage.test.jsx` gains cases for the box (owner sees it, an editor
  does not, the portal-checks line, a server without the route leaves the
  Dashboard usable); `calendarAlertsIcs.test.js` gains the new option (the
  Calendar Alerts file is unchanged without it); `trackerIcs.test.js` (one
  event per hard deadline, no portal checks, no source pointer or notes in
  any event).

### T4: pass transition and reminders (server, then website)

- **T4a: pass and fail actions.** `POST cms/cert-tracker/{id}/pass` and
  `.../fail`, the Certifications match and hidden create through the
  existing save code, and the renewal record. Tests:
  `cert-tracker/pass.test.js` (adds the attempt and marks its voucher used;
  creates a record with `display: false`; a renewal record updates its own
  Certifications record's `issueDate` (and `expDate`, `renewalDate` when
  given) and leaves `display`; older records with a list-shaped issuer or
  `Code` match; two matches create nothing; a second pass is refused; a
  pass never sets `display: true`; a renewal record is created once with a
  fixed id and the passed record stays closed), `cert-tracker/fail.test.js`
  (adds the attempt with `retakeFrom`, a retake keeps the earlier attempt).
- **T4b: attention, Decision Center, Calendar, Telegram.** `attention.js`
  (`trackerAttention`), the Decision Center source, the Calendar collector
  in `OWNER_ONLY_SOURCES`, and the reminder-row provider. Tests:
  `cert-tracker/attention.test.js` (which items, each kind's warning time,
  booking deadlines before expiry, portal checks as their own items),
  `cert-tracker/collector.test.js` (one item per typed date, no
  `renewalDue` item, reads no source pointer or notes, owner only),
  `cert-tracker/reminder-rows.test.js` (rows titled with name and label
  only, a second sync changes nothing), and the existing mirror test of
  `PROVIDED_ROWS` and `ROW_KEEPERS`.
- **T4c: Pipeline hand-off and the dialogs (website).** The `ORIGIN_PAGES`
  and `ORIGIN_RECORD_PATHS` entries, `RecordPipeline` on the editor, the
  `NO_NEXT_STEP` reason ("once a piece is live there is nothing left to do on
  the record"), the Mark as passed and Record a fail dialogs with the
  Notion and Ambassador links, the "how I passed" outline with its
  confidentiality line, and the Second Brain capture link. Tests:
  `functions/src/lib/page-links/origin-ref.test.js` gains the new page (a
  missing record is refused, any agent key is refused), the existing
  `pageLinks.test.js` and `nextSteps.test.js` mirrors,
  `PassDialog.test.jsx` (button disabled while busy, optional steps can be
  unticked, links shown only when set, the outline starts with the
  confidentiality line and holds no spark text), and
  `SecondBrainPage.test.jsx` (capture with title, tags, first line and
  source opens a filled note, saves nothing by itself, and hands back the
  saved note's id).

### T5: tests across the whole and the runbook

- **T5a: end to end.** `frontend/e2e/cert-tracker.spec.js`: create a made-up
  record with a made-up voucher, move it through holding → studying →
  scheduled, add a spark, record a fail, add a second voucher, mark it
  passed, check a hidden Certifications record and a renewal record exist
  and nothing public changed.
- **T5b: runbook.** `docs/runbooks/cert-tracker.md`: how the owner enters a
  certification and its vouchers, where to write the source pointer, what
  the Portal checks tab is for, that a spark is one line and **the long form
  goes to the Second Brain**, what the pass and fail actions do, and that
  voucher codes stay in the email or portal. Linked from `mkdocs.yml` and
  from this note. The `.claude/CLAUDE.md` section "How the admin Pages
  connect" gets the tracker added to its lists (`ORIGIN_PAGES`, Calendar,
  reminders, Decision Center), as that section's checklist line 10 asks.

## Decisions for the owner

Decisions 1, 3 and 4 were decided by the owner on #2436 on 2026-12-28. The
others have a recommendation; if no answer comes, T2 goes ahead on it.

1. **Who can open the tracker. Decided: the owner only** (`super_admin`),
   like Session Catalog and Events. Editors see only what the tracker hands
   on (a draft in the Pipeline, a Certifications record).
2. **Where the records are kept.** Recommendation: a new `cert_tracker`
   container (needs one Terraform apply by the owner). The alternative is
   documents in `admin_config` like Events (no apply needed).
3. **Voucher codes in the site. Decided: not in v1;** each voucher keeps only
   a pointer to the email or portal. Holding codes in the site would need a
   new kind of secret store (a Key Vault secret per voucher with a
   write-only box on the Page), which the Keys tab is not built for.
4. **A Notion read. Decided: not in v1;** each record takes a pasted Notion
   page link. A later read needs a Notion connection and its token (a new
   credential, down the credential checklist) and must read a strict field
   allowlist that never fetches the Voucher or Notes columns.
5. **"CRM" means the Ambassador page.** Recommendation: treat the Ambassador
   page as the CRM for this feature. If a CRM outside this site is meant, say
   which; the tracker would only offer copy-ready text for it.
6. **Evidence from a certification the website does not show.**
   Recommendation: allow it (the import already does), because passing is
   real whether or not the certification is displayed. The alternative is to
   offer the Ambassador link only once **Display** is ticked.
