# Calendar: talks, exams, vouchers and what goes live

**Scope:** what the admin [Calendar](https://hybridcloudworks.com/admin/calendar)
shows, where each thing on it is kept, and how to add an exam date or a
voucher. The owner's own alerts have a page of their own:
[Calendar Alerts](calendar-alerts.md). Sending your time to Outlook and to
work is in [Your other calendars](outlook-calendar.md), and meetings people
book with you are in [Bookings](work-bookings.md).

## How to read it

A **shape** says whether your time is taken. A **colour** says what sort of
thing it is.

| Shape | What it means |
|---|---|
| Solid | Your time is taken: a talk that was accepted, a meeting booked with you, an exam, an event you go to |
| Dashed | Held until you hear back: an idea, a proposal, an event you applied to |
| Flag | A day to remember. The day stays open |
| Quiet grey | The site does it by itself: an article, a newsletter, a social post |

A dashed **red** item with a crossed circle is a publish that failed. A
warning **triangle** means two things at the same time: two that take your
time, or two that go out in the same quarter of an hour.

The coloured buttons over the calendar are the key and the filter in one:
press one to switch those things off. **More filters** has the finer choices.

## Where each thing is kept

The Calendar only reads. To change something, open it and press the button
that leads to its own page.

| On the Calendar | Kept on |
|---|---|
| Talk, and when its call for speakers closes | [Speaking](https://hybridcloudworks.com/admin/speaking) |
| Event you applied to, or whose call you want to answer | [Events to apply to](https://hybridcloudworks.com/admin/speaking?tab=apply), by its status there. Once it is a talk on Speaking with the same name and day, only the talk shows |
| Meeting somebody booked with you | Your Microsoft 365 calendar, where Bookings puts it. Read each time and never saved here: [Bookings](work-bookings.md) |
| Exam, and a voucher's last day | [Certifications, Dates](https://hybridcloudworks.com/admin/certifications?tab=dates) |
| Exam, the day to book by, a voucher's last day, the end of a course's access, a portal to check | [Cert tracker](https://hybridcloudworks.com/admin/cert-tracker). A date that is on the Dates tab too shows once: from there, or from the tracker once you moved the exam |
| A certification of yours running out | [Certifications](https://hybridcloudworks.com/admin/certifications) |
| A certification its provider is retiring, a week before the last day | Read from the provider's own page: [Retiring certifications](retiring-certifications.md) |
| Event you attend, its trip and its reminders | [Events](https://hybridcloudworks.com/admin/events) |
| Articles, newsletters, social posts, audio | Their own hubs. Drag an article to another day to move it |

## Add an exam date or a voucher

1. Press **Add a date** on the Calendar, or **Add an exam date** on the Dates
   tab.
2. Choose **Exam** or **Voucher** and fill in the form. Only the name and the
   date are needed. An exam with no start holds the whole day.
3. Press **Save**. You should see it on the Calendar at once.

After the exam, open it, press **Change** and set **How it went**. When you
use a voucher, tick **I've used it**, and it leaves the Calendar.

A date you put on the [Cert tracker](https://hybridcloudworks.com/admin/cert-tracker)
([how to use it](cert-tracker.md))
shows on the Calendar by itself, and Telegram reminds you of it
([when, and what it says](../architecture/cert-tracker.md#deadlines-on-the-dashboard-the-calendar-and-telegram)).
It keeps an exam's hours, time zone and place, as the Dates tab does. Two
differences remain: a date on the Dates tab goes to
[your other calendars](outlook-calendar.md) and is not said on Telegram; the
tracker's dates are said on Telegram, and only an exam whose Outlook box you
ticked goes to your other calendars. An exam booked on the Dates tab can be
[moved to the tracker](cert-tracker.md#move-an-exam-from-the-dates-tab).

## Who can see what

- Exams and vouchers, from the Dates tab and from the Cert tracker, are the
  owner's: the server answers them, and shows them on the Calendar, to the **super admin** role only. No agent key reads them
  and no public page has them.
- Meetings booked with you are the owner's too, and are read from Microsoft for
  the **super admin** role only.
- A voucher's **code** is never saved on the site
  ([decision 3 of the Certification Tracker](../architecture/cert-tracker.md)).
  Write **where its code is**, such as a mail folder or the vendor's portal. A
  save with something that looks like a code is refused, and says so.
- A talk's hours are public once the talk is accepted, switched on and
  published.

## Where it lives

| Part | Where |
|---|---|
| The calendar's read | `GET cms/calendar` (`functions/src/lib/calendar.js`, `functions/src/lib/calendar/collectors.js`) |
| Exams and vouchers | `cms/cert-plans` (`functions/src/lib/cert-plans/`): one document each in `admin_config`, ids `cert_exam_…` and `cert_voucher_…`. The [Certification Tracker](../architecture/cert-tracker.md) is to take them over |
| The Cert tracker's dates | `functions/src/lib/cert-tracker/collector.js`, kinds `exam` and `voucher`. `same-date.js` beside it decides when a date is already there from the Dates tab |
| Retiring certifications | `functions/src/lib/cert-retirements/collector.js`, kind `cert-retirement` |
| Meetings booked with you | `functions/src/lib/work-bookings/`, kind `booking` |
| Hours and time zones | `functions/src/lib/wall-time.js`, and its copy for the website, `frontend/src/lib/wallTime.js` |
| How a thing looks | `frontend/src/lib/calendarLook.js` and `frontend/src/styles/calendar.css` |
| The Calendar page | `frontend/src/pages/admin/CalendarPage.jsx`, `frontend/src/components/admin/calendar/` |
| Coming up, on the Speaking page | `frontend/src/pages/shared/UpcomingTalks.jsx` |
