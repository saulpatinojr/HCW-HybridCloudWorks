# Writing guidelines

Three files say how everything written for the site should sound:

| File | What it decides |
|---|---|
| `voice.md` | How the author sounds, whoever they write for |
| `tone.md` | How that adapts to the reader and the place |
| `content-guidelines.md` | What makes a piece accurate, useful and ready to publish |

They are the owner's own words, so this public repository holds none of them. They
are kept on the site's server, behind the admin sign-in. The code here knows how to
keep a file, change it and hand it to the AI
([ADR 0060](../decisions/0060-writing-guidelines.md)).

## Reading and changing them

Open **Admin > Forge Studio > Voice & profile**. The first card is **Your writing
guidelines**. Each file is changed by itself:

- **Read or edit** opens the text. **Save as a new version** keeps it and uses it.
- **Upload** takes a Markdown file from your computer and uses it.
- **Download** gives you the version picked in the list, under the file's own name.
- **Use version** goes back to an earlier one. The newest ten are kept.
- **Stop using** writes without that file. Its versions stay.

A change is used within a minute. An editor can read the files. Changing one needs
the publisher role, because it changes how everything after it sounds.

A file is refused, with the reason, when it is empty, has no title line that starts
with `# `, is longer than 40,000 characters, or says in its own header that it is
another of the three. It is also refused
when it was not saved as UTF-8. If the file changed after you opened it, your save
is refused and your words stay in the box: copy them, then reload the page.

## Which writing tools read them

The same card has a list, **Which writing tools read them**. It is made from the
code that does it, so it cannot fall behind. At the time of writing:

| Reads them | Where |
|---|---|
| Forge drafting | Forge Studio, New Content, drafts from a link or a recording, the nightly Auto-Forge, the newsletter's subject and introduction |
| Draft writer | Drafts, **Start from a web link** and **Improve this draft** |
| Content Inspector | The post it writes from an article that was read |
| Forge Studio assist | The AI actions in Forge Studio, and the AI buttons beside Title and Subtitle on Drafts |
| Social captions | The Social Hub button, and the caption made when a piece goes live |
| Podcast and Listen & Learn scripts | The style and the quality rules only. The two hosts are characters, not the author |
| Deep review | Holds a draft to them, and says where it breaks them. Its list of claims does not need them |
| The owner's agents | Through [the writing guide](../runbooks/agent-content-api.md) they read before they draft |

These do not, on purpose:

- **The two public explain buttons** (cloud pricing and landing zones). Anyone can
  press them, and a visitor could try to make the answer repeat a private file.
- **Captions made by Agentic AI on the owner's computer.** Its queue carries only
  text that is already public ([ADR 0052](../decisions/0052-agentic-ai-local-worker.md)).
- **Interview drafts.** The words are the guest's and are not changed.
- **Tools that score, sort, check facts or answer the owner privately.** Nothing
  they write is published.

Pages whose words are typed in the code, and anything written outside the site, do
not read them either. Download the files and give them to whatever writes those.

## Which instruction wins

1. Facts, privacy and safety.
2. What was asked for in this one piece.
3. The three files, on how the words sound, who they are for and what is good
   enough to publish. The task's own rules, on its fields, its lengths and its
   layout blocks. Each wins on its own subject.

The order is in front of the files every time they are sent
(`functions/src/lib/writing-guidelines/prompt.js`). One rule is outside the files
and goes with every voice: the AI may not make up something the author did, said or thinks.

While `voice.md` is not in use, the tasks that always had a voice keep the site's
built-in one (`functions/src/lib/content/owner-voice.js`). It is never sent beside
`voice.md`.

## Connecting a new writing tool

Every AI task in `functions/src/lib/ai/tasks.js` that answers in words has a
`writing` row: `readsGuidelines()`, or `noGuidelines('why')` with the reason the
owner will read. The AI router does the rest. A test refuses a task without one.
