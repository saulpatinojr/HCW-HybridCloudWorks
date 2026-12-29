# Style packs

A style pack gives the site a drawing style of your own. You upload it as a
zip on [Image Prompts](https://hybridcloudworks.com/admin/image-prompts), and
from then on the site draws covers and small article pictures in that style.

**This repository holds no pack.** It is public, and a style is the owner's.
The code here knows how to check a pack and how to draw with one; everything
that makes a style look like itself is in the zip, and the zip stays in the
site's private storage.

With no pack added, nothing changes: covers are made in
[the HCW cover style](cover-style.md).

## What a pack changes

| | HCW cover | A style pack |
|---|---|---|
| Who draws | An image model draws the object, and the site adds the words | The site draws everything |
| What it costs | One paid image a cover | The text model that fills in the form; no image model |
| What you get | A cover | A cover, a square version, and up to four small pictures for inside the article |
| Same look every time | Close | Exactly |

## Adding and using one

1. Open [Image Prompts](https://hybridcloudworks.com/admin/image-prompts) and
   find **Style packs**.
2. Press **Add a zip** and choose the pack. The site checks all of it and draws
   everything in it once. If anything is wrong, it keeps nothing and says which
   file and field to look at.
3. Press **Preview** to see its sample pictures. Nothing is saved.
4. Press **Make default** to make new covers in it. Or open its set in the grid
   above and assign it to some pages only.

The first version of a pack is in use as soon as you add it. A newer version
waits beside it until you press **Use**. The site keeps the last five versions,
so you can go back to an older one.

**Turn off** hides a pack and keeps it. **Remove** takes it out with every
version. The default pack can be neither turned off nor removed: press **Stop
using as default** or make another one the default first. Pictures already made
always stay.

An editor can look at packs. Adding and changing them needs a publisher.

## Which style an article gets

A cover is made from the first of these that applies:

1. The text in the article's override box. A form (see below) is drawn; any
   other text goes to the image model as it is.
2. The image set the article names itself.
3. A style pack made for a topic that is in the article's title (see below).
4. The image set assigned to the provider's page.
5. The default style pack.
6. **HCW cover**.

## A pack for one topic

A pack can say what it is for, in `pack.json`:

```json
"topics": ["Azure Firewall", "Event Hubs"]
```

Every article with one of these in its title takes that pack by itself, with
nothing to assign. The words have to stand in the title whole; capitals make no
difference. When the title has the topics of two packs, the longest topic wins.

The list on Image Prompts shows a pack's topics. They come from the version in
use, so a changed list needs a new version. **Turn off** stops the pack from
being picked. A pack without topics is never picked this way. The title is the
only thing looked at: a word that is only in the text does not count.

## The small pictures

They are made in the same run as the cover. Open the article in
[Drafts](https://hybridcloudworks.com/admin/drafts) and press **Place the
pictures**: each one goes beside the paragraph it draws. Nothing is saved until
you press Save.

## How a picture is made

1. **A text model fills in a short form**: the title's lines, one object, a few
   words, and what each small picture shows. It is told what the pack's own
   prompt says and which objects the pack has. This is the **Cover plan** task
   under [AI Engine → Tasks](https://hybridcloudworks.com/admin/ai-engine).
2. **The site checks the form against the article.** The title is the article's
   own words, in order. A number, a code or a result the article does not
   contain is left off. A small picture whose paragraph cannot be found is left
   out. No pack can switch these checks off.
3. **The site draws the pictures** from the form. The same form always gives
   the same picture.

If the model is off or fails, the cover is made from the title alone, with the
object whose meaning is closest.

To decide everything yourself, put a form as JSON in the article's override
box, with `"style"` set to the pack's name.

## What is in the zip

At most 5 MB, 15 MB once opened, and 60 files. It holds data only: nothing in
it is ever run, and a script or a web page in it is refused.

| File | What it holds |
|---|---|
| `manifest.json` | The pack's id and version, and every other file with its size and SHA-256. A pack that was changed after it was made is refused |
| `pack.json` | The name, the topics it is for (optional), colors, fonts, margins, the brush strokes, and how each part of a picture looks |
| `objects.json` | The objects: what each one stands for, and its shapes |
| `prompt.md` | What the text model is told about the style. `{{form}}` is where the site puts the form, and `{{faces}}` the mascot's faces |
| `mascot.json` | Optional. A character with faces, shirts for some providers, and a hand to hold an object |
| `samples.json` | Optional. Made-up forms for the preview |
| `fonts/*.json` | The letters as shapes, by weight, with `LICENSES.txt` beside them |
| `guide.md`, `README.md`, `previews/*.png` | For people. The site does not read them |

The exact fields are in
[`format.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/style-packs/format.js),
and a small complete example is in
[`style-pack-fixture.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/test/style-pack-fixture.js).

A few rules worth knowing:

- **Colors have names.** A drawing says `@ink`, and `pack.json` says what
  `@ink` is, either once or worked out from one color for each provider.
- **A version never changes.** To change a pack, give it a higher version
  number. The same version with other contents is refused.
- **The name stays.** Pages are assigned to a pack by its name, so a new
  version has to keep it.
- **Logos are the site's.** A pack says where the provider's logo and the
  site's logo go, and whether they stand on a light or a dark ground.

The code is in `functions/src/lib/style-packs/`.
