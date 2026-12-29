# The HCW cover style

Every article cover the site makes for you has one look: **one everyday object
tells the story**. The owner chose it on December 27, 2026, from a cover drawn
by hand. This page says what the look is, how a cover gets made, and what to do
to get one.

## What is on a cover

A cover is 1200 by 630 pixels.

| Place | What is there |
|---|---|
| Left, from the top | A short green tag, the title in two to four lines with its last line in blue, one plain sentence, and the Hybrid Cloud Works logo |
| Right | One object that behaves the way the article's idea behaves, leaning a little to the left. A parking meter that has run out, for access that ends by itself |
| On the object | A stamp with the article's real result, such as an error code. Only when the article has one |
| Under the object | A small meter with the article's own threshold and limit. Only when the article has both |
| Top right corner | The logo of the article's provider, such as Azure: 72 pixels from the top and from the right edge, and a little see-through |

The rules behind it:

- **One object, not a scene.** No people, robots, clouds, padlocks or gears.
- **Each article gets its own object.** The look repeats; the object does not.
- **Everything on it is true to the article.** A number, a code or a stamp that
  the article does not contain is left off by the code, whatever the model
  suggested. The title on the cover is the article's own words, in order.
- **Colours:** navy `#072947` turning to `#00589c`, green `#00c98a`, azure
  `#00a8ff`, light blue `#29bdff`, amber `#ffac03`, red `#ff4940`, and gold
  `#ffc958` for one detail of the object. They are in
  [`style.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/cover-style/style.js).

### The provider's font and logo

An article's provider decides the font of the words and the logo in the corner.
An article with no provider gets Figtree, the site's font, and no corner logo.

| Provider | Font on the cover | Why |
|---|---|---|
| Azure | Selawik | Azure pages use Segoe UI, which Microsoft does not allow others to pass on. Selawik is the free font Microsoft made to the same measurements |
| Google Cloud | Google Sans | The font of its pages |
| GitHub | Mona Sans | The font of its pages |
| AWS | Figtree | Its pages use Amazon Ember, and the maker of that font does not allow it to be changed |
| The others | Figtree | Their pages have no font of the provider's own |

## How a cover is made

1. **A text model reads the article and plans the cover**: the object, the tag,
   the sentence, the stamp and the meter. This is the **Cover plan** task under
   [AI Engine → Tasks](https://hybridcloudworks.com/admin/ai-engine). When it is
   switched off or fails, the cover is made from the title alone.
2. **The code checks the plan** against the article, as described above.
3. **An image model draws the object**, on plain navy, and is told to write
   nothing. This is the **Cover art** task, the one paid image of a cover.
4. **The code puts the cover together.** It cuts the object out of its
   background and draws every word, the stamp, the meter and both logos.

The image model never writes the words because image models misspell them and
cannot copy a logo. The words are drawn as shapes because the server has no
fonts installed.

The code is in `functions/src/lib/cover-style/`.

## How to get one

1. Open the article from the
   [Review Queue](https://hybridcloudworks.com/admin/review-queue).
2. Check that its provider is right. It decides the font and the corner logo.
3. Leave **AI Image Prompt Override** empty. Text in that box is sent to the
   image model as it is, and the picture that comes back is used without the
   house style.
4. Press **Generate AI Cover**. The new cover shows in the Images panel. The
   previous one stays in the gallery.
5. If you do not like the object, press it again. Each press makes and pays for
   one new image.

To try the style without an article, open **HCW cover** on
[Image Prompts](https://hybridcloudworks.com/admin/image-prompts) and press
**Generate**.

## When another set is used instead

A cover is made from the first of these that applies:

1. The text in the override box.
2. The image set the article names itself.
3. A [style pack](style-packs.md) made for a topic that is in the article's title.
4. The image set assigned to the provider's page on Image Prompts.
5. The style pack that is the default, when there is one.
6. **HCW cover**.

So a page that already has a set of its own keeps it. To move that page to this
style, assign **HCW cover** to it.

## Changing the style

- **The object's look** (its colours, its background, what to avoid) is the
  **HCW cover** set on Image Prompts. Saving it keeps your wording and the
  earlier wording in its history. Deleting it brings the original back. It
  cannot be archived or renamed, because it is what a cover is made from when
  nothing else applies. **Duplicate** it to start a set that is laid out the
  same way.
- **The words, positions, fonts and logos** are in the code, in
  `functions/src/lib/cover-style/`.
