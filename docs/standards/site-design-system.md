# Site design system

This page is the one set of layout rules for every page of the site, the
public pages and the admin portal alike: spacing, page width, grid, text
sizes, controls and how a page changes from a phone to a wide screen. It is
for anyone adding or changing a screen.

The admin portal's colours, menu and wording have their own page,
[Admin design system](admin-design-system.md). Where the two speak of the same
thing, this page wins.

## How the rules were chosen

Six published design systems were read in December 2026. One was taken as the
base, and the others fill in what it leaves open:

| System | What this site takes from it |
|---|---|
| [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/) | The base: readable text, 44px touch targets, contrast, reduced motion, one clear order on a page |
| [IBM Carbon](https://carbondesignsystem.com/elements/spacing/overview/) | The spacing scale |
| [Atlassian Design System](https://atlassian.design/foundations/spacing) | Which steps go inside a component, between components and between sections |
| [Material 3](https://m3.material.io/foundations/layout/breakpoints/overview) | What each screen size should do, and how long a line of text may be |
| [Ant Design](https://ant.design) | Splitting a dashboard into even parts |
| [Microsoft Fluent 2](https://fluent2.microsoft.design/layout) | Named values instead of raw numbers, and sentence case |

Where two systems disagree, the choice goes to the one that is easier to read
or easier to use, and there is only one answer. Do not mix in another scale.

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
| `page-width` | Only the width and the edges, for a full-width band such as the header, the footer or a hero |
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

*From:* Atlassian, Carbon and Fluent, which all use 12 or 16 columns.

## Text

| Class | Size | Use it for |
|---|---|---|
| `type-display` | 36, then 48, then 60px, light | The one headline on Home and on each provider's front page |
| `type-page-title` | 30px, then 36px from 640px, bold | The title of every other public page. One a page, always the `<h1>` |
| `type-lead` | 16px, then 18px from 640px | The one paragraph under a page title |
| `type-section-title` | 24px, bold | The title of a section |
| `type-card-title` | 18px, half bold | The title of a card or a group |
| `text-base` | 16px | Text that is read: articles, descriptions |
| `text-sm` | 14px | Controls, tables, secondary text |
| `text-xs` | 12px | Labels, tags, dates. Nothing is smaller, apart from the words on the Second Brain map, which can be zoomed and have a size setting of their own |

An admin page has its own smaller title, 24px, because the space is for the
data.

- **Never set a size in pixels** (`text-[11px]`). A size in pixels ignores the
  text size a reader has chosen in their browser.
- **Weights** are normal, medium, half bold and bold. Light is only for
  `type-display`.
- **Headings go in order:** `<h1>`, then `<h2>`, then `<h3>`, with none
  skipped. A screen reader lists them to find its way. Pick the tag for the
  order and the class for the look.
- **Sentence case** for buttons, links and menus. All capitals only for a
  small label above a title and for tags.

*From:* Apple for the smallest size, the weights and the size of a page title
(Apple's Large Title is 34 points; 36px is the nearest on this scale), and
Fluent for sentence case.

## Icons

Google's Material Symbols icons take one of these classes: `icon-16`,
`icon-20`, `icon-24`, `icon-32`, `icon-48`, or `icon-96` for a faint picture
behind something. A text size such as `text-sm` does nothing to them. Other
icons use `h-4 w-4` (16px), `h-5 w-5` (20px) or `h-6 w-6` (24px).

## Corners

| Corner | Use it for |
|---|---|
| 4px (`rounded`) | Tags, code |
| 6 or 8px (`rounded-md`, `rounded-lg`) | Buttons, fields, a box inside a card |
| 12px (`rounded-xl`) | Cards, panels, dialogs. The largest |
| Full (`rounded-full`) | Pills, avatars, dots |

## Controls

- **Under a finger, everything you press is at least 44px each way.** Buttons
  and fields from `components/ui` already are. Add `touch-target` to any other
  button or link that stands by itself. Under a mouse the control keeps its
  normal size, so a dense table stays dense.
- **Under a mouse nothing is under 24px.** The usual heights are 32, 36 and
  40px.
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
| 0 | One column, 16px at the edges, the menu behind a button |
| 640px | Two columns where they fit, larger page titles |
| 768px | 32px at the edges, more space between sections |
| 1024px | Three columns, a side panel beside the content |
| 1280px | The full menu bar |
| 1440px | The page stops growing and the menu's text goes from 12 to 14px |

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
text sized in pixels, a public page with its own width, a second `<main>`, a corner over
12px, and field or focus colours that are too faint. Run it from the
`frontend` folder:

```powershell
npx vitest run src/design-system.test.js
```

It cannot see a page. Open what you change in a browser at a phone's width, at
1280px and at 1440px, in both themes.

## What was found when the rules were first applied

In December 2026 the 1,418 source files of the site were read against these
rules. The main differences, all but one changed in the same piece of work:

| Found | Now |
|---|---|
| The menu bar needed 1376px but was shown from 1024px, so Azure and Search were cut off on many laptops | It fits from 1280px, and the menu button takes over below that |
| Seven page widths, from 960 to 1600px | One, and one for reading |
| More than fifteen looks for a page title, from 24 to 60px | One, and one for the headline pages |
| About 800 margins, paddings and gaps off any one scale | One scale |
| About 190 text sizes set in pixels, some as small as 8px | None in pixels, and nothing on a page under 12px |
| Icon sizes that had no effect, so every such icon was 24px | Sizes that work |
| Link colours of seven providers too faint on the light theme, the faintest at 1.9 to 1 | Not changed: they are the providers' own colours. Still to be fixed by where they are used |
| A focus ring on the dark theme at 1.4 to 1, and field edges at about 1.2 to 1 | At least 3 to 1 |
| 32 pages with a second `<main>` inside the first | One each |
| Card corners of 8, 12 and 16px | 12px |
