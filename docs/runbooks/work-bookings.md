# Bookings: Microsoft Bookings on your site and Calendar

**Scope:** how to put your Microsoft Bookings page behind the **Book time with
me** button, how to show the meetings people book on the admin
[Calendar](calendar.md), and how to take either away again.

**Who can do it:** the super admin. Step 2 also needs an account that
administers the directory of your business account. **Cost:** nothing.

## What happens

```text
a visitor -> Book time with me -> your page in Microsoft Bookings -> your Microsoft 365 calendar
                                                                            |
                          your admin Calendar reads it when you open it <---+
```

- The site reads. It never makes, moves or cancels a meeting.
- You sign in on Microsoft's own page, as your business account. The site keeps
  that sign-in, never your password, and renews it once a day.
- It may read the basic details of that account's own calendar: the time, the
  title and who was invited. The text of a meeting is not included.
- Only meetings whose title has the name of one of your meeting types are
  shown. The rest of that calendar goes nowhere.
- No booking is saved on the site, and only you see them. They are not sent
  on to your Outlook ([Your other calendars](outlook-calendar.md)).

## 1. Put the button on the site

1. In [Bookings](https://book.ms), open your page and copy its link.
2. Open [Admin, Speaking, Settings](https://hybridcloudworks.com/admin/speaking?tab=settings),
   paste it under **Booking link** and press **Save**.
3. Press **Publish**. You should see **Book time with me** on the
   [Speaking](https://hybridcloudworks.com/speaking) page and in the Contact
   section of [About](https://hybridcloudworks.com/about#contact).

To take it off, empty the box, save and publish.

## 2. Make the app, once

Microsoft asks for an app registration: a name on the page that asks for your
permission. This one has no secret, and takes only accounts of your own
directory. It is not the app of your [personal account](outlook-calendar.md):
each has its own, so neither can break the other.

This runs in PowerShell on your computer, with the Azure CLI. Put the domain
of your own address in the first line.

```powershell
az login --tenant example.com --allow-no-subscriptions
az ad app create --display-name "HCW Bookings" --sign-in-audience AzureADMyOrg --public-client-redirect-uris https://hybridcloudworks.com/admin/calendar/oauth/callback --query appId -o tsv
```

You should see one line, 32 letters and numbers in five groups. Copy it: it is
the application id.

Not working? If it says you have insufficient privileges, sign in with the
account that administers the directory. To make it in the portal instead: open
[App registrations](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade),
press **New registration**, name it `HCW Bookings`, choose **Accounts in this
organizational directory only**, and under **Redirect URI** choose **Public
client/native (mobile & desktop)** with the address from the line above. The
kind matters: under **Web** Microsoft asks for a secret, and Connect fails.

## 3. Connect your business account

This is for the first time. Once the address and the application id are saved,
you can connect, check and disconnect from [Setup](admin-setup.md) as well: it is
the same connection.

1. Open [Calendar, Your other calendars](https://hybridcloudworks.com/admin/calendar?tab=outside#business-account)
   and find **Business account**.
2. Type its email address, paste the application id and press **Save**.
3. Press **Connect business account**. Microsoft's page opens. Sign in as that
   account and press **Accept**.
4. You come back by yourself, and the page says **Connected as** your address.
   Bookings are switched on.
5. Under **Bookings**, check that **Your meeting types** has each name as
   Bookings shows it, one on a line, and press **Save** if you changed one.
6. Press **Check now**. You should see how many bookings there are in the next
   60 days. They show on the Calendar as **Booked with you**.

Not working?

- **Microsoft says you need admin approval.** Many directories let only an
  administrator allow an app to read a calendar. As that administrator, run
  these lines with the application id and your address, then press Connect again:

  ```powershell
  $app = '<application id>'
  az ad sp create --id $app --output none
  $me = az ad user show --id owner@example.com --query id --output tsv
  az ad app permission grant --id $app --api https://graph.microsoft.com --consent-type Principal --principal-id $me --scope "openid profile email offline_access Calendars.ReadBasic"
  ```

- **It finds meetings but none with your names.** Compare the names with the
  titles on that calendar. A new meeting type needs its name added here.
- **It says that the return address is under the wrong platform.** On the app's
  **Authentication** page, move the address to **Mobile and desktop
  applications**.

## When it stops

Microsoft ends a sign-in when you change your password, when an administrator
takes it away, or when nothing uses it for 90 days. The site then sends you one
message, and the page says that Microsoft signed the account out. Press
**Connect business account** again.

## Take it away

1. Press **Disconnect** under **Business account**. The site forgets the
   sign-in and stops asking at once.
2. To take back the permission as well, delete `HCW Bookings` under
   [App registrations](https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade).

## Why it signs in as you

- **Not as the site's own server.** The server's identity is in another
  Microsoft Entra directory than the calendar
  ([Deployment runbook](deployment-runbook.md)), and an identity like that
  can't read across directories by itself.
- **Not with a short code, as the personal account does.** A directory with
  Microsoft's
  [security defaults](https://learn.microsoft.com/entra/fundamentals/security-defaults)
  refuses that kind of sign-in.

## Where it lives

| Part | Where |
|---|---|
| The button | `frontend/src/pages/shared/BookTimeButton.jsx`; its link is `bookingUrl` of the public speaker settings |
| The settings and the sign-in | `admin_config/work_bookings`, through `cms/work-bookings` (`functions/src/lib/work-bookings/`) |
| Microsoft's sign-in and calendar | `functions/src/lib/work-bookings/microsoft.js` |
| Staying signed in, once a day | `functions/src/lib/work-bookings/connection.js`, on the `platformJobSweeper` timer |
| What counts as a booking | `functions/src/lib/work-bookings/collector.js`, kind `booking` |
| The page | `frontend/src/components/admin/calendar/outside/BusinessAccount.jsx` and `BookedMeetings.jsx` |
| Where Microsoft returns to | `frontend/src/pages/admin/CalendarOAuthCallbackPage.jsx` |

The sign-in is never sent to a browser, a log or the audit trail, and it is
left out of the yearly archive. The nightly database export copies
`admin_config` whole, this document included, to the private export storage.
