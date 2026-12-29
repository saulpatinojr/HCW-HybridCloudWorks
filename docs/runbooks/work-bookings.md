# Bookings: Microsoft Bookings on your site and Calendar

**Scope:** how to put your Microsoft Bookings page behind the **Book time with
me** button, how to show the meetings people book on the admin
[Calendar](calendar.md), and how to take either away again.

**Who can do it:** the super admin. Step 2 also needs the **Exchange
Administrator** role in your own Microsoft 365. **Cost:** nothing.

## What happens

```text
a visitor -> Book time with me -> your page in Microsoft Bookings -> your Microsoft 365 calendar
                                                                            |
                          your admin Calendar reads it when you open it <---+
```

- The site reads. It never makes, moves or cancels a meeting.
- It signs in to Microsoft as itself (the Function App's managed identity), so
  there is no password or key to keep or renew.
- Exchange lets that identity read **one** calendar: yours. It asks for the
  time, the title and who was invited, never the text of a meeting.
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

## 2. Let the site read that one calendar, once

This runs in Windows PowerShell, with the
[Exchange module](https://learn.microsoft.com/powershell/exchange/exchange-online-powershell-v2)
and the Azure CLI. Put your own address in the first line.

```powershell
$calendar = 'owner@example.com'
az login --tenant ($calendar -split '@')[1] --allow-no-subscriptions --output none
$site = az ad sp list --display-name func-site-prod-cus-01 --query "[?servicePrincipalType=='ManagedIdentity']" --output json | ConvertFrom-Json
Connect-ExchangeOnline
New-ServicePrincipal -AppId $site.appId -ObjectId $site.id -DisplayName 'func-site-prod-cus-01'
New-ManagementScope -Name 'HCW site reads bookings' -RecipientRestrictionFilter "EmailAddresses -eq '$calendar'"
New-ManagementRoleAssignment -Name 'HCW site reads bookings' -App $site.id -Role 'Application Calendars.Read' -CustomResourceScope 'HCW site reads bookings'
Test-ServicePrincipalAuthorization -Identity $site.id -Resource $calendar
```

You should see one line with `Application Calendars.Read` and `InScope` as
`True`.

Not working?

- **It says to run `Enable-OrganizationCustomization`.** Exchange has never
  been changed in this directory. Run that command once, wait a few minutes,
  and go on from the line that failed.
- **`$site` is empty.** The site's server and the calendar are in different
  directories. A managed identity cannot read across them, so stop here.
- **A command is not recognized.** The account is not an Exchange
  Administrator: Exchange shows only the commands an account may run.

Never give this identity `Calendars.Read` in Microsoft Entra instead. That
permission is for every mailbox in the directory, and the two add up.

## 3. Show them on the Calendar

1. Open [Calendar, Your other calendars, Bookings](https://hybridcloudworks.com/admin/calendar?tab=outside#bookings).
2. Type the calendar's address. Check that **Your meeting types** has each
   name as Bookings shows it, one on a line, and press **Save**.
3. Press **Check now**. You should see how many bookings there are in the next
   60 days.
4. Turn the switch on. Bookings show on the Calendar as **Booked with you**.

Not working? If it says that Microsoft does not let the site read the calendar
yet, wait: Exchange can take up to two hours to apply step 2. If it finds
meetings but none with your names, compare the names with the titles on that
calendar. A new meeting type needs its name added here.

## Take it away

Turn the switch off, and the site stops asking at once. To take the permission
back too:

```powershell
Connect-ExchangeOnline
Remove-ManagementRoleAssignment -Identity 'HCW site reads bookings'
```

## Where it lives

| Part | Where |
|---|---|
| The button | `frontend/src/pages/shared/BookTimeButton.jsx`; its link is `bookingUrl` of the public speaker settings |
| The settings | `admin_config/work_bookings`, through `cms/work-bookings` (`functions/src/lib/work-bookings/`) |
| The read from Microsoft | `functions/src/lib/work-bookings/microsoft.js` |
| What counts as a booking | `functions/src/lib/work-bookings/collector.js`, kind `booking` |
| The page | `frontend/src/components/admin/calendar/outside/BookedMeetings.jsx` |

Microsoft's own page on this kind of permission:
[RBAC for Applications in Exchange Online](https://learn.microsoft.com/exchange/permissions-exo/application-rbac).
