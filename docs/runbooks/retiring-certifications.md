# Retiring certifications: where the dates come from

**Scope:** how the site finds out that a provider is retiring a certification,
where it shows, and what to do when a page can't be read or a certification is
added.

## What you see

- **On each provider's Learn page**, a section **Retiring certifications**: the
  certification, the last day to take it, how long that is, and a link to the
  provider's own page. The card in the catalogue says **Retiring** too. When
  nothing is announced, the section says so, and says how that provider
  announces retirements.
- **On the [Calendar](https://hybridcloudworks.com/admin/calendar)**, one week
  before the last day, a flag such as **DevOps Engineer Expert (AZ-400) is
  retiring**. Open it to add an exam date or to read the provider's page. A
  retirement found less than a week ahead shows on the day it was found.
- **In Outlook**, when it is connected, the same line as a reminder that leaves
  the day open. **Certifications that retire** on
  [Your other calendars](https://hybridcloudworks.com/admin/calendar?tab=outside)
  switches it off.

A provider ending a certification for everyone is not the same as one of your
own running out. Your own are kept on
[Certifications](https://hybridcloudworks.com/admin/certifications) and say
**Expires** or **Renew**.

## Where each date comes from

A date comes only from the provider's own page. Nothing is guessed, and no
blog or training company is read.

| Provider | What is read | How far to trust it |
|---|---|---|
| Microsoft | [Its retirement page](https://learn.microsoft.com/en-us/credentials/support/credential-retirement), which lists the next twelve months with dates | Best: one dated list |
| AWS | Each exam's own page, which prints "The last day to take the exam is …" | Good. There is no list |
| GitHub | Each certification's page on Microsoft Learn, which carries a dated note | Good. There is no list |
| Google Cloud, HashiCorp, Red Hat | Each certification's own page | Weaker: they publish no list, and none was announcing a retirement when this was built (2026-12-29), so their wording is not known yet |
| FinOps Foundation | Each certification's own page | Not read: on 2026-12-29 the server got none of the six, though they open for a person and hold their text. The likely reason is that learn.finops.org turns servers away. Look at [its catalogue](https://learn.finops.org/) yourself now and then |
| VMware (Broadcom) | Each certification's own page, through the site's own data (see below) | Weaker: Broadcom lists exams only once they have retired |
| Docker | Mirantis' page for the Docker Certified Associate | Weaker, for the same reason |

Broadcom's pages arrive empty: the browser asks broadcom.com for the content
and writes it in. The server doesn't run a browser, so it asks for that same
content (`data` in `pages.js`, read by `json-text.js`). The site still links to
the page a person opens.

A sentence about an exam in another language than English ("the exam in Korean
will be retired"), a course, a voucher or a beta exam is left out. When only
the exam in English ends, the site says "in English" beside the date.

## When a page gives two last days

The site takes the earliest one still to come, and says the other one beside
it: "The provider's page gives another last day too: Sep 28, 2026, in English.
Check with the provider before you book." The Calendar's flag shows both as
well. Nothing is chosen in silence.

AWS did this with MLA-C01. On 2026-12-29 its page said January 13, 2027 "in
all languages" at the top, and September 28, 2026 "in English" in its key
dates. AWS's September announcement says September 28 too. When you know which
one holds, correct the row in `frontend/src/data/aws/certifications.js`
(`expiryDate`, `otherLastDay`); the daily read follows the page by itself.

## When it runs

- **Every day**, on the server: one provider at a time, from the timer that
  also checks the lab's agents (`checkAgentHealth`). There is no new timer to
  switch on.
- **Every Monday**, in GitHub: the Learn catalogue update writes Microsoft's
  dates into the site's own list and opens its usual pull request. That is what
  the detail page of an exam shows, and what stays when the server can't be
  reached.

## When a page can't be read

What was found before stays. The Learn page says how many pages could not be
read the last time, and no longer says that nothing is announced. After a week of that, you get one Telegram message with the
addresses. Open one of them:

- **It opens and shows the certification, and all of that provider's pages are
  named.** The page may have started to fill itself in inside the browser, as
  Broadcom's do. To see that, open the page's source (Ctrl+U): when the name of
  the certification isn't in it, the page needs a `data` address in `pages.js`.
- **It opens and shows the certification, and the source has its name.** The
  provider is turning the server away. Nothing is broken on the site; look at
  that page yourself now and then.
- **It opens another page, or none.** The provider moved it. Put the new
  address in `functions/src/lib/cert-retirements/pages.js` and deploy the
  server.

## When you add a certification to a Learn page

Add its page to `functions/src/lib/cert-retirements/pages.js` as well, except
for Microsoft's. A check (`frontend/src/lib/certRetirements.pages.test.js`)
fails and names it when you forget.

## Where it lives

| Part | Where |
|---|---|
| The pages, and reading them | `functions/src/lib/cert-retirements/` (`pages.js`, `reader.js`, `json-text.js`, `dates.js`, `microsoft.js`) |
| What was found | one document, `admin_config/cert_retirements` (`record.js`) |
| The daily run | `watch.js`, from `checkAgentHealth` in `functions/src/functions/schedulers.js` |
| The Calendar's flag, and how early it stands | `collector.js`; `NOTICE_DAYS` in `record.js` |
| The Learn pages' read | `GET public/cert-retirements?platform=` (`public.js`) |
| The section on the Learn pages | `frontend/src/components/education/RetiringCertifications.jsx`, `frontend/src/lib/certRetirements.js` |
| Microsoft's dates in the catalogue | `frontend/scripts/applied-skills-retirements.mjs` |
