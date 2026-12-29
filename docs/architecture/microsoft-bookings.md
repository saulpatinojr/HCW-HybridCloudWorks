# Integrate Microsoft Bookings to HCW (design note)

**State: proposal only. Nothing here is built yet.** This page is task T1 of
[#2474](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2474).
It decides where a "Book a session" section goes on the public site, how it
reaches Microsoft Bookings, and what happens when no booking link has been
set. Tasks T2 to T4 on the same issue build it.

## What this is, in two sentences

Microsoft Bookings is Microsoft 365's booking product: the owner sets up a
booking page there (the services, how long each one takes, when they are
free), and visitors open that page to pick a time. The site's only job is to
show a "Book a session" section that takes visitors to that page, using a
link the owner pastes into the admin portal.

The site keeps all of its own calendar features exactly as they are. Booking
data (who booked what, and when) lives in Microsoft Bookings and the owner's
Microsoft 365 mailbox; the site stores nothing about any booking.

## Naming

The feature is called **"Integrate Microsoft Bookings to HCW"**. No personal
name is used anywhere in it (owner correction of 2026-12-29 on #2474): not in
the heading or words on the site, and not in code, fixtures, tests or this
note. The visible heading is **"Book a session"**.

The words visitors see do not name the vendor either. They say what the
button does ("pick a time", "opens in a new tab"), as the rest of the public
site does; the public copy test
([`frontend/src/public-copy.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/public-copy.test.js))
keeps vendor and tool names off public pages.

## Decision: a link that opens the booking page, not an embedded frame

The section is a short heading, one sentence and one button. The button
opens the owner's Bookings page in a new tab. Nothing from Microsoft is put
inside the site's pages: no embedded frame (an iframe, a box on one page that
shows another website) and no script.

Microsoft offers both ways. Its
[Customize and publish your booking page](https://learn.microsoft.com/microsoft-365/bookings/customize-booking-page)
article says the booking page link "can also be embedded in your
organization's Web site", and a Microsoft Q&A answer describes the
**Embed** menu that copies either a link or iframe code
([Is there a way to embed MS Bookings on my website?](https://learn.microsoft.com/en-us/answers/questions/5860181/is-there-a-way-to-embed-ms-bookings-on-my-website)).
The link was chosen for these reasons:

1. **An embed has broken without warning before.** In 2023, Bookings
   frames on other sites stopped loading because browsers were told not to
   show the page inside another site (reports in
   [Microsoft Bookings page iframe does not connect](https://techcommunity.microsoft.com/t5/microsoft-bookings/microsoft-bookings-page-iframe-does-not-connect/m-p/3829992)
   and
   [Embedding Bookings as iframe is blocked by X-Frame-Options](https://techcommunity.microsoft.com/t5/microsoft-bookings/embedding-bookings-as-iframe-is-blocked-by-x-frame-options-set/td-p/3829168)).
   Users there also reported the frame showing English when another language
   was set. One user's fix was to open the booking page directly "instead of
   the iFrame". The ticket forbids a broken or empty box. A frame that fails
   looks broken to the visitor, and the site cannot detect it reliably,
   because a browser does not tell the page why a frame from another site
   did not load. A link cannot fail that way.
2. **An embed would widen the site's security rules on every page.** The
   site's Content Security Policy (the list of outside sites a browser may
   load from) is one header for the whole site, in
   [`frontend/staticwebapp.config.json`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/staticwebapp.config.json).
   Its `frame-src` rule lists only the sign-in page, the bot check and the
   lab panes today. A frame would need Microsoft's Outlook web host added for
   every page, not only the two that show the section. A link needs no change
   to that header.
3. **Nothing from outside loads until the visitor asks for it.** With a link,
   neither the Speaking page nor the About page loads anything from
   Microsoft. The visitor's browser talks to Microsoft only after they press
   the button. This meets T3's rule (outside scripts and frames load only on
   pages that show the section) in the strongest way: they load on no page at
   all.
4. **It works better on a phone.** The Bookings page is a full page made for
   any screen size. Inside a frame it would sit in a narrow column with its
   own scroll bar inside the page's scroll, which is awkward to use with a
   thumb. See "Phones" below.
5. **It matches how the site already handles an owner-entered link.** The
   labs referral line (`frontend/src/components/labs/HostReferral.jsx`) is a
   plain link read from an admin setting, and it shows nothing when the
   setting is empty. This feature follows the same pattern.

**What the link costs:** the visitor leaves the site's tab to book. They are
told so before they press ("opens in a new tab"), and the site stays open in
the tab they came from.

**When to look at this again:** if Microsoft publishes official guidance
for embedding Bookings with a stated promise that it keeps working, or if
the owner wants booking to happen without leaving the page. Either one means
a new decision, which includes the security rule change in point 2.

## Where the section goes

### Speaking page (`/speaking`)

Source:
[`frontend/src/pages/shared/SpeakingPage.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/shared/SpeakingPage.jsx).

The page opens with a header (title, one line, and an **Invite me to speak**
button that opens the Contact form with the speaking topic chosen). Then
come the upcoming talks, the session cards and the past talks.

The "Book a session" section goes **directly under the header, before the
upcoming talks**. An event organiser who has just read "how to invite me to
speak" sees the two ways to get in touch next to each other: write a message,
or book a time. Lower on the page it would be below a long list of talks and
easy to miss.

It is its own `<section>` with an `<h2>` "Book a session", like the page's
other sections, so a screen reader lists it with them.

### Contact section (on the About page, `/about#contact`)

There is no separate Contact page: `/contact` sends visitors to the last
section of the About page. Source:
[`frontend/src/pages/shared/about/ContactSection.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/shared/about/ContactSection.jsx).

That section has two columns: on the left, "Let's connect", a short
paragraph, then "Where to find me" with six channel buttons; on the right,
the email form.

The booking block goes **in the left column, between the "Let's connect"
paragraph and "Where to find me"**, as an `<h3>` "Book a session" with one
sentence and the button. It sits beside the form as the other way to reach
the owner, and above the social channels, which are for following rather
than booking. The six channel buttons share whatever height the left column
has left, so the columns still end together with the block present or
absent.

### The words (draft, to be confirmed in T3)

- Heading: **Book a session**
- Sentence: "Prefer to talk? Pick a time that suits you for a speaking
  inquiry, a podcast invitation or a short call."
- Button: **Pick a time**, with "opens in a new tab" said to screen readers
  in its label and shown by the usual new-tab icon.
- The link has `target="_blank"` and `rel="noopener noreferrer"`, like every
  other link on the site that opens a new tab. It is not marked `sponsored`,
  because it is not a paid link.

## What it replaces

**Nothing is removed.** The site has no existing "book a call" element: a
search of `frontend/src` on 2026-12-29 for "book a call", "schedule a call",
"book time", "calendly" and "bookings" found none. The **Invite me to speak**
button and the Contact form's "Speaking Engagement" topic stay. They are the
way to get in touch when no booking link is set, and some organisers will
still prefer to write.

## When no booking link is set

The section is **not drawn at all**: no heading, no empty box, no wrapper
element, no placeholder text. The page looks exactly as it does today. This
holds in each of these cases:

- the owner has not saved a link yet, or has cleared it;
- the answer from the server has not arrived yet;
- the server is older than this feature and has no route for it (it answers
  404, "not found");
- the read fails, or the stored value is not a valid link.

As with the labs referral line, the link is read after the page has loaded
in the browser. Pages built ahead of time (pre-rendered) therefore never
contain the section, and it appears a moment after the page loads when a
link is set. One read is shared by both places on a page load, and a failure
is not retried.

## Phones

- The section is one column on every screen size. On the Speaking page it
  fills the page width under the header. On the About page the two columns
  already stack on a phone, so the block appears under "Let's connect" and
  above the channel buttons.
- The button is full width on a phone, at least 44 pixels tall (the usual
  minimum size for a finger to press), and goes back to its normal width on
  a wider screen.
- The Bookings page opens in a new tab, where Microsoft's own page fits the
  phone's screen. On a phone a new tab usually shows as a new page, and
  **Back** or the tab switcher returns the visitor to the site.

## Where the owner sets the link (T2)

The link is one site setting, entered by the owner in the admin portal and
**never written into the repository**: not in code, a fixture, a test or
the docs. Tests and examples use a made-up link such as
`https://bookings.example.invalid/placeholder` (the `.invalid` ending is
reserved for names that can never exist, so the example can never point
anywhere real).

It follows the labs referral pattern
([`functions/src/lib/labs/public-settings.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/labs/public-settings.js)):

- **Storage:** a new entry in the list of platform settings
  ([`platform-setting-catalogue.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/platform-setting-catalogue.js)),
  one `admin_config` document holding one field, the booking page link.
  Empty means the section is hidden. Saved changes appear in the settings
  change history, as other platform settings do.
- **The rule a link must pass:** the same checks as the referral link (a
  full `https` address with a host name, no user name or password, no
  spaces, quotes or invisible characters, at most 2048 characters), checked
  on the server when saved and again in the browser before it is used as a
  link. Whether to also accept only Microsoft's booking host names is
  decided in T2 against the shape of the link the owner copies. Microsoft's
  own example is on `outlook.office365.com`; that is the only host name this
  note has checked.
- **Public read:** a new anonymous route (one any visitor may call without
  signing in) that answers only that one field, built on the shared
  [`public-setting-read.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/public-setting-read.js),
  with a short cache so a change reaches visitors within minutes.
- **The card in the admin portal:** on
  [Speaking → Settings](https://hybridcloudworks.com/admin/speaking?tab=settings)
  (`frontend/src/components/admin/speaking-events/SettingsTab.jsx`), the
  Page that already holds what the public Speaking page shows, in the same
  way the referral card sits on Labs → Settings. The card says the link is
  also used in the About page's Contact section, and that services, times
  and availability are managed in Microsoft Bookings, not on the site.
- **Integrations → Directory:** a short entry for Microsoft Bookings (what it
  powers here, and a link to Microsoft's page), so the owner can find it
  there too. This is not a credential: the link opens a public page and
  signs nobody in, so the credential checklist (the Keys and Credentials
  tabs, the register and the reminder) does not apply. The T2 pull request
  says so in one line.

**One thing to know about the link itself:** in Microsoft's example the
booking page address contains the booking calendar's email address
(`.../owa/calendar/<calendar address>/bookings/`). Whatever the owner pastes
will be visible to every visitor who hovers over the button, as it would be
anywhere the link is shared. If that address should not be public, the owner
can set the booking page up on a separate shared booking calendar in
Microsoft Bookings before pasting the link. That choice is the owner's.

## Deploy order

The setting and its public route are server code (the Azure Functions app),
which is deployed by hand with
[`deploy-functions.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml);
the website deploys on merge. **Merged is not live.** Because a missing route
(404) simply hides the section, the website can merge before or after the
server deploy without anything breaking. The section appears once the server
is deployed and the owner has saved a link.

## What T4 tests

- With the setting empty, missing, invalid, or the route returning 404 or an
  error, neither page draws the section (no element with its test id, no
  heading).
- With the setting set to the placeholder link, the button's `href` is
  exactly that link, and the link comes only from the setting (a search of
  the source for booking host names finds none outside tests of the rule).
- No page loads anything from a booking host: no `<iframe>` and no
  `<script>` pointing at one on any page, and the site's security header
  gains no booking host.

## Not in scope

- Any change to the site's own calendars, their collectors, sync or data.
- Storing, reading or showing individual bookings.
- Any other public page.
- Setting up the Bookings page, its services or its availability: the owner
  does that in Microsoft 365
  ([Customize and publish your booking page](https://learn.microsoft.com/microsoft-365/bookings/customize-booking-page)).

## Sources checked on 2026-12-29

- Microsoft Learn,
  [Customize and publish your booking page](https://learn.microsoft.com/microsoft-365/bookings/customize-booking-page)
  (publishing, the link, search engine setting, the example address).
- Microsoft Q&A,
  [Is there a way to embed MS Bookings on my website?](https://learn.microsoft.com/en-us/answers/questions/5860181/is-there-a-way-to-embed-ms-bookings-on-my-website)
  (the Embed menu's link and iframe choices). A community answer, not
  official documentation.
- Microsoft Tech Community threads on frames that stopped loading:
  [iframe does not connect](https://techcommunity.microsoft.com/t5/microsoft-bookings/microsoft-bookings-page-iframe-does-not-connect/m-p/3829992)
  and
  [blocked by X-Frame-Options](https://techcommunity.microsoft.com/t5/microsoft-bookings/embedding-bookings-as-iframe-is-blocked-by-x-frame-options-set/td-p/3829168).
  User reports from 2023, not official documentation.

Not checked: whether Microsoft's embed works today. The decision above does
not depend on it.
