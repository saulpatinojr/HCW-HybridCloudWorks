# Bee in the Second Brain

**Scope:** connecting the owner's Bee, choosing what stays out, turning the
collector on and off, and what to do when it stops. The decision behind it is
[ADR 0058](../decisions/0058-bee-in-the-second-brain.md).

## What you see

- **[Creative → Bee](https://hybridcloudworks.com/admin/bee)** in the Admin
  menu: the hold words, how the last run went, **Collect now**, the
  conversations that wait for you, and the voice notes a hold word stopped. The
  **Bee** button inside Second Brain shows the same.
- **Second Brain → Inbox**: each new voice note, tagged `bee` and `voice-note`.
  A conversation you keep lands there too, tagged `bee` and `conversation`.
- **[The Bee card on Integrations](https://hybridcloudworks.com/admin/integrations?tab=services&group=content)**,
  with a **Test**, and Bee on the Health page.

## Connect it, once

1. Merge the change, approve the server deploy, then confirm the Terraform run.
   In that order: the Terraform run tells the overdue-timer alert to expect
   `collectBeeNotes`, and the alert would fire until the server has it.
2. Make a token. On a computer where Bee's command-line tool works, in
   PowerShell:

   ```powershell
   $env:BEE_FORCE_FILE_STORE = '1'
   bee login
   Get-Content "$HOME\.bee\token-prod" -Raw | Set-Clipboard
   Remove-Item "$HOME\.bee\token-prod"
   Remove-Item Env:BEE_FORCE_FILE_STORE
   ```

   Approve the sign-in in the Bee app when it asks. The first line makes the
   tool keep the token in a file for a moment, in place of Windows' own store,
   so it can be copied. These lines come from reading the tool's code (version
   0.9.0) and have not been run on a real account. An earlier sign-in on that
   computer is not touched.
3. Paste it on
   [Integrations → Keys](https://hybridcloudworks.com/admin/integrations?tab=keys)
   as **Bee: token**, then press **Test** on the Bee card. It should answer
   **Connected to Bee.**
4. Open **Creative → Bee** and save your hold words: every employer and
   client whose name must stay out. Nothing is collected before that.
5. Press **Collect now** and look at the Inbox.
6. When that looks right, turn the timer on: open
   [Integrations → Setup](https://hybridcloudworks.com/admin/integrations?tab=setup)
   and turn on **Collect Bee voice notes** under **Switches**. New voice notes
   then arrive every 30 minutes. No Terraform run is needed for this.

## What stays out, and how

| What | Where it goes |
|---|---|
| A voice note with no hold word | The Inbox, by itself |
| A voice note with a hold word | Not saved. It waits on the Bee view, read live from Bee, until you keep or dismiss it |
| A conversation | Not saved. It waits on the Bee view until you keep or dismiss it |
| A note that came from Bee, in the Inbox | Only you see it: not Obsidian, and not an agent key |
| The same note, once you untick **Keep in inbox** | Like any other note: Obsidian gets it on the next sync, and an agent key with the Second Brain switch on can read it |

Moving a note back into the Inbox hides it again, and Obsidian moves its file to
the trash. An agent never sees what a note said before it was filed.

A hold word matches whole words, with any capitals or accents, "&" or "and",
written as one word or two, and a short word also when it is spelled out letter
by letter. It can't match a name that Bee heard as
something else. Adding a word later does not remove notes that are already
saved.

An edit you make in the Bee app is copied to the note until you change the note
here. After that, yours stays.

Bee's free plan keeps 14 days. Keep a conversation before then, or it is gone
at Bee and leaves the list here.

## Delete a note for good

Open the note and press **Delete for good**. It removes the note, its history,
its recovery copies and its search entry, and the collector won't bring it back. Copies in the
site's backups run out within about 35 days. If Obsidian
had the note, its next sync moves the file to Obsidian's trash. A draft made
from the note stays. The original in the Bee app is separate.

## When it stops

| What it says | What to do |
|---|---|
| **Bee did not accept the token** (also said once on Telegram) | Make a new token (step 2) and paste it. In the Bee app, remove the old sign-in |
| **Bee is limiting how often this site may ask** | Nothing. The next run tries again |
| **Bee could not be reached**, or **failed on its side** | Nothing, unless it lasts a day |
| **The answer from Bee could not be read** | Bee may have changed its API: `functions/src/lib/bee/client.js` holds the shapes the site expects |
| Nothing new arrives and there is no error | Look at **Last looked** on the Bee view. If it is old, **Collect Bee voice notes** is off on [Setup](admin-setup.md) |

## Switch it off

- **Stop collecting:** turn off **Collect Bee voice notes** on
  [Integrations → Setup](https://hybridcloudworks.com/admin/integrations?tab=setup).
- **Cut the connection:** remove the sign-in in the Bee app. The token on the
  site then opens nothing. Notes already saved stay.
