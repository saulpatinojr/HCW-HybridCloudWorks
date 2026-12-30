# Session profiles: the official record of each talk

> **Status:** the server half is live (deployed December 2026). The screens
> described here go live with the website when their pull request merges. No
> server deploy is needed for them.

**Scope:** how you add a session profile, store its PDF, record where a talk
was submitted, make a new edition of a talk, and what to do when something is
refused. Why it is built this way is in the
[design note](../architecture/session-profiles.md).

**Who can use it:** the owner alone (the **super admin** role), the same as the
rest of the Session Catalog. No agent key can open it, and nothing in it is
shown on the public site.

## What it is

The [Session Catalog](https://hybridcloudworks.com/admin/session-catalog) is
your private list of talks. A **session profile** is the extra part of one talk
that turns it into its official record:

| Part | What it is |
|---|---|
| Year created | The year in a coloured box: 2025 red, 2026 green, 2027 yellow. Another year is grey until you choose its colour |
| Sheet version | The edition you name, such as `1.0` or `2.0`. It is not the "version" on the entry, which counts saves |
| Based on | The earlier talk this one is a new edition of |
| Pre-submission checklist | What to check before you send the talk to an event |
| Submission tracker | Where you sent it, when, and what came back |
| Sheet PDF | The finished sheet, one private file |

The title, the descriptions, the objectives and the rest of the talk's text
stay on the entry itself. They are never typed twice.

An entry without a profile works exactly as it always has.

## Add a profile

1. Open the [Session Catalog](https://hybridcloudworks.com/admin/session-catalog)
   and press the talk. Under it you see a box called **Session profile**.
2. Press **Add a profile**. (It says **Edit profile** when there is one.)
3. Fill in what you know. Every box may be left empty and filled in later.
4. Press **Save profile**. The form closes and the box shows what you saved. The
   entry's change log gets a new line that says `profile`.

**The checklist.** Tick an item when you have checked it. You can remove an
item, add one of your own, and press **Put back the standard items** to get
removed ones back. Three items also say **Checked by the page**: the page counts
the words of the two descriptions and the number of objectives. It takes "about
100 words" and "about 300 words" as a fifth more or less (80 to 120, and 240 to
360). It only tells you. It never ticks a box and never stops a save.

The six standard items are stand-ins until the owner gives the real list from
the sheet. They are in `PROFILE_CHECKLIST` in
`functions/src/lib/session-catalog/lists.js`, with the page's copy in
`catalogModel.js`.

## Store the sheet PDF

1. Open the talk and press **Edit profile** (or **Add a profile**).
2. Under the form, find **Sheet PDF** and press **Upload the PDF**.
3. Choose the file. It is stored at once; you do not press Save for it. You
   should see its name and size.

**Replace the PDF** swaps it for a newer file. Use that for a small correction
to the same edition. **Remove the PDF** asks first, then deletes it.
**Download sheet** is also on the talk itself, outside the form.

What you typed in the form above is kept while a file is stored, and still
needs **Save profile**.

### When an upload is refused

Nothing is changed by a refused upload. The sheet that was there stays.

| What it says | What to do |
|---|---|
| A session sheet must be a PDF | Save or export the sheet as a PDF, then choose that file |
| Its name says it is a PDF, but it is not one inside | The file was only renamed. Open it in the program that made it and export it as a PDF |
| It is too large | A sheet can be at most 10 MB. Export it again with smaller pictures |
| The file name holds a character that is not allowed | Rename the file with letters, digits, spaces and hyphens |
| This entry was changed somewhere else | Another tab saved this talk first. Copy anything you typed, press **Reload latest**, and try again |
| Session profiles are not available yet | The website is newer than the server. Run [the server deploy workflow](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml) on `main` and approve it, then open the talk again |

### Get back a PDF that was replaced or removed

The page cannot do it. The storage account keeps a deleted file for at least
seven days, so ask a session to restore it within that time. The files are in
the private `content` container (a folder of the site's file store), under
`session-catalog/` and the talk's catalog id. After that it may be gone for
good, so keep your own copy of each sheet.

## Record a submission

1. Open the talk, press **Edit profile**, and find **Submission tracker**.
2. Press **Add a submission**.
3. Type the vendor or event, pick the date you sent it, and choose the state:
    - **Planned**: not sent yet. This is the only one that may have no date.
    - **Submitted (waiting)**: sent, no answer yet.
    - **Approved** or **Not approved**: the answer came.
4. Press **Save profile**.

When the answer comes, open the same row and change only the state. The date
stays the day you sent it. The date cannot be in the future.

The list of talks shows the count beside each one, such as "1 approved, 2
waiting". This is about where you **sent** a talk. Where you **gave** it is the
**Given at** box, which reads the
[Events page](https://hybridcloudworks.com/admin/events).

## Make a new edition of a talk

A new edition is a new entry, so the old one keeps its own sheet and history.

1. If the earlier talk is not in the catalog, add it first with **New entry**
   and set its **Catalog status** to `retired`.
2. Press **New entry** and save the new edition.
3. Press **Add a profile** on it. Under **Based on**, pick the earlier talk. Give
   the new one its own year and version, such as `2.0`.
4. Press **Save profile**. The talk now shows **Based on** with a link to the
   earlier one, under the title it has today.

A talk cannot be based on itself, or go round in a circle. The server refuses
both and says so.

## Retire a talk, or delete it

**Retire** a talk that you no longer propose: press **Edit** and set **Catalog
status** to `retired`. Its later editions still link to it.

**Delete** removes the entry, its profile and its PDF, and this page cannot undo
it. Before it does, it lists the talks that are based on this one. They keep its
title, marked "no longer in the catalog", but the link opens nothing. If any are
listed, press **Cancel** and retire the talk instead. When the page says that it
could not check, press **Cancel** and try again.

## Where it lives

| Part | Where |
|---|---|
| The screens | `frontend/src/pages/admin/sessionCatalog/` (`ProfileView.jsx`, `ProfileForm.jsx`, `SheetBox.jsx`, `DeleteEntryModal.jsx`) |
| The year colours | `YEAR_COLORS` in `yearColors.js`, in the same folder: one line for each year |
| The profile | The `profile` part of the entry in the `session_catalog` container (the site's database) |
| The routes | `cms/session-catalog/{id}/profile` and `cms/session-catalog/{id}/sheet` (`functions/src/lib/session-catalog/`) |
| What keeps it private | `no-leak.test.js` in that folder, and `admin-access.test.js` for the agent keys |
