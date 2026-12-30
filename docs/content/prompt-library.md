# Prompt library

**Admin > Creative > Prompt Library** shows every prompt the site works with, on
one page, by what it makes. It is for finding a prompt, copying it, and getting
to the place where it is changed. An editor can open it.

## What is on it

| Part | What it holds | Where it is changed |
|---|---|---|
| **Diagrams** | Two prompts: the wide diagram on the page of an architecture design, and the tall chart inside an article | In the code, `frontend/src/data/diagramPrompts.js` |
| **Pictures in a style** | The style packs that are installed, by name and version, and the prompt of every image set in use | Admin > Image Prompts |
| **Writing** | The prompt every forged draft is written with, and your rules under it | Admin > Forge Studio, on the Voice tab. The [writing guidelines](writing-guidelines.md) that go in front of it are changed there too |
| **Built into the site** | Every job the site gives an AI, with what it does and where | The words are in the code. The model for each is in Admin > AI Engine, on the Tasks tab |

The page only reads. It keeps no copy of a prompt, so it is never behind the
place a prompt is changed. When one part cannot be read, it says so, and the
others are still there.

## Drawing a diagram with it

1. Under **Diagrams**, pick a design in **Fill it in from a design**. The text of
   its page becomes the source, and the pack of its cloud is chosen. For an
   article, paste the section under **What to draw from** and choose the pack
   yourself.
2. Press **Copy** and paste the prompt into an AI agent that has the designer pack
   named in it. The pack holds the cloud's official icons, the drawing rules and
   the checks. The FinOps designs are built on Google Cloud, so they use that pack.
3. The agent gives back a draw.io file, a picture, alt text and a caption. Look at
   the picture before you use it.
4. In an article, the picture goes in like any other. For a design, follow
   [Design diagrams](design-diagrams.md).

Nothing is sent from the page, and copying costs nothing.

## What stays private

The site's code is public, so it holds no style of its own here. A style pack is a
zip that you upload, and the server never hands its instructions out, not to this
page either. The page shows its name, its version and its one line of description,
to a signed-in editor only. See [Style packs](style-packs.md).

## Changing a diagram prompt

Edit the rules in `frontend/src/data/diagramPrompts.js` and raise
`DIAGRAM_PROMPT_VERSION`, which the page shows. The tests hold each prompt to its
numbered rules, its pack and an example that is on the site.
