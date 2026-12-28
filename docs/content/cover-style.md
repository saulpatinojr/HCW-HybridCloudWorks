# Folio and Neo-flat: the picture kit

Every picture the site makes for an article comes from one kit: **one everyday
object tells the story**, with a little dry humor, and the article's real result
stamped on it. The kit draws in two styles. The owner named and approved both on
December 28, 2026.

| Style | What it looks like | Use it for |
|---|---|---|
| **Folio** (the default) | One flat color, white shapes in a thick black line, wide heavy letters, and sometimes Bob | Most posts |
| **Neo-flat** | Deep navy, objects that shade from emerald to blue, one golden part, no outlines | Security, architecture and client work |

Pick one style for an article and keep to it: the cover and the small pictures
inside the article match.

## What an article gets

One press makes the whole set.

| Picture | Size | Where it goes |
|---|---|---|
| Cover | 1200 by 630 | The top of the article, lists and link previews |
| Square | 1080 by 1080 | Social posts |
| Mini pictures, up to four | 960 by 720 | Inside the article, each beside the sentence it draws |
| One of them may compare four things | 1200 by 900 | Full width, under its paragraph |

## Why every picture matches

**A text model fills in a form. The code draws the picture.** No image model is
asked for anything, so nothing can drift, no word is misspelled, and a picture
costs no more than reading the article once.

1. The **Cover plan** task under
   [AI Engine → Tasks](https://hybridcloudworks.com/admin/ai-engine) reads the
   article and fills in the form: which object, which words, which sentences get
   a small picture. When it is switched off or fails, the cover is made from the
   title alone, with no small pictures.
2. The code checks the form against the article. A number, a code or a stamp
   that the article does not contain is left off. The title is the article's own
   words, in order. A small picture whose sentence is not in the article is left
   out.
3. The code draws every picture from the library, with fixed colors, fonts, line
   widths, margins and layouts. A test holds those values, so a wrong color or
   font cannot be merged by accident.

## The library

There are 30 objects, each drawn once and used by both styles. Each has a
meaning, such as a ticket for temporary access or a spare tire for a backup.
[`objects.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/cover-style/kit/objects.js)
lists them with what each one stands for.

To add one:

1. Draw it in `objects.js` with the brush the others use. It then works in both
   styles.
2. Run `node scripts/covers/style-sheet.mjs <folder>` and show the owner the
   page.
3. Merge it only after the owner has approved the drawing.

### Bob

Bob is the Folio mascot, a small robot. He has 18 faces: ten moods, and eight
that belong to a topic, such as dollar signs for eyes on a FinOps post. He can
wear a shirt in the provider's color. He shows up sometimes, in one or two small
pictures of a post or on the cover of a post about agents, and never in every
picture. He is not in Neo-flat. His name is in one place, `MASCOT_NAME` in
[`bob.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/cover-style/kit/bob.js).

### Vendor logos

- **On a cover**, the provider's logo stands beside the tag, small and
  unaltered. The owner chose to keep it there on December 28, 2026, knowing that
  the vendors' published rules, read strictly, ask for permission.
- **On Bob's shirt or on an object**, there is never a vendor's logo. The
  published rules of the vendors whose rules could be read do not allow it. A
  shirt carries a plain name or a simple symbol of our own.

### Colors and fonts

In Folio the provider picks the one color, and every word is in Archivo. In
Neo-flat the colors never change and the provider picks the font:

| Provider | Font in Neo-flat | Why |
|---|---|---|
| Azure | Selawik | Azure pages use Segoe UI, which Microsoft does not allow others to pass on. Selawik is the free font Microsoft made to the same measurements |
| Google Cloud | Google Sans | The font of its pages |
| GitHub | Mona Sans | The font of its pages |
| The others | Figtree | The site's own font |

The values are in
[`values.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/cover-style/kit/values.js).

## How to get the pictures

1. Open the article from the
   [Review Queue](https://hybridcloudworks.com/admin/review-queue).
2. Check that its provider is right. It decides the color and the logo.
3. Leave **AI Image Prompt Override** empty and press **Generate AI Cover**. The
   cover shows in the Images panel. The earlier one stays in the gallery.
4. Open the draft in [Drafts](https://hybridcloudworks.com/admin/drafts) and
   press **Place the pictures** under the body. Each small picture goes to its
   paragraph. Read it over, then save. A post that is already In Review has to
   go back to Drafts for this.

To see a style without an article, open **Folio** or **Neo-flat** on
[Image Prompts](https://hybridcloudworks.com/admin/image-prompts) and press
**Generate**.

### Which style an article gets

The first of these that applies:

1. What is in the override box. Words are sent to an image model as they are,
   and what comes back is used without a house style. A form (below) is drawn.
2. The image set already recorded on the article.
3. The image set assigned to the provider's page on Image Prompts.
4. **Folio**.

So to give a provider's page Neo-flat, assign **Neo-flat** to it on Image
Prompts. A page that already has a set of its own keeps it.

## The form

It is the same form everywhere: in the image maker, for an agent, and for a
slide or a social post made outside the site.

```json
{
  "style": "Folio",
  "provider": "azure",
  "tag": "Admin access",
  "title": ["Put a timer", "on admin", "access"],
  "layout": "side",
  "object": "ticket",
  "label": "60 min",
  "stamp": "HTTP 403",
  "meter": { "value": 75, "valueLabel": "45 min warning", "limitLabel": "60 min end" },
  "minis": [
    {
      "after": "the role was still on at midnight",
      "ground": "night",
      "bob": { "face": "tired" },
      "around": "loop",
      "words": "still on",
      "caption": "A role nobody switched off."
    }
  ]
}
```

- **On the site:** paste a form into **AI Image Prompt Override** and generate.
  It is held to the article like any other.
- **Anywhere else:** `node scripts/covers/draw.mjs <form.json> <folder>` draws
  the set as SVG files. It needs Node and nothing else. There is no article to
  check against here, so check the numbers yourself.
- **To see every field, object and face:**
  `node scripts/covers/draw.mjs --guide`, or `--guide Neo-flat`.

A field that does not fit is put right or left empty, so a form always gives a
picture in the style.

## Changing a style

- **What the text model is told about tone** is the primary prompt of the
  **Folio** and **Neo-flat** sets on Image Prompts. Saving a set keeps your
  wording, and the earlier wording in its history. Deleting it brings the
  original back. **Duplicate** one to start a set that draws the same way with
  notes of its own.
- **Colors, fonts, lines, layouts, objects and Bob** are in the code, in
  `functions/src/lib/cover-style/kit/`.
