# Your other calendars: Outlook, and work through a feed

**Scope:** how to connect the site to your **personal account** (Outlook.com,
Hotmail or Live), so that your
talks, exams and dates block time there by themselves; how to carry those
blocks on to your work calendar; and how to take it all away again. What the
Calendar page itself shows is in
[Calendar](calendar.md).

**Who can do it:** the super admin only. **Cost:** nothing.

## What happens

```text
HCW (keeps everything) -> your Outlook, a calendar named HCW -> your work calendar
     you save a date        about a minute later                a few hours later
```

- It goes one way. HCW writes to the calendar named HCW and reads none of your
  other calendars. The one exception is the calendar of your **business account**,
  and only if you connect that too: [Bookings](work-bookings.md).
- A block says only that you are taken: `Speaking: Cloud Summit`,
  `Hold: speaking`, `Exam: AZ-305`. No place, link, note, voucher or cost.
- A certification that its provider retires goes out a week before its last
  day, as `Reminder: DevOps Engineer Expert (AZ-400) is retiring`. The day
  stays open ([where the dates come from](retiring-certifications.md)).
- Articles, newsletters and social posts are never sent.
- When a date moves or is deleted, its block does too. The site checks every
  15 minutes, so a change it missed is caught by the next check.
- It covers yesterday to 400 days ahead.
- What is over stays on your Outlook calendar as it was. HCW changes or removes
  a block up to the end of the next day (counted in UTC, the world's reference
  clock), and never touches it after that.

## Before you start

- The server deploy that brings this has to be out. Until then the tab says
  it starts after the next server deploy.
- You need a personal Microsoft account with a calendar (outlook.com,
  hotmail.com or live.com), and your own Microsoft Entra directory.

## 1. Make the app, once

Microsoft asks for an app registration: a name on the page that asks for your
permission. It has no secret.

1. Open [Azure Cloud Shell](https://shell.azure.com), signed in to your own
   directory. This runs in Bash or PowerShell.
2. Run this line:

   ```text
   az ad app create --display-name "HCW Calendar" --sign-in-audience PersonalMicrosoftAccount --requested-access-token-version 2 --is-fallback-public-client true --query appId -o tsv
   ```

3. You should see one line, 32 letters and numbers in five groups. Copy it:
   it is the application id.

Not working? If it says you have insufficient privileges, sign in with the
account that administers the directory. To make it in the portal instead: open
[App registrations](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade),
press **New registration**, name it `HCW Calendar`, choose **Personal
Microsoft accounts only**, press **Register**, then under **Authentication**
turn on **Allow public client flows** and save. The application id is on its
Overview.

## 2. Connect your personal account

This is for the first time. Once the application id is saved, you can connect,
check and disconnect from [Setup](admin-setup.md) as well: it is the same
connection.

1. Open [Calendar, Your other calendars](https://hybridcloudworks.com/admin/calendar?tab=outside)
   and find **Personal account**.
2. Paste the application id and press **Save**.
3. Press **Connect personal account**. You should see a short code.
4. Press **Open Microsoft's page**, type the code, and sign in with the
   account whose calendar this is. Microsoft asks whether the app may read and
   change your calendars. Press **Accept**.
5. Come back. The page moves on by itself and says **Connected as** your address.
6. Open your Outlook calendar. You should see a calendar named **HCW** with
   your dates on it.

Not working? The code lasts 15 minutes. Press **Connect personal account** again for a
new one.

## 3. Bring it to your work calendar

1. In [Outlook on the web](https://outlook.live.com/calendar/), signed in to
   the same personal account, open **Settings**, **Calendar**,
   **Shared calendars**.
2. Under **Publish a calendar**, choose **HCW** and **Can view all details**,
   and press **Publish**.
3. Copy the **ICS** link.
4. In your work Outlook, choose **Add calendar**, then
   **Subscribe from web**, paste the link and save.

Outlook fetches it on its own timetable, usually every few hours and
sometimes less than once a day. No setting here makes it faster.

Not working? Some companies switch off outside calendars. Yours then has no
such choice, or refuses the link; only its administrator can change that.

**Keep the link to yourself.** Anyone who has it can read the blocks. HCW does
not have it. To replace it, press **Unpublish** in the same place, publish
again, and subscribe to the new one.

## Invite your work address (off until you switch it on)

A calendar you subscribe to sits beside your main one, so a coworker's meeting
tool can still offer that time. If that matters, type your work address under
**Invite my work address** and switch it on. Outlook then sends an ordinary
invitation for each talk and exam, from your own account. Once you accept
one, your work calendar shows you as busy.

Switching it off, or changing the address, takes the old address off those
events, and Outlook tells it so.

## Choose what goes out

Each line under **What goes out** has a switch. One you switch off is taken
out of Outlook at once.

## When it stops

Microsoft ends a sign-in that nobody uses for 90 days, or when you change your
password. The site then sends you one message, and the page says that Outlook
is signed out. Press **Connect personal account** again: the blocks carry on from where
they were.

## Take it away

1. Press **Disconnect** on the page. The blocks come off your Outlook calendar
   and the site forgets the sign-in.
2. To take back the permission as well, open
   [the apps with access to your account](https://account.microsoft.com/privacy/app-access),
   choose **HCW Calendar** and remove it. This also works when the site is
   down.

If the page says Outlook did not answer, delete the calendar named **HCW** in
Outlook yourself.

## What is kept, and where

One document, `admin_config/outlook_calendar`: the application id, your
choices, the work address if you typed one, the account's name, and the
sign-in Microsoft gave (a refresh token). The sign-in is never sent to a
browser, a log or the audit trail, and it is left out of the yearly archive.
The nightly database export copies `admin_config` whole, this document
included, to the private export storage. It is not in Key Vault because the
app may only write there, and this value has to be read back.

| Part | Where |
|---|---|
| What goes out, and in which words | `functions/src/lib/outlook-calendar/blocks.js` |
| Comparing with Outlook, and sending | `functions/src/lib/outlook-calendar/sync.js` |
| The optional invitation | `functions/src/lib/outlook-calendar/invites.js` and `frontend/src/components/admin/calendar/outside/WorkInvite.jsx` |
| Microsoft's sign-in and calendar | `functions/src/lib/outlook-calendar/microsoft.js` |
| The routes | `cms/outlook-calendar` (`functions/src/functions/outlook-calendar-http.js`) |
| The 15-minute check | the `platformJobSweeper` timer (`functions/src/functions/jobs-sweeper.js`) |
| The page | `frontend/src/components/admin/calendar/outside/` |
