# Admin design system

This page describes how the admin portal (everything under `/admin` on the
site) looks and how its menu works. It covers the colours, the spacing, the
wording rules and the three levels of navigation. It is for anyone adding or
changing an admin screen.

The portal and the public site are one look (owner decision, 2026-12-28): the
same font, headings, corners, spacing, buttons, fields and cards, from the
[Site design system](site-design-system.md). Start there. This page says what is
the portal's own: its size, what marks it as Admin, its menu, its rows, its
status colours and its wording.

## Size

The whole portal is drawn at 90% of the site's sizes (owner request,
2026-12-29), as if the browser were zoomed out one step. So where a page here or
in the Site design system says 16px, the portal draws 14.4px. The public site
stays at 100%.

One line does it: `font-size: 90%` on `html[data-admin]` in
[`index.css`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/index.css).
Tailwind's sizes and the stylesheet's are in `rem`, a unit that is a share of
that one number, so text, spaces, icons, menus, dialogs and charts all follow it.

- **Write a size as a Tailwind step or in `rem`, never in pixels.** A size in
  pixels stays as it is while everything around it shrinks. Write `h-45`, not
  `h-[180px]`. A border, a ring and a gap of 1 or 2px may stay in pixels.
- **Code that places something on the screen measures it.** It must not assume
  a width in pixels: `w-80` is 320px on the site and 288px here.
- **Under a finger, two things don't shrink.** What is pressed stays 44px tall
  (the `--touch` token), and the text in a field stays 16px, because a phone
  zooms the page in when a field with smaller text takes focus.
- **Three things keep their own size**, because what they show isn't the
  portal's: the preview of a newsletter's email, a PDF, and the lab console
  that Coder draws. The words on the Second Brain map have a size setting of
  their own.

`e2e/admin-size.spec.js` measures it in a browser.

## What marks it as Admin

One thing tells the portal from the site at a glance, and nothing else does:

- **A midnight blue frame.** The side bar, the phone's top bar and tabs, the
  drawer and the sign-in screen are filled with midnight blue. On the site they
  are light. In the dark theme the frame is a lighter midnight, so it stands
  out from a page that is nearly black.
- **The word Admin under the logo**, in a small pale tag, in every one of those
  places. The portal has no other name: "ContentForge" and "Influencer CMS" are
  retired. A page's title in the browser ends with "Admin".
- **Your site**, in the side bar and in the phone's drawer, leads back to the
  public pages.

A page in the portal never gets a colour, a font or a size of its own to look
more like a tool. If a screen seems to need one, change the shared part.

The sign-in screen, the "This account can't open Admin" screen and the one
shown when access could not be checked are the same screen,
[`AdminGate`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/shell/AdminGate.jsx): the midnight panel with
the logo, and beside it a title, one sentence and one button.

## The three levels

The portal's own words, used everywhere in the code and in this page:

| Level | What it is | Example | Where it is listed |
|---|---|---|---|
| **Blade** | A group of Pages | Pipeline, Platform | `GROUPS` in [`adminNav.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/config/adminNav.js) |
| **Page** | One screen, with its own address | Drafts, Health | `ITEMS` in the same file |
| **Tab** | A section inside a Page, chosen by `?tab=` in the address | Health's Checks, Report | the Page's own `tabs.js` |

## How the menu works

The menu is the public site's own frame
([`frame.css`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/styles/frame.css)), drawn by the shell (the frame around every
admin Page,
[`AdminLayout.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/AdminLayout.jsx) and
[`components/admin/shell/`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/tree/main/frontend/src/components/admin/shell)).
The three levels are in three places, and they never change places:

1. **The side bar has the Blades**, each as an icon with its name beneath.
   Pressing one opens its default Page (the table below), or the first Page
   the signed-in role can open when that is not one of them. The open Blade
   has a filled mark and bold words. What waits on a Blade's Pages is counted on its corner. Under the
   Blades are Search, Your site, the theme and Sign out.
2. **A row at the top of the page has the Blade's Pages**, the same row of
   pages a hub has on the public site. The open one is filled. A Blade with one
   Page (Home, or Platform for a viewer) has no row.
3. **Under the Page's title are its Tabs**, as words with a line under the open
   one ([`HubTabs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/HubTabs.jsx)). A row that is too long
   wraps, and never scrolls sideways, so no Tab is hidden.

A filled shape is therefore always a place, and a line under a word is always a
part of the page you are on.

On a phone the side bar is a row of tabs at the foot of the screen, as on the
public site: the first four Blades the role can open, and **Menu**, which opens
a drawer that lists every Blade and Page with its name, then Your site and Sign
out. The logo, the theme and Search are at the top.

The menu's content is never written in the shell: it comes from `adminNav.js`,
already cut to what the signed-in role may open.

### Which Pages are under which Blade

The Blades group the Pages by the task they belong to (regrouped on
2026-12-30). No Blade was renamed and no Page's name, address, icon or role
changed, so every bookmark and link still works. Five Pages moved: New
content, Drafts and Interviews from Pipeline to Creative, Blogs from Enhanced
to Creative, and the Prompt library from Creative to AI.

| Blade | What it is for | Its Pages, in order | Opens on |
|---|---|---|---|
| Home | What is waiting | Home | Home |
| Pipeline | The decisions on a piece | Review queue, Editor, Publish, Live pages | Review queue |
| Enhanced | What published content is turned into | Listen & Learn, Labs, Frameworks, Coder Corner | Listen & Learn |
| Creative | Every way to start a piece, and its images | New content, Drafts, Interviews, Blogs, Forge Studio, Image prompts, Image gallery, Second Brain, Bee | New content |
| Amplify | Reaching an audience | Calendar, Newsletter hub, Social hub, Link hub, Recording hub | Calendar |
| Spotlight | The owner's own visibility | Speaking, Session catalog, Events, Certifications, Cert tracker, Ambassador, Doc vault | Speaking |
| AI | The agents and the models | Agent vault, AI engine, Agents, Prompt library | Agent vault (AI engine for a role that cannot open it) |
| Platform | How the system is set up and watched | Platform settings, Health, Integrations, Networking, Cost, Search insights | Health |

Every Page is at most two presses from Home: a Blade, then a Page in the row
at the top (on a phone: **Menu**, then the Page). A test in
[`AdminLayout.test.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/AdminLayout.test.jsx)
draws the menu as the owner sees it and checks, Blade by Blade, that the Blade
opens its default Page and that the row there has every Page of the Blade.
Other roles are shown fewer Pages by the same code; the test does not draw the
menu for each of them. A second test, in
[`adminNav.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/config/adminNav.test.js),
holds every Page's id and address to a written-out list, so a regrouping can
never change one.

### What the search finds

**Search** (in the side bar, at the top of a phone's screen, or Ctrl+K) finds
four kinds of thing:

- **Pages**, by name, by the sentence under their title, by their Blade, and by
  the Blade a Page was under before it moved. Typing "pipeline" still finds
  Drafts.
- **Tabs**, by name: every Tab listed in a Page's `tabs.js`. Each result says
  the Page it is on ("Networking → DNS") and opens the Page on that Tab.
- **Settings**, by name, from the same list **Platform settings → All
  settings** shows. Each result says the Page and Tab that hold the setting and
  opens it there.
- **Content**, by title, as before.

Tabs and settings appear once two characters are typed. A result is offered
only when its Page is one the signed-in role can open. A Tab that its Page
shows only from a certain role up (the Calendar's **Your other calendars** is
the owner's) says so in its `tabs.js` with `minRole`; the Page and the search
both read it, so the Tab's name is never shown to a role that cannot open it.
Nothing is listed twice for the search: it reads every Page's own `tabs.js`
and the settings list
([`adminSearchIndex.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/config/adminSearchIndex.js)),
which the browser loads the first time the search is opened.

### Adding a Page or a Tab

- **A Page** is one row in `ITEMS` in `adminNav.js`. The row of Pages, the
  drawer and the search pick it up. Its label is also its title and its
  address, and its sentence is the line under the title.
