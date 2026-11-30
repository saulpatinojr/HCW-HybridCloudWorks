# Admin design system

This page describes how the admin portal (everything under `/admin` on the
site) looks and how its menu works. It covers the colours, the spacing, the
wording rules and the three levels of navigation. It is for anyone adding or
changing an admin screen.

The public site is not covered here. It keeps its own colours, and nothing on
this page changes them.

## The three levels

The portal's own words, used everywhere in the code and in this page:

| Level | What it is | Example | Where it is listed |
|---|---|---|---|
| **Blade** | A group of Pages | Pipeline, Platform | `GROUPS` in [`adminNav.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/config/adminNav.js) |
| **Page** | One screen, with its own address | Drafts, Health | `ITEMS` in the same file |
| **Tab** | A section inside a Page, chosen by `?tab=` in the address | Health's Checks, Report | the Page's own `tabs.js`, joined in [`adminTabs.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/config/adminTabs.js) |

## How the menu works

On a desktop the menu is two columns, drawn by the shell (the frame around
every admin Page,
[`AdminLayout.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/AdminLayout.jsx)
and
[`components/admin/shell/`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/tree/main/frontend/src/components/admin/shell)):

1. **The rail**, a narrow dark column on the far left. It starts by showing
   every Blade, each as an icon with its name beneath.
2. Choosing a Blade pins it at the top of the rail and lists that Blade's
   Pages beneath it, with smaller icons. Nothing else changes yet: the Page
   on screen stays until a Page is chosen.
3. Choosing a Page opens it. If the Page has Tabs, **the Tabs sidebar** opens
   beside the rail and lists them. The Page's own tab bar is hidden while the
   sidebar is open, so the tabs are on screen once. Choosing a tab in the
   sidebar runs the Page's own tab handler, so it changes the address exactly
   as the Page's tab bar would.
4. **Back** steps out one level at a time. The first press closes the Tabs
   sidebar (the Page's own tab bar comes back). The second press returns the
   rail to every Blade. Back never changes the address. Choosing the open
   Page's link again reopens its Tabs sidebar. After each step the keyboard
   focus moves to the control that took the place of the one pressed.

A Blade with only one Page the signed-in role may open (Home, which holds
the Dashboard) has nothing to drill into, so on the rail it is simply a link
to that Page.

On a phone the rail is not drawn. A menu button opens a drawer that lists
every Blade and Page with its name, and each Page keeps its own tab bar.

The rail's state is a small, separately tested function,
[`railView.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/shell/railView.js).
The menu's content is never written in the shell: it comes from the two
registries in the table above, already cut to what the signed-in role may
open.

### Adding a Page or a Tab

- **A Page** is one row in `ITEMS` in `adminNav.js`. The rail, the drawer and
  the top bar pick it up.
- **A Blade** is one row in `GROUPS`, with an icon for the rail.
- **Tabs for a Page** are a `tabs.js` beside the Page's components that
  exports `TABS` and `resolveTab` (the shape the existing ones share), plus
  one line in `adminTabs.js`. Keep `tabs.js` free of heavy imports: the shell
  loads it on every admin Page.

Three Pages still keep their tab list inside the page file (Platform
Settings, Newsletter Hub, Search Insights). They keep their in-page tab bar
and have no Tabs sidebar until their lists move into a `tabs.js`. A test,
`adminTabs.test.js`, names them.

## Colour

The portal is grey only: the Zinc scale, with no brand colour. There is a
light theme and a dark theme, switched by the sun or moon button in the top
bar. The choice is the same saved choice the public site uses.

The values live in
[`index.css`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/index.css)
under `:root[data-admin]`. The shell puts `data-admin` on the page while the
portal is open and takes it off when it closes, which is how the public site
stays untouched. They reuse the token names the components already use
(`bg-card`, `text-muted-foreground`, `border-border`), so a component needs
no change to pick them up.

| Role | Token | Light | Dark |
|---|---|---|---|
| Canvas (behind everything) | `background` | `#FAFAFA` | `#09090B` |
| Card and panel surface | `card`, `popover` | `#FFFFFF` | `#18181B` |
| Main text | `foreground` | `#09090B` | `#FAFAFA` |
| Secondary text | `muted-foreground` | `#52525B` | `#A1A1AA` |
| Border, 1px | `border`, `input` | `#E4E4E7` | `#27272A` |
| Hover and selected fill | `muted`, `accent`, `secondary` | `#F4F4F5` | `#27272A` |
| Main button | `primary` / `primary-foreground` | `#18181B` / `#FFFFFF` | `#FAFAFA` / `#09090B` |
| Rail | `rail` / `rail-foreground` | `#18181B` / `#FAFAFA` | `#111113` / `#E4E4E7` |

### Contrast

Text must reach a contrast ratio of 4.5 to 1 against what it sits on (WCAG
level AA; the rule is explained on the W3C page
[Understanding Contrast (Minimum)](https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html)).
The ratios below were worked out by hand from the WCAG formula when the
palette was chosen:

| Text | On | Ratio |
|---|---|---|
| `#09090B` | `#FFFFFF` | about 19.9 |
| `#52525B` | `#FFFFFF` | about 7.7 |
| `#52525B` | `#F4F4F5` | about 7.0 |
| `#FAFAFA` | `#18181B` | about 16.9 |
| `#A1A1AA` | `#18181B` | about 6.9 |
| `#A1A1AA` | `#27272A` | about 5.8 |

One value differs from the original brief, on purpose. The brief asked for a
lighter grey, `#71717A`, as the light theme's muted text. That is about 4.8
to 1 on white, which passes, but about 4.4 to 1 on the `#F4F4F5` fill used
for hover and selected rows, which fails. Secondary text sits on that fill
all over the portal, so the token is `#52525B`, which passes on both.

The rail has its own three values: its background, its text, and a solid
grey for the labels that are not the current one (`rail-muted`, `#D4D4D8`
in light at about 12.0 to 1 and `#A1A1AA` in dark at about 7.4 to 1). The
current control's icon sits in a box filled with the rail's text colour.

The automated check is a script that opens the built site in a browser in
both themes and fails on any contrast problem. It needs the site built and
served first. From the `frontend` folder, in PowerShell, build and serve it:

```powershell
npm run build; npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

That window now stays busy serving the site. When it prints a line with
`http://127.0.0.1:4173/`, open a second PowerShell window in `frontend` and
run the scan:

```powershell
npm run a11y:contrast
```

A clean run ends with `Contrast violation nodes: 0` and no line starting
`FAIL`. If the scan cannot reach the site it lists every page under
`Route errors`; check that the first window is still serving.

Two limits to know about. The scan lists three admin Pages (the Dashboard,
the Review Queue and Health), so a clean run does not prove every Page. And
on 2026-11-29 it could not open those three either: each ended in
`Cannot navigate to invalid URL`, which is a fault in the script
([#1953](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1953)).
Until that is fixed, the admin Pages are checked by the browser tests and by
hand.

### Not yet grey

The palette changes every component that uses the shared tokens. Some admin
Pages still set a colour of their own in the page file (a blue or amber
icon, for example). Those are being moved to the tokens Page by Page. Colour
that carries meaning (red for an error or a destructive action) stays, and is
never the only signal: it comes with words or an icon.

## Spacing and cards

- **An 8px grid.** Card padding is `p-4` (16px) or `p-5`; gaps between cards
  are `gap-4`; the Page's own padding is `p-6` on a desktop.
- **Cards in a row are the same height.** The grid uses `auto-rows-fr` and
  each card fills its cell with `h-full`.
- **Text never breaks the layout.** A label that may be long is cut on one
  line (`truncate`) or two (`line-clamp-2`), with the whole text in its
  `title`.
- **Borders are 1px**, in the `border` token, with rounded corners
  (`rounded-xl` on cards).
- **Numbers and ids are monospace** (`font-mono`, IBM Plex Mono), so digits
  line up from card to card.
- **Content width.** The Page column is at most 1152px wide (`max-w-6xl`),
  which fills a 1440px screen beside the rail (88px) and the Tabs sidebar
  (208px).

### The figure card

[`KpiCard`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/shared/KpiCard.jsx)
shows one number with a ring that draws it as a share of a whole. The
Dashboard's top strip is four of them. The ring is decoration: the card's
accessible name says the same thing in words ("To Review: 6 of 28 pieces").
The whole is every piece counted once. A piece that is approved and ready to
publish is still in editing, so "To Publish" is not added to the whole a
second time.

## Wording

- **Blade names, Page names, Tab labels, card headings and figure labels are
  three words at most.** "Review Queue", not "Items waiting for review".
  `adminTabs.test.js` holds every Blade, Page and Tab label to this.
- **A card shows its label, its figure or state, and at most one action.** No
  paragraph of explanation inside a card.
- **The explanation is one press away, not on the page.** A Page's surface
  is for labels, figures and actions. The sentence that explains them goes
  in an info card: a small question-mark button beside the thing it explains,
  which opens a short card
  ([`InfoCard`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/shared/InfoCard.jsx)).
  It opens on a press, so it works on a touch screen and by keyboard, and
  closes on Escape, on a press outside it, or when Tab moves focus away.
  The card is drawn on top of the Page, under its button, and is never
  taller than the room beneath it (it scrolls inside itself). A dialog
  opened afterwards (the command palette, for example) and a toast message
  appear above it, and the card closes as soon as focus moves to anything
  else, which is what an opening window does. It closes if its button
  is scrolled off the screen. On a phone it spans the screen's width. It is
  not built to be used inside a dialog.

### Where the explanations are

| What | Where it is now |
|---|---|
| What a Page is for (the registry's one sentence) | The question mark beside the Page's title, and the tooltip on the rail |
| "How this works" steps for a first-time user | The same card, under the sentence |
| A Dashboard section's hint | The question mark beside the section's heading |
| What each Blade and Page is for, all at once | **Explore**, a button in the Dashboard's header that opens a card |
| A form field's hint | A one-line hint stays under the field, because someone filling in a form needs it while typing. A longer explanation goes in the question mark beside the field's label |

When you add a section, give it a heading and, if it needs explaining, an
info card. Do not add a line of grey text under the heading.

## Motion

Motion is small and optional: the chosen Blade glides to the top of the rail
and the list fades in (framer-motion). Someone who has asked their system
for reduced motion gets neither.

## Vendors

A vendor's product is shown inside a Page, as a card or a Tab's content, with
its icon. No Blade, Page or Tab is named for a vendor or a vendor's product:
each is named for what the owner does there. A test,
[`adminNav.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/config/adminNav.test.js),
holds the menu and every Tab to that, from a list of vendor names kept by
hand in the test. It reads the Tabs the shell lists and the Tabs a Page lists
for itself.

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
| Page (Platform) | Search Console | **Search Insights** | Name, address and menu id: [`/admin/search-insights`](https://hybridcloudworks.com/admin/search-insights) |
| Page (Amplify) | Linkie Hub | **Link Hub** | Name, address and menu id: [`/admin/link-hub`](https://hybridcloudworks.com/admin/link-hub) |
| Tab on [Cost](https://hybridcloudworks.com/admin/cost?tab=azure) | Azure | **Cloud Spend** | The label only; the address still ends `?tab=azure` |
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
  **Claude Publisher** and **Claude Network Guy**): each is that agent's own
  name.
- The Page **Coder Corner**: it reads as a corner for people who write code,
  not as the vendor's product.

The test names each kept label that holds a vendor's name ("Coder Corner"
and the two agent Tabs with "Claude" in them). Adding one to that list is the
owner's decision.
