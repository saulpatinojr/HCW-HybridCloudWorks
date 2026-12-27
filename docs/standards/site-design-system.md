# Site design system

This page is the one set of rules for how the site looks: its logo, colours,
font, frame, spacing, text sizes, corners and controls, and how a page changes
from a phone to a wide screen. It is for anyone adding or changing a screen.

The look was approved by the owner on December 27, 2026: calm, nearly white
pages in soft layers, midnight blue only where the reader acts, a menu that
floats beside the page, and nine provider themes that can be told apart by
their pages and not only by their logos.

The admin portal's sizes, menu and wording have their own page,
[Admin design system](admin-design-system.md). Spacing, screen sizes and
accessibility are the same for both, and this page has them.

## How the rules were chosen

Six published design systems were read in December 2026. One was taken as the
base, and the others fill in what it leaves open:

| System | What this site takes from it |
|---|---|
| [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/) | The base: readable text, 44px touch targets, contrast, reduced motion, one clear order on a page |
| [IBM Carbon](https://carbondesignsystem.com/elements/spacing/overview/) | The spacing scale |
| [Atlassian Design System](https://atlassian.design/foundations/spacing) | Which steps go inside a component, between components and between sections |
| [Material 3](https://m3.material.io/foundations/layout/breakpoints/overview) | Colour by role, with soft tones for groups and one strong colour for the main action; the menu beside a page that moves to the foot of a phone; what each screen size should do |
| [Ant Design](https://ant.design) | Splitting a dashboard into even parts |
| [Microsoft Fluent 2](https://fluent2.microsoft.design/layout) | Neutral surfaces in layers, named values instead of raw numbers, and sentence case |

Where two systems disagree, the choice goes to the one that is easier to read
or easier to use, and there is only one answer. Do not mix in another scale.

## The logo

A cloud with data falling from it: 1, 0, 1. The owner chose it, by the name
Raincloud, on December 27, 2026.

| Where | What to use |
|---|---|
| In a page | `<BrandLogo />` from `components/shared/BrandLogo.jsx`; add `small` under about 48px, where the ring becomes a dot |
| With the name beside or under it | `icons/hcw/logo-wide.svg` or `logo-stacked.svg`, and the `-on-dark` file on a dark background |
| A browser tab, a phone's home screen | `favicon.svg`, `icons/hcw/favicon-48.png`, `icons/hcw/apple-touch-icon.png` |
| The picture a chat app shows beside a link | `images/hcw-share.png` |

- **Its own two blues on HCW pages.** On a provider's page it is one colour,
  the colour of the words there, because HCW's blue beside a provider's
  colours looks like a mistake. The component does this by itself.
- **On an app's icon** it is white and a pale tone, on the app's main colour.
- Never stretch it, outline it, or put it on a picture. Leave space around it
  of at least a quarter of its width.
- The SVG files are the logo. After changing one, run `npm run logo:generate`
  in `frontend` to draw the PNG files again.

A provider's logo is never redrawn or recoloured.

## Colour

A page names a colour by its job, never by its value. Every job has a value
for HCW, light and dark, and one for each provider (`frontend/src/index.css`),
so a part drawn with these takes the look of the page it is on.

| Class | Job | HCW, light | HCW, dark |
|---|---|---|---|
| `bg-page` | Behind everything | `#f9fafc` | `#121315` |
| `bg-low`, `bg-mid`, `bg-high` | A quiet group, and a group inside a group | `#f4f6f9`, `#edeef3`, `#e4e6ec` | `#1a1c20`, `#222429`, `#2d2f35` |
| `bg-card` | A card or a field | `#ffffff` | `#1a1c20` |
| `text-ink`, `text-ink-2` | Words, and quieter words | `#191a20`, `#52555e` | `#f4f6f9`, `#bbbdc4` |
| `bg-primary` with `text-primary-foreground` | The main action | `#3d497b` | `#b8c6f2` |
| `bg-soft` with `text-on-soft` | A second action, or what is chosen | `#d6dffa` | `#353e5f` |
| `bg-pill` with `text-on-pill` | Where you are, in a menu | `#b9c7f3` | `#46517a` |
| `bg-tone` | A shape in a drawing. Never behind words | `#b0bce5` | `#55618c` |
| `border-border`, `border-input` | The edge of a card, and of a field | `#e4e6ec`, `#71747e` | `#2d2f35`, `#8b8e98` |

- **One strong colour, kept for what the reader does next.** A page has one
  main action in `bg-primary`. The rest are `bg-soft`, or plain links.
- **Groups are told apart by tone, not by lines and shadows.** The one shadow
  is for what floats: a menu, a dialog, the phone's tabs.
- **No gradients, glows or blur behind content.** The phone's tabs are solid
  too, so the page never shows through their names.
- **An official logo sits on white or on the soft gray of the open platform**,
  never on a filled brand color.
- Older pages name Tailwind's `slate` greys. Those are redrawn on the neutrals
  above, so they stay in the look. New work uses the names in the table.

### The provider themes

`theme-azure` and the other eight hold each provider's own colours and font,
which do not change. What each theme adds is its own side bar and corners:

| Provider | Side bar | Card, button corners | Font |
|---|---|---|---|
| Azure | Pale blue | 8, 4px | Segoe UI |
| AWS | Dark blue-grey, orange pill | 16, 24px | Amazon Ember |
| Google Cloud | Pale red | 32, 32px | Google Sans |
| VMware | Deep blue | 4, 4px | Inter |
| GitHub | Near black, white pill | 8, 8px | Mona Sans |
| FinOps | Pale green | 12, 12px | Inter |
| Terraform | Deep purple | 0, 0px | Inter |
| Docker | Pale blue | 12, 12px | Inter |
| Ansible | Dark red | 20, 24px | Inter |

## The frame

`components/shared/Header.jsx`, `SiteNav.jsx` and `Footer.jsx` draw it, with
`frontend/src/styles/frame.css`. A page adds nothing to it.

- **The side bar** floats beside every public page from 768px. It holds the
  same five places everywhere (Designs, Learn, Articles, Tools, About), then
  search and the theme. Below 768px the same five are tabs at the foot of the
  screen, under the thumb, and the logo, search and theme are at the top.
- **A provider's page** also has the hub's own pages in one row at the top.
  Where the row is wider than the screen it scrolls with no scroll bar, and
  opens with the open page's link in the middle.
- **A provider's page names no other provider**, at the top or at the foot. The
  logo leads home, at the top of the side bar and at the top of a phone's
  screen, and the home page is where a platform is picked.
- **About and Learn** have a row of the pages that belong with them.
- **The footer** repeats no menu. It has the newsletter, then one row: whose
  site it is, Privacy Policy, Terms and Admin from the left edge, and the
  profiles at the right edge. On a phone the row wraps. The page's own space
  below is all there is above it.
- The open place has a filled mark and bold words, never colour alone.
- The admin portal has the same side bar and phone tabs in its own size, with
  its own menu in them.

*From:* Material 3's navigation rail and navigation bar, and Apple's tab bar
for what stays within reach on a phone.

## Spacing

There is one scale. Every margin, padding and gap is one of these:

| Size | Tailwind number | Use it for |
|---|---|---|
| 2px | `0.5` | Inside a small tag, above and below the text |
| 4px | `1` | Between an icon and its count, between lines that belong together |
| 8px | `2` | Between an icon and its label, between a label and its field |
| 12px | `3` | Inside a button or field, between rows of a short list |
| 16px | `4` | Inside an admin card, between cards, the page edge on a phone |
| 24px | `6` | Inside a public card, between groups in a form |
| 32px | `8` | The page edge on a tablet or desktop, between blocks in a tool |
| 40px | `10` | Inside a large panel |
| 48px | `12` | Between sections on a phone |
| 64px | `16` | Between sections on a desktop |
| 80px | `20` | Below the last section on a desktop |
| 96px | `24` | Only where something large needs to stand apart |

Three ranges tell you where to look: 2 to 8 inside a component, 12 to 24
between components, 32 and up between the parts of a page.

**Not on the scale:** 6, 10, 14, 20, 28, 36, 56 and 112px (`1.5`, `2.5`,
`3.5`, `5`, `7`, `9`, `14`, `28`). Take the nearest step. When two are equally
near, take the larger one. In an admin card, 20px becomes 16px.

*From:* Carbon's spacing steps 01 to 12. Atlassian's scale is the same apart
from 6 and 20px, and Fluent's adds more in-between steps. Those are left out,
because the more steps there are, the more pages drift apart.

The scale is for the space between and inside things. The width of a picture
or the height of a chart can be what it needs to be.

## Page frame

| Class | What it is |
|---|---|
| `page-shell` | A whole page: at most 1440px wide, centred, with the edges and the space above and below built in |
| `page-shell-narrow` | A page that is read or filled in: an article, a form. At most 800px wide |
| `page-width` | Only the width and the edges, for a full-width band such as the menu rows, the footer or a hero |
| `page-sections` | The space between the sections of a page: 48px on a phone, 64px from 768px |

The edges are 16px on a phone and 32px from 768px. The space above a page is
32px on a phone and 48px from 768px; below it is 64px, then 80px.

A page never sets a width of its own, and never draws its own `<main>`: the
layout around it has drawn one already, and a page may have only one.

*From:* Atlassian for the edges (16px, then 32px), Material for the line
length. Material prefers 40 to 60 characters on a line. The reading width here
gives about 90 at 16px, because articles carry code and tables that need the
room, so it is the widest a page of text may be.

## Grid

- Twelve columns, with a 16px gap, or 24px between public cards.
- Cards go one across on a phone, two from 640px or 768px, and three or four
  from 1024px.
- A dashboard uses the same twelve columns. Ant Design divides a dashboard
  into 24, which is twelve halved; twelve already gives halves, thirds,
  quarters and sixths, and a second grid would be a second set of rules.
- Things that belong together line up on the same left edge.

### Alignment

**The parts stacked on one page share their edges and their columns.** A part
that stands beside another uses one of these, and never widths of its own:

| Class | What it is |
|---|---|
| `page-split` | Two parts of one subject, five twelfths and seven: About's portrait and words, its contact links and form |
| `page-split-wide` | The same with the wide part first: an article's title and cover, its text and headings |
| `page-aside` | The page and what stands at its side, two thirds and one: news, podcasts, a certification. Its lines are those of three cards in a row |
| `page-text` | The longest line of reading text, 720px, so the paragraphs of one page end together |

- Every part of a page starts at the page's left edge, and the last column ends
  at its right edge, as the menu row above and the footer below do.
- Two columns end together. When one is shorter, its picture or its buttons
  take the rest of the height; it is not left empty.
- A section's heading is at the left edge with its sentence under it, and its
  link is at the right edge of the part below (`PageSection`).
- One column until 1024px.

*From:* Atlassian, Carbon and Fluent, which all use 12 or 16 columns.

## Text

The font is **Figtree**, a free font served by the site itself, with the
reader's system font until it arrives. Code is in IBM Plex Mono. A provider's
page is in that provider's font.

| Class | Size, phone then 768px | Use it for |
|---|---|---|
| `type-display` | 36, then 60px | The one headline on Home and on each provider's front page |
| `type-page-title` | 36, then 48px | The title of every other public page. One a page, always the `<h1>` |
| `type-lead` | 18, then 20px | The one paragraph under a page title |
| `type-section-title` | 24, then 30px | The title of a section |
| `type-card-title` | 18, then 20px | The title of a card or a group |
| `text-base` | 16px | Text that is read: articles, descriptions |
| `text-sm` | 14px | Controls, tables, secondary text |
| `text-xs` | 13px, and 12px in the admin portal | Tags, dates. Nothing is smaller, apart from the words on the Second Brain map, which can be zoomed and have a size setting of their own |

An admin page has its own smaller title, 24px, because the space is for the
data.

- **Never set a size in pixels** (`text-[11px]`). A size in pixels ignores the
  text size a reader has chosen in their browser.
- **Weights** are normal, medium, half bold and bold. Every title is half
  bold. A headline is one weight and one colour all through.
- **Headings go in order:** `<h1>`, then `<h2>`, then `<h3>`, with none
  skipped. A screen reader lists them to find its way. Pick the tag for the
  order and the class for the look.
- **Sentence case** everywhere: titles, buttons, links, menus and labels. No
  words in all capitals, and no extra space between letters.

*From:* Apple for the smallest size and the weights, Material for a clear step
between one size and the next, and Fluent for sentence case.

## Icons

Google's Material Symbols icons take one of these classes: `icon-16`,
`icon-20`, `icon-24`, `icon-32`, `icon-48`, or `icon-96` for a faint picture
behind something. A text size such as `text-sm` does nothing to them. Other
icons use `h-4 w-4` (16px), `h-5 w-5` (20px) or `h-6 w-6` (24px).

## Corners

The corners belong to the theme, so a class gives the right one on every page.

| Class | Use it for | On HCW pages |
|---|---|---|
| `rounded-xl` | Cards, panels, dialogs. The largest | 24px |
| `rounded-lg` | A group inside a card, a picture | 16px |
| `rounded-md` | Fields | 12px |
| `rounded-sm` | A small mark, a focus shape | 8px |
| `rounded-btn` | Buttons. The shared `Button` has it already | 24px |
| `rounded-full` | Pills, avatars, dots | |

A corner inside another is the smaller of the two, so the curves run side by
side. In the admin portal these are 16, 12, 8, 6 and 20px.

## Pages and their parts

The pages under a hub are built from the same few parts, so a reader finds the
same thing in the same place on each.

| Part | What it is |
|---|---|
| `PageIntro` | How a page opens: its name, a sentence, and what belongs beside them |
| `PageSection` | A part of a page: its heading, a link beside it, one sentence, and the part |
| `ArticleCover` | The picture of an article, an episode or a talk: its own, or a drawn one |
| `FilterChips` | A row of choices that narrows a list. They wrap, and never scroll out of sight |
| `CodeSample`, `CommandLine`, `CodeBlock` | Code, always on a dark surface |
| `site-field`, `site-switch` | A form's field, and a checkbox drawn as a switch |

- **Nothing stands above a title**: no small label, no number, no badge. What
  a page is about goes in its sentence, and its tags go under that.
- **A number stands before a heading only where the order matters**, as in the
  steps of a lab.
- **Facts are joined with a comma**, not a dot or a dash.
- **Things that belong together sit on one tone** (`bg-low`), and a card
  (`bg-card` with a `border-border` edge) is for one thing a reader can open.
- **Words never go on `pill`.** It marks the open place in the menu, behind a
  drawing. A chip with words is `bg-soft text-on-soft`. On `soft`, use
  `on-soft` or `ink`; `ink-2` is too faint there on some providers.
- **A list never scrolls sideways.** It wraps, or it opens with the first few
  and a button for the rest. Only code, a wide table and a menu row may scroll.
- **There is never an empty picture frame.** What has no picture of its own, has
  a stock one, or has one that does not load, gets a drawing (`CoverArt`) in its
  provider's official colours and corners. The drawing shows what the piece is
  about, holds no words, and differs from its neighbours.
- **Nothing moves by itself.** A list that turned its own pages now waits.

Each **provider hub** opens in its own way (`styles/hubs.css`,
`components/landing/`): its picture, its corners, and how it lists its designs.
Below that the order is the same for all nine: designs, then what the hub
teaches, then its articles.

A **design** is drawn, not only described: `PlanDrawing` draws the plans on the
hubs, on Home and in the design lists, and `lib/landingZone/plan.js` lays out
the plan in the Landing Zone Builder, as areas inside areas.

An **article** has its headings beside it on a wide screen, under the cover, and
none on a phone (`styles/pages.css`), and its text is at most 760px wide.

## Controls

- **Under a finger, everything you press is at least 44px each way.** Buttons
  and fields from `components/ui` already are. Add `touch-target` to any other
  button or link that stands by itself. Under a mouse the control keeps its
  normal size, so a dense table stays dense.
- **On the public site a button or field is 48px tall**, 56px for the one main
  action of a page. In the admin portal it is 40px.
- **Under a mouse nothing is under 24px.**
- **The edge of a field uses `border-input`**, which is dark enough to see (at
  least 3 to 1 against the page). `border-border` is for cards and dividers.
- **A field's text is 16px under a finger.** An iPhone zooms the page in
  when a field with smaller text takes focus. The stylesheet does this for
  every field.

*From:* Apple for 44px. The 24px and 3 to 1 limits are the web accessibility
rules, WCAG 2.2 level AA.

## Screen sizes

| From | What changes |
|---|---|
| 0 | One column, 16px at the edges, the menu as tabs at the foot of the screen |
| 640px | Two columns where they fit |
| 768px | The side bar, 32px at the edges, larger titles, more space between sections |
| 1024px | Three columns, a side panel beside the content |
| 1440px | The page stops growing |

Below its size, a thing moves under its neighbour, or closes behind a button.
It is never cut off. Start with the phone and add from there.

*From:* Material, whose five screen sizes these follow with Tailwind's own
numbers.

## Accessibility

- **Contrast:** text at least 4.5 to 1, and icons, field edges and the focus
  ring at least 3 to 1, in both themes.
- **A provider's page keeps that provider's own colours and font.** They are
  the provider's, so they are not made darker or lighter to pass. Several are
  too light for small words on a pale page. There, set the words in the page's
  dark text colour and use the provider's colour for a line, a shape or a
  background instead.
- **Focus:** whatever can be pressed shows a ring when it is reached with the
  keyboard. Never remove it without putting another in its place.
- **Colour is never the only sign.** Add a word or an icon.
- **Reduced motion:** a reader who asks their system for less motion gets the
  end state at once. The stylesheet does this for its own animations. For
  ones made with `framer-motion`, wrap them in
  `<MotionConfig reducedMotion="user">`.

## What checks this

[`design-system.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/design-system.test.js)
reads every source file and the stylesheet and fails on a size off the scale,
text sized in pixels, a public page with its own width, a second `<main>`, a corner that is
not the theme's, and words, field edges or focus rings that are too faint in
any theme. Run it from the
`frontend` folder:

```powershell
npx vitest run src/design-system.test.js
```

[`frame.spec.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/e2e/frame.spec.js)
opens the built site in a real browser on every pull request: the menu is where
it should be on a phone and a desktop, covers nothing, and no page is wider
than the screen.

[`alignment.spec.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/e2e/alignment.spec.js)
measures the edges and the columns of the same pages at 1280, 1440, 1600 and
1920px and on a phone, in both themes.

None of them can say whether a page looks right. Open what you change in a browser
at a phone's width, at 1280px and at 1440px, in both themes.

## What was found when the rules were first applied

In December 2026 the 1,418 source files of the site were read against these
rules. The main differences, all but one changed in the same piece of work:

| Found | Now |
|---|---|
| The menu bar needed 1376px but was shown from 1024px, so Azure and Search were cut off on many laptops | The side bar, and tabs on a phone, which fit every width |
| Seven page widths, from 960 to 1600px | One, and one for reading |
| More than fifteen looks for a page title, from 24 to 60px | One, and one for the headline pages |
| About 800 margins, paddings and gaps off any one scale | One scale |
| About 190 text sizes set in pixels, some as small as 8px | None in pixels, and nothing on a page under 12px |
| Icon sizes that had no effect, so every such icon was 24px | Sizes that work |
| Link colours of seven providers too faint on the light theme, the faintest at 1.9 to 1 | Words use the provider's own darker colour, and the bright one is for shapes |
| A focus ring on the dark theme at 1.4 to 1, and field edges at about 1.2 to 1 | At least 3 to 1 |
| 32 pages with a second `<main>` inside the first | One each |
| Card corners of 8, 12 and 16px | One, the theme's own |
