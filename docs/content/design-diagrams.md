# Design diagrams

Each architecture design on the site can have a drawn diagram: a picture with
the cloud's own icons, numbered like the "How it works" list on the same page.
This page says what the reader gets, which files make it, and how to add or
change one.

## What the reader gets

- **The picture**, sharp at any size, with a sentence under it and a
  description for people who do not see it.
- **A walk-through.** Pressing a number, or **Walk through it**, dims
  everything but the parts that step is about and shows its words. On a phone
  the picture also moves in on those parts, because a whole diagram is too
  small to read there.
- **The draw.io file**, to download and change.
- **A picture in the link preview** when somebody shares the page.

The **How it works** pane under the picture starts the walk-through, and so does
a link that ends in `#how-it-works`.

A design with no drawn diagram shows its strip of boxes, as before. A diagram
uploaded for the same design in the admin portal is shown in place of the
drawn one.

## The files

For a design at `/azure/architecture-designs/secure-2-tier-azure`:

| File | What it is |
|---|---|
| `frontend/public/diagrams/azure/secure-2-tier-azure.drawio` | The source. Everything else is made from it |
| `frontend/public/diagrams/azure/secure-2-tier-azure.svg` | The picture on the page |
| `frontend/public/diagrams/azure/secure-2-tier-azure.png` | The same picture for link previews, which cannot show an SVG |
| `frontend/src/data/designDiagrams/azure/secure-2-tier-azure.json` | Its size, its words, and for each step where its number is and which parts light up |

`frontend/src/data/designDiagrams/index.js` lists the designs that have one.

## Rules for the drawing

1. Draw only what the page says. When the page is wrong, correct the page in
   the same pull request and link the provider's documentation.
2. Use the provider's current official icons, never recoloured or stretched.
3. Give every part a plain id that stays the same, such as `appgw`, and every
   number the id `step_1`, `step_2` and so on, in the order of "How it works".
4. Save the draw.io file uncompressed, so a change can be read in a pull
   request.
5. Leave the background white. The page keeps it white in the dark theme too.
6. Write a description that says what the diagram shows, not only its title.

## Adding or changing one

1. Draw it, and export the SVG and the PNG with the whole page in the picture.
   A picture cropped to its shapes puts the numbers in the wrong place.
2. Write the JSON file. Positions are in the draw.io page's own units: `at` is
   the middle of the number, and `parts` are boxes, `[left, top, width,
   height]`, around each shape in `partIds` with its words. `lines` are boxes
   along the arrows that light up too.
3. Add the design to `frontend/src/data/designDiagrams/index.js`.
4. Run `npx vitest run src/data/designDiagrams` in `frontend`. It fails when a
   file is missing, when the numbers and the "How it works" list do not match,
   and when a part is not where the draw.io file has it.

## Where the code is

- `components/widgets/DesignDiagram.jsx`: the picture and the walk-through.
- `lib/designDiagram/frameParts.js`: how far a phone moves in on a step.
- `components/templates/architectureModel.js`, `drawnDiagram`: which designs
  show one.
- `e2e/design-diagram.spec.js`: checks in a real browser that the numbers and
  the light stand exactly on the picture.
