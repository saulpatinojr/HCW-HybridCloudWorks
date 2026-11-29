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
   sidebar is open, so the tabs are on screen once.
4. **Back** steps out one level at a time. The first press closes the Tabs
   sidebar (the Page's own tab bar comes back). The second press returns the
   rail to every Blade. Back never changes the address.

A Blade with only one Page (Home, which holds the Dashboard) has nothing to
drill into, so on the rail it is simply a link to that Page.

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
Settings, Newsletter Hub, Search Console). They keep their in-page tab bar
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

The automated check is `npm run a11y:contrast`, run from `frontend/`. It
opens the built site in a browser in both themes and fails on any contrast
problem. It reads three admin Pages (the Dashboard, the Review Queue and
Health), so a clean run does not prove every Page.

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
accessible name says the same thing in words ("To Review: 6 of 30 pieces").

## Wording

- **Blade names, Page names, Tab labels, card headings and figure labels are
  three words at most.** "Review Queue", not "Items waiting for review".
  `adminTabs.test.js` holds every Blade, Page and Tab label to this.
- **A card shows its label, its figure or state, and at most one action.** No
  paragraph of explanation inside a card.
- **The explanation still exists, one step away.** Each Blade and Page keeps
  its one-sentence description in the registry. It is the tooltip on the
  rail, and the Page's header shows it under the title.

## Motion

Motion is small and optional: the chosen Blade glides to the top of the rail
and the list fades in (framer-motion). Someone who has asked their system
for reduced motion gets neither.

## Vendors

A vendor's product is shown inside a Page, as a card or a Tab, with its
icon. New Pages are named for what the owner does there, not for the vendor
behind it.

Two existing Pages are named for a vendor's product (Cloudflare and Search
Console). They were added that way on purpose and have their own addresses,
so they stay as they are until the owner decides whether to move them.