- **A Blade** is one row in `GROUPS`, with an icon for the side bar and the id
  of the Page it opens on. One of its Pages also goes on the contrast scan's
  list (see [Contrast](#contrast)); a test fails until it does. A new Blade
  name is a word the owner chooses.
- **Moving a Page to another Blade** changes the first value of its row in
  `ITEMS` and nothing else. Add `was: '<the old Blade's id>'` to the row, so
  the search still finds the Page by the Blade it left, and add the move to
  the test "names the Blade each moved Page left".
- **Tabs for a Page** are a `tabs.js` beside the Page's components that exports
  `TABS` and `resolveTab` (the shape the existing ones share), given to
  `HubTabs`. A test, `adminNav.test.js`, reads every `tabs.js` and fails if a
  page file writes a tab list of its own. The search finds the new Tabs with
  no other change, as long as the `tabs.js` exports the Page's route under a
  name ending in `_PATH`, or is in a folder named for the Page's id; a test,
  `adminSearchIndex.test.js`, fails when it can place a `tabs.js` on no Page.
  A Tab the Page hides below a role carries `minRole` in its `tabs.js`, and
  the Page filters on that, never on a list of its own.
- **A setting** that should be found by name is a row in
  [`settingsIndex.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/platform-settings/settingsIndex.js),
  with the address of the Tab it is edited on. The same row is shown on
  Platform settings → All settings.

## Colour

The portal has HCW's own colours, the same as the public site: near-white in
quiet layers, midnight blue for the main action and for the frame, and a soft
blue for what is chosen. There are two more kinds of colour. The first is
three status colours, used only where a colour tells you the state of
something (see [Status colours](#status-colours) below). The second is a
brand: wherever the portal names an outside organisation, product or service,
it may draw that brand's logo and colour (owner requests of 2026-12-24; see
"A brand's logo and colour" in the same section). The portal was plain grey
until the 2027 look; where this page says "grey", read the quiet neutrals in
the table below. There is a light
theme and a dark theme, switched by the sun or moon button in the side bar (at the top of a phone's screen).
The choice is the same saved choice the public site uses.

The values live in
[`index.css`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/index.css)
under `:root[data-admin]`. The sign-in gate puts `data-admin` on the page while
the portal is open, its sign-in screen included, and takes it off when it
closes, which is how the public site stays untouched. They reuse the token names the components already use
(`bg-card`, `text-muted-foreground`, `border-border`), so a component needs
no change to pick them up.

| Role | Token | Light | Dark |
|---|---|---|---|
| Canvas (behind everything) | `background` | `#F9FAFC` | `#121315` |
| Card and panel surface | `card`, `popover` | `#FFFFFF` | `#1A1C20` |
| Main text | `foreground` | `#191A20` | `#F4F6F9` |
| Secondary text | `muted-foreground` | `#52555E` | `#BBBDC4` |
| Border of a card, 1px | `border` | `#E4E6EC` | `#2D2F35` |
| Edge of a field, 1px | `input` | `#71747E` | `#8B8E98` |
| Quiet groups, and a hovered row | `muted`, `accent` | `#EDEEF3` | `#222429` |
| What is chosen in a list, a chip with words | `secondary`, `soft` | `#D6DFFA` | `#353E5F` |
| Main button | `primary` / `primary-foreground` | `#3D497B` / `#FFFFFF` | `#B8C6F2` / `#1E243F` |
| The frame | `rail` / `on-rail` | `#232B4C` / `#DDE4F9` | `#3D497B` / `#EEF2FF` |
| The open place on the frame, and the Admin tag | `pill` / `on-pill` | `#B9C7F3` / `#191A20` | `#DDE4F9` / `#191A20` |

### Contrast

Text must reach a contrast ratio of 4.5 to 1 against what it sits on (WCAG
level AA; the rule is explained on the W3C page
[Understanding Contrast (Minimum)](https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html)).
The ratios below are worked out from the WCAG formula:

| Text | On | Light | Dark |
|---|---|---|---|
| Main text | the card | 17.4 | 15.8 |
| Secondary text | the card | 7.4 | 9.1 |
| Secondary text | the quiet fill | 6.4 | 8.3 |
| The chosen row's text | the soft fill | 10.4 | 8.2 |
| The main button's text | the button | 8.6 | 9.0 |
| The frame's words and icons | the frame | 10.9 | 7.7 |
| The open place | its fill | 10.4 | 13.7 |
| The open place's fill (3 to 1 is enough) | the frame | 8.2 | 6.8 |
| The edge of a field (3 to 1 is enough) | the card | 4.7 | 5.2 |

The automated check is a script that opens the built site in a browser in
both themes and fails on any contrast problem the checker can judge (the
limits are listed below). It also signs in to seven admin
Pages, at least one from every Blade (the table below lists them), with the
browser tests' pretend sign-in (a stand-in for the Microsoft
sign-in page that answers locally, so no real account or network is used). For
that, the site has to be built with the tests' placeholder sign-in settings,
which `npm run a11y:build` does; a plain `npm run build` has none, and the
admin Pages then fail with a hint to use `a11y:build`. From the `frontend`
folder, in PowerShell, build and serve it:

```powershell
npm run a11y:build; npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

That window now stays busy serving the site. When it prints a line with
`http://127.0.0.1:4173/`, open a second PowerShell window in `frontend` and
run the scan:

```powershell
npm run a11y:contrast
```

The scan opens 168 pages: 77 public pages and 7 admin Pages, each in both
themes. On 2026-12-01 four full runs of the 160 pages it had then took
between 4 minutes 29 seconds and 4 minutes 43 seconds, measured on one
Windows computer, and on 2026-12-05 a run of all 168 took 4 minutes 3
seconds on a Linux computer; allow longer on a slower one.
A clean run ends
with `Contrast violation nodes: 0` and no line starting `FAIL` or
`Route errors`. The line after it, `Contrast the checker could not decide`,
is a count and not a failure; the limits below say what it means. If the scan
cannot reach the site it lists every page under
`Route errors`; check that the first window is still serving. A page that
shows no text at all when it is checked (blank, or still loading) is listed
there too, so an empty page cannot pass. This build is for checking
only: it points at no real sign-in or server, so do not deploy it, and run
`npm run build` again before anything else uses `dist`.

**Which admin Pages are scanned.** One from every Blade (owner decision
2026-12-01,
[#1953](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1953)):

| Blade | Page scanned | What is on it when it is checked |
|---|---|---|
| Home | Home | "Waiting for you" with a row of each priority, every place with its count, the kinds, and the site today |
| Pipeline | Review queue | The filters, the Forge form and the forged-today count, and four item cards carrying every chip (each source, a publish target, a forge grade, a "sent from" chip) |
| Enhanced | Labs | The catalogue table: every lab, its chips, links and buttons, under a header that says the lab agent is healthy |
| Creative | Image gallery | Two pictures with their tags, and the filters |
| Amplify | Calendar | The month with an item of every kind, one that failed and two that clash |
| Spotlight | Certifications | The figures, the search and issuer filter, and a card of each kind (featured, expiring, expired, hidden) |
| AI | Agent vault | Both agents’ cards, one working and one paused |
| AI | AI engine | The Priority list, the on/off switches, and a provider card in each state (connected, error, untested, switched off) |
| Platform | Health | The pulse line with its last beat, every Overview card with numbers (a failed job, a refused agent key, a missing backup container), and the archive card with its switch off |

The list is in
[`contrast-pages.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/e2e/fixtures/contrast-pages.js),
beside the pretend sign-in. Three things about it are worth knowing:

- **The records are made up.** The pretend sign-in answers every request
  with nothing, so a Page that lists stored records would show only its
  "nothing here yet" line. Every scanned Page is given a few invented
  records in that file, enough to draw each state. (The five AI providers
  keep their real names, because the vendor badge beside each is looked up
  by the provider's own id. The Labs
  table comes from a file in the repository; the made-up record there is the
  lab agent.) Home, the Review queue and Health were checked with
  nothing stored until
  [#2041](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2041)
  gave them records, so their tables and chips were never drawn before.
- **The scan waits for every part of the Page, and refuses a Page that is
  not as planned.** A Page makes several requests, and each fills a
  different part of it. So each Page lists, for every request it makes,
  something only that answer draws: a table row, a card, a switch, a count
  in the header. The scan waits for all of them. It
  then looks for three more things: a spinner still turning inside the Page,
  a message nobody planned (an error box or a status line; a Page that is
  meant to show one says how many, and none does today), and a scrolling
  area inside the Page that still hides some of its content. Any of these
  puts the Page under `Route errors`, with the reason in words. This was
  tried on 2026-12-01: each answer the list gives was made to fail in turn,
  17 cases over the seven Pages in each theme, and every one put its Page
  under `Route errors`. (That trial was before Home, the Review
  queue and Health had records; since #2041 they too list what each of their
  requests draws.)
- **The whole Page is checked, not just the first screen.** An admin Page
  scrolls inside a frame one window tall, and the checker skips text that is
  scrolled out of view. The scan makes its window as tall as the Page first.

A test,
[`axe-theme-scan.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/scripts/axe-theme-scan.test.js),
reads the Blades from `adminNav.js` and fails when one has no Page on the
list. A new Blade therefore needs a scanned Page before it can merge.

Four limits to know about:

- **One Page in each Blade, and only the Tab it opens on.** A clean run does
  not prove every Page or every Tab; the rest are checked by the browser
  tests and by hand.
- **Only what is drawn.** A dialog, a hover colour or a message that appears
  after a press is not opened. That includes the notice the admin frame
  shows when the owner's calendar alerts cannot be read ("Calendar alerts
  could not be loaded just now"). The scan answers that request with "no
  alerts", so each Page is checked as the owner normally sees it, and the
  notice itself is not checked on any Page.
- **"0 contrast problems" counts what the checker could decide.** Text that
  sits over a picture or a gradient has no single background colour, and a
  single letter is too short for the checker to be sure it is text. It marks
  both "could not decide". Such text is not failed, and the scan prints how
  many pieces there were, for the admin Pages and for the public pages. On
  the admin Pages they are five single letters on vendor marks (the AI
  engine's provider badges, so ten across the two themes). Those were worked
  out by hand in both themes and pass; the lowest is 4.64 to 1.
  The public pages have many more (7,376 in a run on 2026-12-01, and 8,076
  on 2026-12-05 once the four routes below were added). The owner chose to
  list them, not fail on them
  ([#2041](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2041)):
  the scan's report gives each one by element with the reason in plain
  words, and also names each scrolling box whose hidden part the checker
  could not reach.
- **The public routes on the scan's list, not every public route.** Since
  #2041 the list has `/docker`, `/docker/education`, `/vmware/education` and
  `/ansible/education`, but the VMware and Ansible landing pages and the
  three providers' blog and code pages are still not on it.

Anything else the checker reports that is not contrast is listed under
`Other violation nodes` and does not fail the run. On 2026-12-05 that count
was 0; the 88 it had been (the Calendar's month grid, whose day cells sat in
no row, and a marker on Certifications whose spoken name was on an element
with no role) were fixed in #2041.

An older browser test, `frontend/e2e/contrast.spec.js`
(`npm run a11y:contrast:e2e`), checks a shorter list of public pages for
contrast only. It is not run in CI, and it no longer opens any admin Page:
its three admin checks ran before the Page was drawn, so they were removed
in #2041 and the admin Pages are checked by this scan alone.

### Status colours

Grey is for everything that is only there to look nice. A colour is used in
one case: when it tells you the state of something. There are three such
states, called tones, and each has one definition for the whole portal.

| Tone | What it means | Examples |
|---|---|---|
| `ok` | Healthy, done, live | A service that answered, a finished pipeline stage, "Published" |
| `warn` | Needs attention, waiting, stale | A list that is cut short, a check that could not run, a cost that is unknown |
| `bad` | Failed, an error, or an action that destroys something | A failed save, a rejected item, the delete button |
| `neutral` | No state to show | Everything else. It is the grey secondary text, not a colour. |

There is no fourth "information" colour. A note that is neither good nor bad
is `neutral`, with an icon and words. The Cost page's "information" alerts
are drawn this way, with their title in ink.

Grey must not stand for two things at once. A budget bar is `ok` until three
quarters is spent, `warn` from there to nine tenths and `bad` above, and it
is grey only when there is no budget to measure against.

Four habits follow from "a colour means a state":

- **A count takes a colour only when it is above zero.** "Failed 0" is plain
  ink; "Failed 1" is `bad`. Health's
  Published, Skipped and Failed figures and Search insights' Indexed, Error
  and Unknown totals work this way. A good count follows the rule too:
  "Indexed 0" is plain ink, not green.
- **A kind or a type is a label, not a state.** A content type (blog,
  framework), a difficulty and the issuer of a certification are all the
  same grey. Each is told apart by its icon and its word.
- **The calendar is the one place where the sort of thing has a colour**
  (the owner's calendar design, approved 2026-12-28). A month holds many
  things at once, so a **shape** says whether your time is taken and a
  **colour** says what sort of thing it is:

  | Shape | Means | | Colour | Means |
  |---|---|---|---|---|
  | Solid | Your time is taken | | Midnight blue | Talks |
  | Dashed | Held until you hear back | | Plum | Exams |
  | Flag | A date to remember, the day stays open | | Teal | Runs out or closes |
  | Quiet grey | The site does it by itself | | Green | Events you attend |
  | | | | Terracotta | Meetings booked with you |

  Reminders are a grey flag. The colours are the `--cal-*` tokens in
  `styles/calendar.css`, used through the classes `lib/calendarLook.js`
  gives, and never on another Page. `calendar-colours.test.js` works out
  their contrast in both themes. A colour is never the only sign: the kind's
  word is in every item's name. Two states keep their status colours, each
  with a mark of its own: a failed item is `bad`, with a dashed edge and a
  crossed circle, and two items at the same time each get a `warn` triangle.
- **An event's own colour is the one colour a person picks.** The owner gives
  an event on the Events page a colour so its entries on the Calendar (the
  event, its trip and its reminders) can be told apart at a glance (#2228).
  It is drawn only as a dot or a coloured edge beside the event's name, which
  is always printed too, so the colour is never the only sign and never a
  state. The classes are kept in one file, listed in `admin-colour.test.js`.
- **The year box has the colour of its year.** On the Session Catalog, the year
  a talk was created is in a small filled box, as on the owner's own sheet: 2025
  red, 2026 green, 2027 yellow with dark words (owner decision 2026-12-28,
  [#2451](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2451)). It
  says which year, never a state, and the year is always written in it. A year
  with no colour chosen is grey. The map is one file,
  `pages/admin/sessionCatalog/yearColors.js`, listed in `admin-colour.test.js`.
- **A brand's logo and colour.** Owner requests of 2026-12-24: first the
  logos on Ambassador, then "add more color to the page, update the
  standard", then the same across the whole portal ("see where icons would
  be a good fit, replace generic icons when possible, add color where
  possible"). A brand here is an outside organisation, product or service
  that a screen names: a cloud, a technology, a social network, an AI
  service, a certification issuer, a service the site connects to. Wherever
  one is named, the portal may draw its logo and its colour, kept to these
  rules:
  - **The logo replaces a generic icon, never a meaning.** Where a line icon
    stood in for a brand (a cloud for a cloud provider, a robot for an AI
    service), the brand's logo takes its place. An icon that says what a
    thing *does* (a bell on Reminders, a microphone on a voice card) stays.
    The logo is a picture file, so it keeps the brand's colours; one that is
    near black has a second file for the dark theme.
  - **Four shapes, one for each place.** A square tile beside a name
    (`OrganisationLogo`: Ambassador, the Integrations cards and tiles, the AI
    engine's service and server cards, a Health check). A chip with the logo
    before the words (`BrandChip`: the provider on every Pipeline list, a
    technology, a certification's issuer, a Link hub network). A bare logo in
    a line or a heading (`LogoMark`, and `logoIcon` where a heading takes an
    icon). And the vendor pill (`IntegrationBadge`), which shows the logo in
    place of its letter where a file exists and takes the list's colour, so
    a pill and the card edge beside it are one colour.
  - **The colour** is drawn four ways and no other: a 4px left edge on a row
    or a card, a soft wash behind the name (the colour at 8%, fading out),
    the ring of a logo tile, and the edge and faint ground of a chip (the
    colour at 55% and at 10%). The inside of a tile stays the page's own
    colour, so the logo is on a plain ground.
  - **It is never text and never a state.** Words, icons, chips and buttons
    on a coloured row stay as they are everywhere else, and the status
    colours keep their meaning. The organisation's name is always printed,
    so neither the logo nor the colour is the only sign of whose it is. A
    thing that is switched off keeps its colour: the colour says whose it
    is, and the "Disabled" chip says it is off.
  - **A name the list does not have stays grey**: the first letter of its
    name in a grey tile of the same size, or a grey chip with its words
    alone, with no edge and no wash. A service that is the site's own (the
    agent keys, the lab host's own checks) has no brand and keeps its line
    icon.
  - **Each colour has a value for each theme.** A brand colour that is near
    black is drawn near white on the dark theme, the way its logo is. A
    brand colour that is light (an orange, a light blue, a bright green) is
    drawn darker on the light theme: the same hue, taken down until it
    reaches 3 to 1 against the light canvas (owner request 2026-12-24, after
    the first version kept such colours as they were and their edges were
    hard to see). The dark theme keeps the brand's own value. A test holds
    every colour to at least 3 to 1 against the canvas of its theme, which
    is the figure WCAG asks of a drawn part that carries meaning. Only the
    edge, wash, ring and chip take the darker value; the logo is a picture
    file and is never recoloured. The wash does not cost the text its
    contrast: the grey secondary text on the wash is at least 6.1 to 1 in
    both themes (worked out on 2026-12-24 with the lighter values, and a
    darker wash colour at 8% changes it by less than 0.1).
  - **Where it lives.** The logos and colours are one list,
    `lib/organisationLogos.js`, read by name. Its `ALIASES` hold the other
    spellings a screen may use (a service's id, a longer name), so a brand
    has one logo and one colour however it is spelled. The shapes are in
    `components/admin/shared/` (`OrganisationLogo.jsx`, `BrandChip.jsx`).
    The ways of drawing are the `org-row`, `org-card`, `org-tile` and
    `org-chip` rules in `index.css`, under `[data-admin]`. An admin file
    never writes one of these colours itself; it asks `organisationAccent`
    for the class and the values. Each file under `public/icons/brands/`
    and `public/icons/organisations/` names where it came from.
  - **Adding a brand** is one entry in that list with its file, plus its
    colour; a test fails when a name has a logo and no colour, when a file
    is missing, or when a colour is too faint on either theme. A brand with
    no file yet keeps the earlier look (a letter, or its line icon) until
    its file is added.
    A logo that a vendor serves only as a picture (a PNG) is kept as that
    picture inside an SVG file, so it can carry the same first line saying
    where it came from.
  - **What is still refused.** A picture character (an emoji), a palette
    colour class in an admin file, and a brand colour used as text or as a
    state. A Page's own name and its place in the menu stay unbranded: no
    Page is named or coloured for a vendor.
- **A stored setting is a kind, even when it sounds like a state.** On
  Speaking, "On your site" means the talk's switch is on and its status lets
  it show. The public page has it from the next publish. So "On your site" and
  "Not on your site" are grey, with an open eye and a crossed eye, as "Hidden"
  is on a certification. On
  Ambassador's Settings tab, "Enabled" and "Disabled" say whether a program
  is offered, which is a switch the owner sets: both are grey, with a tick
  and a crossed circle. On the Labs catalogue, "Available" and "Not yet listed" come from a field
  set by hand in the catalogue file: both are grey, with an open eye and a
  crossed eye. A provider or a tool server that is switched off on the AI
  engine has a dashed edge, and the switch itself says which way it is set.
  A grey chip of this kind is drawn with
  `components/admin/shared/SettingChip.jsx`, which takes the word and the
  icon and never a state colour.
- **A chosen, pressed or edited thing has an edge and a mark, not a shade.**
  A grey fill is about 1.1 to 1 against the page, which nobody can see. The
  chosen day on the Speaking calendar has a dark ring, the version being
  read in Doc vault has a dark edge and a tick on its View button, a chosen
  social account has a dark edge and a tick. A button that stays pressed also carries `aria-pressed`, so a
  screen reader says what the edge shows.
- **Something busy says so in a word.** A tile with a request under way
  shows a "Working…" chip with a spinner. Fading the tile also fades any
  state badge on it, and a dashed edge or a busy cursor is too faint, or
  missing without a mouse, to carry it alone. Busy is not a warning: a lab
  job an agent is running is a grey chip that says "claimed", the same grey
  as one that is waiting, because neither needs anyone's attention.
- **Never set up is grey; needs reconnecting is a warning.** A connection
  nobody has made yet is "off", which is grey: "Not connected" on a tool
  server that was never signed in to, and on the Recording hub before any
  token is stored. One that was there and has lapsed needs someone, so it is
  `warn`: "Sign-in expired", a server whose token was refused, and the
  Recording hub's "Not connected" once a token or a renewal is on record.
- **A failed renewal of something that still works is a warning; it is a
  failure once the thing has stopped.** A model list that could not be
  refreshed still offers its models, and a token that could not be renewed
  still works until it expires: each is `warn`, with a triangle and the
  words "refresh failed". The same line is `bad`, with a crossed circle,
  once the connection it belongs to is no longer connected.
- **The filled ink chip is kept for "Offline".** A solid chip in the page's
  ink colour with an unplugged icon means "it did not answer"; a lab agent
  that has gone silent is drawn with it, as a service is on Health. Nothing
  else is a filled ink chip, so a kind such as "Subscribed" or "runs today"
  is an outline.
- **A stage takes its tone from what it is waiting for**, read from the
  status tables in `lib/status.js`: In Review is waiting for a decision
  (`warn`), Live is done (`ok`), and a draft is `neutral`.
- **Nothing with a status colour is faded.** An opacity (`opacity-70`, or a
  colour cut down such as `text-bad/70`) lowers the contrast of everything
  it covers. A failed calendar item inside a cell faded to 70% was about 3.6
  to 1. Show "over" or "outside the month" in the secondary grey instead,
  and show "off" with a dashed edge, not at part strength.

Each tone has three values: the text colour (also used for icons and dots),
a soft background, and a border. They live in
[`index.css`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/index.css)
under the comments `status: light` and `status: dark`. They are written as
hue, saturation and lightness, the way the rest of that file writes a colour;
the table shows the same values as hex codes.

| Tone | Part | Class | Light | Dark |
|---|---|---|---|---|
| `ok` | Text | `text-ok` | `#166434` | `#4ADE80` |
| `ok` | Soft background | `bg-ok-soft` | `#F2FDF5` | `#0F291A` |
| `ok` | Border | `border-ok-border` | `#85EFAC` | `#166434` |
| `warn` | Text | `text-warn` | `#91460D` | `#FBBD23` |
| `warn` | Soft background | `bg-warn-soft` | `#FFFBEB` | `#2D220B` |
| `warn` | Border | `border-warn-border` | `#FCD44F` | `#91460D` |
| `bad` | Text | `text-bad` | `#BA1C1C` | `#F87272` |
| `bad` | Soft background | `bg-bad-soft` | `#FEF1F1` | `#301212` |
| `bad` | Border | `border-bad-border` | `#FCA6A6` | `#981B1B` |

Every text colour reaches 4.5 to 1 on the surfaces a status colour is used
on. The table has the four main ones: the card, the canvas, the hover fill
and the tone's own soft background. Two more are checked by the same test:

- another tone's soft background (a note in `warn` on a row tinted `bad`):
  5.83 to 1 at worst in light, 5.65 in dark;
- the grey fill at half strength, `bg-muted/50`, over the card or the canvas
  (a day outside the month on the calendar): 5.84 at worst in light, 5.93 in
  dark.

The sign-in screens use two of them: a failed sign-in, and a refused attempt to
set up the first administrator, are `bad`; a granted one is `ok`.
[`admin-colour.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/admin-colour.test.js)
holds both colours to 4.5 to 1 on the public site's card and canvas too, in
both themes.

These ratios come from the WCAG formula, worked out from the values in
`index.css`:

| Theme | Text | On the card | On the canvas | On the hover fill | On its own soft background |
|---|---|---|---|---|---|
| Light | `ok` `#166434` | 7.23 | 6.92 | 6.24 | 6.93 |
| Light | `warn` `#91460D` | 6.81 | 6.52 | 5.87 | 6.56 |
| Light | `bad` `#BA1C1C` | 6.42 | 6.15 | 5.54 | 5.83 |
| Dark | `ok` `#4ADE80` | 9.79 | 10.67 | 8.91 | 8.91 |
| Dark | `warn` `#FBBD23` | 10.08 | 10.98 | 9.17 | 9.22 |
| Dark | `bad` `#F87272` | 6.21 | 6.76 | 5.65 | 6.26 |

The surfaces are the ones in the first table on this page: the card is
`#FFFFFF` in light and `#1A1C20` in dark, the canvas `#F9FAFC` and `#121315`,
and the hover fill `#EDEEF3` and `#222429`.

A solid fill (a small dot, or a count in a filled circle) uses the text
colour as its background, with the canvas colour as the text on it. That
pair is the "on the canvas" column read the other way round, so it has the
same ratio.

**A status colour is not used as text on three fills:** the frame, a filled
main button (`bg-primary`) and the ink chip (`bg-foreground`, the "Offline"
badge). On the button and the chip it is too faint: 1.19 to 2.7 to 1 in the
light theme, and 1.0 to 2.54 to 1 in the dark one. The frame keeps to its own
colours, so that a colour there never reads as a state.
Show a state on one of those with its word and an icon in that fill's own
text colour. The test below refuses a line that puts `text-ok`, `text-warn`
or `text-bad` beside `bg-primary`, `bg-rail` or `bg-foreground`.

**The delete button and error text use the `bad` colour.** In the portal the
`destructive` token points at `bad`, so there is one red. This also fixed two
pairs that were too faint: the site's dark-theme red (`#7F1D1D`) was 1.77 to
1 as text on the dark card, and the light-theme red was 4.49 to 1 on white.
Because `bad` is a light red in the dark theme, the label on a delete button
is dark there (`#121315` on `#F87272`, 6.76 to 1); in the light theme it is
white on `#BA1C1C`, 6.41 to 1.

#### The two rules

1. **Decoration is grey.** An icon, a chip or a card that was blue, purple or
   teal only to look different is now `text-muted-foreground`,
   `text-foreground`, `bg-muted` or `border-border`.
2. **Colour is never the only signal.** A state shown in a colour also has
   its word, or an icon, beside it. A line in the editor's comparison view is
   marked `+`, `−` or `~` as well as tinted, and a finished pipeline stage
   has a tick and says "done" to a screen reader.

#### How to use a tone

Name the state, not the colour. `toneClasses` in
[`lib/status.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/lib/status.js)
takes a tone and gives back the classes:

```jsx
import { toneClasses } from '@/lib/status';

<p className={`rounded-md border p-3 text-sm ${toneClasses('warn').box}`}>
  The first 50 items are shown.
</p>
```

| Key | What it gives | Use it for |
|---|---|---|
| `text` | The text colour | A coloured word or an icon |
| `bg` | The soft background | A tinted row |
| `border` | The border colour (add `border` for the width) | An outlined box |
| `box` | Border colour, soft background and text together | A chip or a notice |
| `dot` | A solid fill | A small dot or a bar |
| `solid` | A solid fill with text that reads on it | A count in a filled circle |

A tone it does not know gets the `neutral` classes, so a typing mistake shows
up grey and never as a missing style.

Two components already do this for you:

- [`StatusBadge`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/shared/StatusBadge.jsx)
  draws a status as a chip with its icon and its word. Use it for anything
  from the status tables in `lib/status.js`.
- [`Badge`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/ui/badge.jsx)
  takes `variant="ok"`, `"warn"` or `"bad"` for a plain chip.

Do not write a palette colour (`text-amber-700`, `bg-sky-50`) in an admin
file, and do not write a colour as a value (`#6366f1`, `rgba(…)`,
`text-white`).

**Charts take their colours from the tokens too.** A chart cannot use a
class, so it is given the token itself. One drawn as SVG (the bar chart on
the AI engine's Usage tab) takes `hsl(var(--muted-foreground))`. No admin page
draws a chart on a canvas today; one that does must read the token while the
page runs, and again when the theme changes.

**A chart with two series tells them apart by drawing, not by colour.** On
Search insights the clicks line is solid ink and the impressions line is
dashed grey, and the stacked bars are solid for "indexed" and an outline for
"not indexed". Each series says which it is in its name ("Impressions
(right, dashed)"), and the legend draws it the same way.

The chart library writes each name in the legend, and each row of the box
that appears on hover, in that series' own colour. A series drawn in a pale
fill then has a name nobody can read: "Not indexed" came out at about 1.1 to
1 on a white card. So a chart whose series has a pale fill draws its own key
(`BarKey` in `search-console/IndexingTab.jsx`), with every name in ink and a
small sample drawn the way the bar is, and sets the hover box's text colour
itself.

The colours a chart needs are in one file,
`frontend/src/components/admin/shared/chartTheme.js`: ink, grey, the axis
labels and the hover box. A new chart imports them from there, so it is grey,
follows the theme, and its hover box is readable in both themes (the chart
library's own box is white in the dark theme too).

**Tick boxes, radio buttons and sliders take the main button colour.** The
browser draws these itself, in its own blue unless told otherwise. One rule in
`index.css`, `accent-color` under `:root[data-admin]`, gives them the portal's
main button colour in both themes. It applies to every admin Page and to
nothing on the public site. A form needs no class for it, and no admin file
writes one.

**One scrim for a box drawn over the page by hand.** The shared `Dialog`
dims the page behind it. Three older boxes are drawn without it (the
Recording hub's Route box, "Delete this certification?" and a picture
enlarged on the blog review board). They use one token, the class
`bg-scrim`: black at 60% in both themes. They used the side bar's colour before,
which in the dark theme is almost the page's own colour (1.03 to 1), so the
page behind was not dimmed at all. A new box uses the shared `Dialog`; if it
cannot, it uses `bg-scrim`, never the frame's colour.

**A picture character (an emoji) is a colour too.** It brings its own colours
and cannot be made grey. The AI engine drew one beside each provider's name;
each provider now has the same grey icon, and the Playground's two mode
buttons are words only. Use an icon from the icon set, which takes the text
colour, and not a picture character. The test below refuses one in an admin
file. A plain tick (✓), a plain arrow (→) and the marks ©, ® and ™ are
ordinary text and are not refused.

**Standing advice is plain.** A box that is on the page whatever is happening
(how to recover a connection, what a setting does) is not a state, so it is
grey with ink text. The Recording hub's "If the Library stops working" box is
an example. A box takes `warn` or `bad` only while the thing it describes is
true now.

#### Every admin folder is converted, and the test that holds it

A test,
[`admin-colour.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/admin-colour.test.js),
reads every source file (not the tests) in four folders: `components/admin`,
`pages/admin`, `components/ui` (the shared building blocks) and
`features/editor` (the article editor, which only the portal opens). On
2026-11-30 that was 640 files. No folder is left out. In every file it fails
on:

- a palette colour on any class, such as `text-amber-700` or
  `border-l-blue-500`;
- a colour written as a value: white or black as a class, a hex code (at the
  start of a string or further inside one, as in `'1px solid #e5e7eb'`),
  `rgb()` and the like given numbers, or a colour given by its name to
  something that takes a colour (`fill="red"`, `color: 'white'`);
- a colour class whose colour name the stylesheet does not define, such as
  `text-slate-blue`: a `text-`, `bg-`, `border-`, `ring-`, `fill-` or
  `stroke-` class is accepted only when its name is a `--color-*` line in
  `index.css` or one of Tailwind's words that are not colours (`text-sm`,
  `border-dashed`, `bg-cover`). Such a class colours nothing today, and
  would bring colour back the day someone defined it (#1979);
- a picture character (an emoji).

**The count is zero.** By the test's own count the admin folders hold no
palette colour class. The portal was converted in four passes on 2026-11-30;
the last seven folders (AI engine, Recording hub, Labs, Interviews, Newsletter
hub, Ambassador and Listen & Learn) held 558 palette colour classes in 40
files before the fourth pass.

While the work was under way the test carried a list of the folders still to
do, and skipped them. That list was taken out when it became empty, not kept
as an empty list: a way to skip a folder that is one line away is a way
someone will use. Three small checks stand in its place, so the test cannot
pass by reading nothing or by leaving a folder out: it must find at least 500
files; it must read at least one file in every folder directly inside each of
the four; and every folder under `src/features` must be one of the four or
be listed in the test with the reason it is not read.

The same test holds three more things:

- the contrast ratios above, worked out from `index.css`, each at 4.5 to 1 or
  better;
- every status and tab-strip token still has its line in the stylesheet's
  theme block, because a missing line makes no error: the class just stops
  colouring anything;
- the tab strip names the look's own roles and no colour of its own (see "The
  shared tab strip" below).

To run it, from the `frontend` folder, in PowerShell:

```powershell
npx vitest run src/admin-colour.test.js
```

A clean run ends with a line starting `Tests` that has a number passed and no
number failed. A failure names the file and the colour it found.

**What the test cannot see.** It reads the text of the admin files and
nothing else. A colour can still reach an admin Page two ways:

- **From a shared file outside the admin folders.** The issuer chip on
  Certifications took a colour for each issuer from
  `frontend/src/lib/certIssuers.js`. That was an oversight, found by opening
  the Page in a browser, not by the test. The chip is grey now and the
  colours are out of that file; `admin-tones-slice3.test.jsx` holds the chip
  grey for every issuer, and `admin-tones-slice3-review.test.jsx` holds the
  list free of class names.
- **As data while the page runs.** A colour stored in a record or sent by the
  server is not in any source file.

So a new or changed Page is also looked at in a browser, in both themes, and
a class name that comes from a shared file gets a test of its own.

The decisions each pass took are held by four more test files beside the
first, each drawing the real component and looking at what it draws:
`admin-tones.test.jsx`, `admin-tones-slice3.test.jsx`,
`admin-tones-slice3-review.test.jsx` and `admin-tones-slice4.test.jsx`.

**Six colours are kept on purpose inside the admin folders.** Each is a
line in the test's `ALLOWED_VALUES` list with its reason, and a line there is
a decision, not a way round the rule:

- A vendor's mark keeps the vendor's own brand colour
  ([`IntegrationBadge`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/shared/IntegrationBadge.jsx)).
  It is the vendor's colour to choose, not ours. The "Powered by" chip
  beside a vendor's name also takes a pale tint and an edge of that colour.
  The letter on the mark is black or white, whichever is further from the
  mark's colour, so it reaches 4.5 to 1 on every mark in both themes (a
  white letter on every mark left three under that line).
- The dimmed backdrop behind a dialog is black in both themes. A theme token
  would turn it white in the dark theme.
- The frame round the Telegram QR picture on Platform settings is white in
  both themes, because a code is scanned against white.
- A social network's mark on Social hub keeps that network's brand colour.
  The colour is on the mark only: the card, the chip and the words beside it
  are grey, and a chosen account is shown by a dark edge and a tick.
- The Second Brain map keeps its four colour schemes (Cloud, Paper, Warm and
  Night), a colour for each subject and a colour for each kind of note. They
  are a setting the owner picks under Appearance, so the map is a drawing
  with its own look and not part of the portal's frame. A note's kind is
  never told by colour alone: each dot carries a small picture of its kind,
  and the legend under the map, the details panel and the list beside it say
  the word. A subject's name stands above its area. Until the
  owner picks a scheme the map follows the portal's theme; a picked scheme
  stays when the theme changes, so a light one stays light in the dark
  theme. The buttons and panels around the map are grey like every
  other Page.
- The frame a newsletter's email is shown in (`newsletter/EmailFrame.jsx`,
  used for an issue's preview and for a sent issue on the Published tab) is
  white in both themes. The email carries its own colours and is written for
  the white page a mail program gives it.

**Four more arrive from outside the admin folders, also on purpose.** Each is
a preview of something the public site draws, so it uses the public site's
own component and styles and is not part of the portal's frame:

- The article preview in the editor and on Drafts
  (`features/editor/components/PreviewPanel.jsx` and
  `pages/admin/drafts/DraftEditor.jsx`) reads
  `frontend/src/lib/articleStyles.js`, which holds 29 palette colour classes
  on 12 lines, and draws the article's own blocks with
  `components/modules/InlineModules.jsx` and
  `components/shared/CodeBlock.jsx`.
- The signup form preview on Newsletter hub's Settings tab
  (`newsletter/NewsletterSignupFields.jsx`) draws the public site's own
  signup box, `components/shared/NewsletterSignup.jsx`.
- The blueprint diagram on the architecture review board
  (`components/admin/ArchitectureReviewBoard.jsx`) draws the public
  `components/widgets/InteractiveDiagram.jsx`, whose hotspot dots are blue
  with a white edge.

This list was made by reading what every admin file imports from outside the
four folders (and what those files import in turn) and keeping the ones that
both hold a colour and are drawn on an admin screen. A file that is imported
only for a word or a constant is not on it.

The three boxes drawn over the page by hand are dimmed with the scrim token
(see "One scrim" above), so they needed no entry of their own.

**Adding a screen without breaking the test.** Write it grey from the start:
`text-foreground` and `text-muted-foreground` for words and icons, `bg-card`,
`bg-muted` and `border-border` for surfaces. When something has a state, name
the state and let `toneClasses`, `StatusBadge` or `Badge` pick the colour,
and put the state's word beside it. Show a chosen thing with an edge or a
filled button and `aria-pressed`, show "off" with a dashed edge, and never
fade something that carries a state. Draw a setting with `SettingChip`, an
icon and its word. Take a chart's colours from `chartTheme.js`, use the
shared `Dialog` for a box over the page, and use an icon where a picture
character would have gone. Then run the test above, and open the screen in a browser in
both themes. If the screen truly needs a colour of its own (a vendor's mark,
a preview of something drawn elsewhere), add its file to `ALLOWED_VALUES`
with the reason in one sentence, and say so in the pull request; do not add a
folder to skip.

#### The shared tab strip

The tab strip in `components/ui/tabs.jsx` is drawn by the public site and by
the portal. Its colours are six `tabs` tokens in `index.css`, the same in
both: a quiet group, with the open tab as a card on it. It is for a choice
inside one card. A Page's own Tabs are `HubTabs`, words with a line under the
open one.

#### The switch

The on/off switch
([`switch.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/ui/switch.jsx))
is only drawn in the portal. On is a track filled in midnight blue.
Off is a pale track with a grey edge. So the two differ in shape, filled or
outlined, as well as in which side the knob is on. The knob has its own
colour in each state, and stands out from its track by at least 6.4 to 1 in
both themes.

## Spacing and cards

- **The site's one spacing scale and its sizes**, from the
  [Site design system](site-design-system.md#spacing). A card has 24px inside
  (16px on a phone, where it sets its own padding), a button is 48px tall and
  44px in a row, and a field is 48px, each before the portal's 90%
  ([Size](#size)).
- **A paragraph adds no space of its own, on a Page that has had the spacing
  pass.** The site's base style gives every paragraph (a `<p>`) 16px of space
  underneath, which the public pages rely on. In the portal the gap between
  two things should come from the box they sit in (`space-y-4`, `gap-4`), so
  on a tidied Page a paragraph switches that 16px off. Which class does it
  depends on the box:
  - in a box that spaces its own children with a gap (a grid, or a row or a
    column with `gap-*`), `mb-0`;
  - in a `space-y-*` box, `last:mb-0`. There the gap between children is
    itself a bottom margin, so a plain `mb-0` also takes away the box's own
    gap after that paragraph. `last:mb-0` only removes the stray 16px when
    the paragraph is the last thing in the box, which is what a box with
    padding of its own wants;
  - in a plain box with no gap of its own, switching the margin off leaves
    nothing between the paragraph and what follows it. Give the box a gap
    class, or keep a small margin on the paragraph (`mb-2`). "Loading
    drafts…" above the Drafts list touched the first row until it was given
    the 8px the list keeps between its rows.

  Without the rule a hint under a field pushes the next field 16px further
  away than a field with no hint, and a box that ends in a line of text has
  16px more at the bottom than at the sides.

  This was applied to the Pages tidied in
  [#1951](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1951).
  **Shared parts switch it off themselves** (decided in
  [#2064](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2064),
  item 14): every paragraph a shared admin part draws carries `mb-0`, so a
  Page gets no stray 16px from one. Today that is the kind and idea-origin
  pickers (`TaxonomyPicker`), the hint under the address topic
  (`ArticleTopicSelect`), the shared empty box (`EmptyState`), the
  technologies hint (`TechnologiesField`), the "Reading the pipeline…",
  error and empty lines of `PipelinePieces`, the record picker's status line
  (`RecordPicker`) and the image picker's refusal line (`PickImageButton`).
  A test
  ([`paragraphSpacing.test.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/shared/paragraphSpacing.test.jsx))
  holds the first five; a new shared part with a paragraph does the same,
  and is added to that test.

  **There is no rule for the whole admin shell, on purpose.** One rule on
  the shell (every `<p>` inside `/admin` with no bottom margin) was weighed
  and turned down. The shell also draws previews of public content (the
  Drafts preview, the Editor's preview panel, the review boards' previews),
  and those must keep the public 16px so a piece looks as it will on the
  site; a shell rule would reach them unless each preview undid it, and no
  test could prove every one does. It would also change, in one go, every
  Page the spacing pass has not reached, without anyone looking at each.
  So the rule stays per paragraph: on a Page, the classes above; in a
  shared part, `mb-0` in the part itself.
- **Cards in a row are the same height; a grid of unlike cards is not
  forced to one height.** Each card fills its cell with `h-full`, so the
  cards in one row match. A strip of like tiles (figures, check cards) also
  puts `auto-rows-fr` on the grid, which makes every row as tall as the
  tallest card in the whole grid. A grid whose cards hold different amounts
  (the Integrations Directory, the AI providers on Cost) leaves
  `auto-rows-fr` off: with it, that grid had tall, mostly empty cards, and
  without it a row is only as tall as it needs (merged into one rule in
  [#2054](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2054),
  item 9).
- **Text never breaks the layout.** A label that may be long is cut on one
  line (`truncate`) or two (`line-clamp-2`), with the whole text in its
  `title`.
- **Borders are 1px**, in the `border` token, with rounded corners
  (`rounded-xl` on cards). A field's edge uses the darker `input` token.
- **There is one card.** The shared card
  ([`card.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/ui/card.jsx): `Card`, `CardHeader`, `CardContent`,
  `CardFooter`) has a 24px corner and 24px padding, in the portal as on the
  site. The portal's own smaller card (#2054) was retired with the owner's
  decision of 2026-12-28, so a preview of public content needs nothing special
  to look as it will on the site.
  - **A class a Page passes still wins.** `pt-0`, `pb-3` or `p-0` on a part of
    the card replaces that side, or all of the padding. A card with no header
    gets its top padding with `pt-6`.
  - **A box that sits flush in a card follows its inner corner.** Text boxes on
    the review boards fill their card edge to edge and are rounded to match.
    The card is not clipped (`overflow-hidden`) to do this, because that would
    cut off the box's keyboard focus ring.
- **Ids, addresses and code are monospace** (`font-mono`, IBM Plex Mono). A
  large figure is in the page's own font with digits of one width
  (`tabular-nums`), so figures still line up from card to card.
- **Sentence case, and a heading that looks like one.** No label is in capital
  letters or in spaced-out letters. A group's heading inside a card is 14px
  and half bold in the main text colour.
- **Content width.** A Page is as wide as a public page: the shell puts it in
  `page-width`, which sets the width and the space at the sides.
- **A Page sets no width of its own, and fills the column** (decided in
  [#2064](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2064),
  item 15). The column is the one place the width is set, in
  [`AdminLayout.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/AdminLayout.jsx).
  A Page's outer box carries no `max-w-*`, no `mx-auto` and no padding of
  its own, so every Page starts and ends on the same lines as its
  neighbours. AI engine, Mailing List, Doc vault, Forge Studio and the
  Editor list once set their own width; the spacing pass of #1951 and #2064
  took those off. A reading width
  (`max-w-prose`, `max-w-3xl` or similar) is fine around a block of long
  running text, such as a Page's description under its title, but never
  around the whole Page; such a block may be centred when its width is
  `max-w-prose` or a width in characters (`max-w-[65ch]`). A dialog, sheet
  or pop-over sets its own width as before; this rule is about Pages. A test
  ([`pageWidth.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/pageWidth.test.js))
  fails when an admin file centres a box under a width (`mx-auto` with a
  `max-w-*`), apart from the column itself and the sign-in screens drawn
  outside it.

### Rows

A list of things (talks, articles, decisions waiting, the archive) is one card
of rows, not a table:
[`Rows` and `Row`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/shared/Rows.jsx). Every row has the same
places in the same order: when, what it is, where it stands, and what you can
do.

- The name is the row's heading, so a screen reader can go from row to row.
- Where it stands is a status chip, then a word or two.
- A row has one or two buttons, and each names its row for a screen reader
  ("Edit Harbor Cloud Summit").
- On a phone a row folds into lines. Nothing is cut off, and nothing scrolls
  sideways.
- Above the rows are the search and the filter chips. A chip is offered only
  for something the list holds, so none leads to an empty list.

A table is still right for figures that are compared down a column, such as a
bill or a register of keys.

### A long form

The form for a talk is the pattern
([`EventForm`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/speaking-events/EventForm.jsx)):

- **It takes the whole page**, with the thing's own name as the title. Closing
  it goes back to the same place in the list.
- **Its parts are cards in the order a reader meets them.** Each says who sees
  it: "This is what the Speaking page shows", "Only you see this part".
- **A label is a plain word above the field, and one short line under it says
  what to put there.** Nothing about a field is behind a question mark.
- **What visitors get is shown beside the form**, as the site's own card, drawn
  from what is typed.
- **Save stays in view**, in a bar at the foot (`admin-savebar`) that also says
  whether anything is waiting to be saved. After a save, the page says whether
  visitors see the change yet, with the button that publishes it.

### Nothing here yet

An empty list says so in one line, with what to do next, in a quiet box from
the left edge
([`EmptyState`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/shared/EmptyState.jsx)). It is not a dashed
frame, and its text is not centred.

## Wording

The portal speaks the way the public pages do: plainly, to one person, in short
sentences. It says "you" and "your site".

- **Say what a thing is for, not how it is built.** "Add a talk", not "New
  manual entry". "Not on your site", not "display: false". A service's name
  (Azure, Sessionize) stays where the owner deals with that service. Words from
  the code (override, snapshot, enrich, sync, stored, upsert) do not.
- **A button says what it does**: "Update from Sessionize", "Delete talk". A
  question before something that cannot be undone names the thing it is about.
- **A message says what happened, then what to do.** "This was not saved: the
  server did not answer. Try again." Never a code alone.
- **Sentence case for every name**, Pages and Tabs included: "Review queue",
  "Doc vault". The first word of a Page's name keeps its capital inside a
  sentence, so it reads as a name. A few are names of their own and keep every
  capital: Forge Studio, Coder Corner, Listen & Learn, Second Brain and
  Community Days.
- **Blade names, Page names and card headings are three words at most**, and a
  Tab's label is four. "Review queue", not "Items waiting for review".
- **A card shows its label, its figure or state, and at most one action.** No
  paragraph of explanation inside a card.
- **A Page's own sentence is on the page, under its title.** What explains a
  card is one press away. A card's surface is for labels, figures and actions,
  and the sentence that explains them goes in an info card: a small question-mark button beside the thing it explains,
  which opens a short card
  ([`InfoCard`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/shared/InfoCard.jsx)).
  It opens on a press, so it works on a touch screen and by keyboard, and
  closes on Escape, on a press outside it, or when Tab moves focus away.
  The card is drawn on top of the Page, under its button. When the whole
  card does not fit under the button it opens over it instead, so the
  button and the label it explains stay in view; when neither side has room
  it takes the larger one. It is never taller than the room on its side (it
  scrolls inside itself). A dialog
  opened afterwards (the command palette, for example) and a toast message
  appear above it, and the card closes as soon as focus moves to anything
  else, which is what an opening window does. It closes if its button
  is scrolled off the screen. On a phone it spans the screen's width. It is
  not built to be used inside a dialog.

### Where the explanations are

| What | Where it is now |
|---|---|
| What a Page is for (the registry's one sentence) | Under the Page's title, as on a public page, and the tooltip in the menu |
| "How this works" steps for a first-time user | The question mark beside the Page's title |
| A card's sentence, on the Pages that have had the spacing pass (which Pages those are is tracked on [#1951](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1951)) | The question mark beside the card's heading. [`CardHeading`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/shared/CardHeading.jsx) draws the heading, the question mark and the card's one action |
| What each Blade and Page is for, all at once | **What each page is for**, a button on Home that opens a card |
| A form field's hint | A one-line hint stays under the field, because someone filling in a form needs it while typing. A longer explanation goes in the question mark beside the field's label. A new form draws the label, the box and the hint with the shared field, `AdminField` (`frontend/src/components/admin/shared/AdminField.jsx`), which gives the box the hint as its description (`aria-describedby`), so a screen reader reads the hint with the box |

When you add a section, give it a heading and, if it needs explaining, an
info card. Do not add a line of grey text under the heading. A form is the exception: see
[A long form](#a-long-form).

Five cases the rules above do not spell out, decided during the first spacing
pass ([#1951](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1951)):

- **A heading inside a card is not a card heading.** A list's own heading
  inside a card or a tab ("Renewing in the next 30 days") may be longer than
  three words when the shorter form would lose a fact. That one needs no
  explaining and is plain text. A heading inside a card that does need
  explaining still gets an info card: `SectionHeading`, in the same file as
  `CardHeading`, draws the heading with its question mark.
- **Lines that define a figure quoted outside the site stay on its card.**
  The "Lab sessions started" card on Labs → Dashboard keeps the day
  counting began and what is and is not counted beside the figure, because
  the figure is quoted in letters and has to be read with them. Only the
  card's opening sentence moved behind its question mark.
- **A card whose subject is a list keeps its list.** The Rules card on
  Cost → Cost alerts lists the thresholds that raise an alert; that list is what
  the card is for, so it stays and only its opening sentence moved. A card
  that only explains what the Page's own question mark already says (the
  Agents Page's "What an agent key is") becomes an info card beside the thing
  it explains.
- **A tab that opened on a paragraph opens on a heading.** Where a tab began
  with a grey paragraph and had no heading of its own, it now begins with a
  short heading (the tab's own name, or what the list is: "Every service",
  "Credential register") and the paragraph is behind the question mark beside
  it. Where the tab already began with a strip of figures, the question mark
  sits at the end of the strip (Health → Overview, where each item of the
  strip is also a filter and **Reset** sits beside the question mark). A line that reports a
  state stays on the page while it is true ("Earlier results could not be
  read this time" on Integrations → Overview).
- **An explanation fits its card on a small phone.** An info card scrolls
  inside itself when it runs out of room, and an explanation that has to be
  scrolled is too long. Check it on a small screen: the explanations on all
  seven Platform Pages were each opened on one 360 wide and 740 tall, and
  none scrolls. Those that did were shortened by leaving out what the Page
  already says elsewhere (on Integrations → Credentials, each row says where
  its date came from and which reminder it has; on Agents, that each key has
  its own record is said once, on Overview). A browser test,
  [`platform-phone.spec.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/e2e/platform-phone.spec.js),
  opens every one on Platform settings, Agents and Cost at that size
  ([#2054](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2054),
  item 10). The long "How this works" card beside a Page's title is not held
  to this yet: it scrolls on all seven at that size.

On Integrations, a service's card keeps the lines the credential checklist
asks for (how it is tested or why it cannot be, what it costs, how its key is
replaced, what the key can reach). Those are facts about the key, not
explanations, and they stay on the card. The same goes for a check's card on
Health → Checks: its result, when it was checked, its impact and its fix
stay; only the sentence saying what the check covers moved.

The cards on Health → Overview, and each open alert, end with a small
**How to resolve** box, at the owner's request of 2026-12-23. What needs
fixing now is open in it, with a link to the page where it is fixed; what is
fine is folded under "What to do if this changes". A row that a check already
covers takes its fix and its link from that check, so a fix is written once,
and is judged on the same reading as the card above it
([`resolveGuides.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/health/resolveGuides.js)).
A new card on Overview, or a new kind of alert, gets its row there.

A line that states a figure, a state or a cost stays on the card: "Stored ·
updated 3 d ago", "2 items, $21.54 a month", "Replaying costs nothing".

## Focus after a dialog closes

When a dialog closes (Escape, its close button, or a press outside it),
keyboard focus goes back to the button that opened it, so a keyboard user
carries on where they were instead of starting again from the top of the
page ([#2064](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2064)).
The shared `DialogContent`
([`dialog.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/ui/dialog.jsx))
does this by itself: it remembers what had focus when the box appeared and
gives focus back to it if focus would otherwise be left on the page. A Page
needs no code for it, whether the dialog is opened by its own
`DialogTrigger` or from state (a button that sets `open`). A dialog that
wants focus somewhere else passes `onCloseAutoFocus` and calls
`event.preventDefault()` in it, and its choice wins (the full-screen
knowledge map does this). If the opener has gone from the page by then (a
row that was deleted, a menu that closed), focus is left where it is.

## Motion

Motion is small and optional: a drawer or a dialog slides in, and a colour
fades when the pointer is over a button. Someone who has asked their system for
reduced motion gets neither.

## Vendors

A vendor's product is shown inside a Page, as a card or a Tab's content, with
its icon. No Blade, Page or Tab is named for a vendor or a vendor's product:
each is named for what the owner does there. A test,
[`adminNav.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/config/adminNav.test.js),
holds the menu and every Tab to that, from a list of vendor names kept by
hand in the test. It reads every Page's `tabs.js`.

Three Pages and two Tabs used to carry a vendor's or product's name. The
owner decided on 2026-11-29
([the decision on #1951](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1951#issuecomment-7261259230))
that no Page or Blade is named for a vendor. On 2026-11-30 the owner
approved the last three renames, two of which are Tabs
([the record on #1951](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1951#issuecomment-7270803637)),
which is where the rule for Tabs comes from.

In the table, a Page's "menu id" is its key in the nav registry: the last
part of its address, which code uses to look the Page up.

| What | Was | Is now | What changed |
|---|---|---|---|
| Page (Platform) | Cloudflare | **Networking** | Name, address and menu id: [`/admin/networking`](https://hybridcloudworks.com/admin/networking) |
| Page (Platform) | Search Console | **Search insights** | Name, address and menu id: [`/admin/search-insights`](https://hybridcloudworks.com/admin/search-insights) |
| Page (Amplify) | Linkie Hub | **Link hub** | Name, address and menu id: [`/admin/link-hub`](https://hybridcloudworks.com/admin/link-hub) |
| Tab on [Cost](https://hybridcloudworks.com/admin/cost?tab=azure) | Azure | **Cloud spend** | The label only; the address still ends `?tab=azure` |
| Tab on [Labs](https://hybridcloudworks.com/admin/labs?tab=coder) | Coder | **Workspaces** | The label only; the address still ends `?tab=coder` |

For the three Pages, the old addresses (`/admin/cloudflare`,
`/admin/search-console` and `/admin/linkie-hub`) still work: each one
redirects to the new address and keeps the tab, the zone, the profile and
anything else that followed it, so a bookmark or a link in an older Telegram
message still opens the right place
([`adminRedirects.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/config/adminRedirects.jsx)). The two Tabs kept
their ids, so links to them needed no redirect.

The vendor's name and icon stay inside each Page and Tab, and in the names of
the files and of the server's routes behind it (`cms/cloudflare/...`,
`cms/search-console/...`, `linkieProxy`), because those are about the
vendor's service.

Kept as they are, by the owner's choice (the same record of 2026-11-30):

- The Tabs on the Agents Page named after the agents themselves (**Koda**,
  **Claude Publisher**, **Claude Network Guy** and **Hermes**): each is that agent's own
  name.
- The Page **Coder Corner**: it reads as a corner for people who write code,
  not as the vendor's product.

The test names each kept label that holds a vendor's name ("Coder Corner"
and the two agent Tabs with "Claude" in them). Adding one to that list is the
owner's decision.
