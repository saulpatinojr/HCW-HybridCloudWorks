# Vault convention: folders, names, tags and who writes what

The HCW Obsidian vault is the owner's folder of notes on their own computer.
Obsidian is the note app that opens it. Several programs put files into that
vault, and until now each one named its files its own way. Generated
references, for example, got a title cut off at 60 characters followed by a
40-character code. This page is the one rule set they all follow from now on,
and the list of every program that writes or shapes a vault file (the
**creator registry**).

It was written for [#2177](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2177).
That issue is a foundation step only. **Nothing here renames or moves a file
that already exists.** Existing files are tidied later, in their own approved
step.

The rules are code as well as words:
[`obsidian-plugin/src/vault-convention.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/obsidian-plugin/src/vault-convention.js)
holds them, and the plugin, the idea scripts and the server's tests import
that one file instead of keeping their own copy. To keep each part short
enough to read, the rules are written in four files beside it
(`vault-convention-data.js`, `-names.js`, `-properties.js` and `-body.js`),
and `vault-convention.js` passes all of them on, so a caller only ever imports
`vault-convention.js`. If this page and that file
ever disagree, the file is what runs; fix whichever is wrong.

## The rule in one line

**The file name is for a person. The identity is in the properties.**

Properties are the `key: value` lines at the top of a note between two `---`
lines (Obsidian's name for what other tools call front matter). A program finds
a note by its `hcw_id` property, never by its file name, so the file name can
be whatever a person would call it.

- **Folders say what a file is for.**
- **Tags say what it is about.**
- **Properties say what it is and what state it is in.**

## Folders

| Folder | What goes in it | Written by |
|---|---|---|
| `Ideas/` | Idea notes, one idea per note | By convention a person, with the [idea notes runbook](../runbooks/obsidian-idea-notes.md) and its template (who made the files already there was not checked) |
| `Drafts/` | Article drafts ready to upload on Admin → Drafts | The promotion script |
| `Speaking/` | Talk notes | The owner |
| `Hermes/Inbox/`, `Hermes/<Project>/` | Hermes's agent work | Hermes's own local skill |
| `Reference/<Source>/<YYYY-MM>/` | Copies of site content for reading and linking | The Second Brain plugin |
| `Reference/<Source>/Undated/` | The same, when the source has no trustworthy date | The Second Brain plugin |
| `HCW/Notes/` | Notes enrolled in two-way sync with the site | The Second Brain plugin (unchanged until a separate decision) |
| `HCW/Conflicts/` | Recovery copies made when two edits collide | The Second Brain plugin (unchanged) |

Private outreach material has no folder here on purpose. It stays outside
every automated creator.

`HCW/Site/` is where the plugin put references before this convention. The
references already there stay where they are (see "Normal sync never mass
renames" below).

### Source folders under `Reference/`

Each Second Brain source (a database container on the site that the brain is
allowed to read, listed in `SOURCES` in
[`functions/src/lib/brain/sources.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/brain/sources.js))
has one person-readable folder name. A test,
[`vault-registry.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/brain/vault-registry.test.js),
fails when a source is added or removed without this table, the code's
`SOURCE_LABELS` and the registry changing with it.

| Source container | Folder | What it holds |
|---|---|---|
| `content` | Site content | Articles and pages from the content pipeline |
| `frameworks` | Frameworks | Framework pages |
| `designs` | Designs | Design pages |
| `newsletters` | Newsletters | Newsletter issues |
| `social_posts` | Social posts | Social posts (their caption is their text) |
| `recordings` | Recordings | Stored recordings that have text |
| `podcast_transcripts` | Transcripts | Transcripts |

## File names

A file name is a plain statement or question, in sentence case, of about 70
characters or less.

- **No** date, hash, id, status, series number or `blog-` prefix, unless the
  order itself is the point (a numbered series a person reads in order).
- The full title, slug, status, dates and series position go in the
  properties.
- A long title is cut at the last clause break (a full stop, colon, semicolon,
  dash or comma) that keeps at least 40% of the room, otherwise at the last
  space. It is cut inside a word only when there is no space at all (one very
  long word, or a script written without spaces).
- Characters that Windows, macOS or an Obsidian link cannot hold are replaced:
  a colon becomes ` - `, a slash or bar becomes `-`, a double quote becomes a
  single quote, and `? * < > # ^ [ ]` are dropped. A name never ends in a dot
  or a space, never starts with a dot (which hides a file), and is never a
  Windows device name (`CON`, `NUL`, `COM1` and so on), even with a dot and
  more after it: `CON.txt` becomes `CON note.txt`. Titles in any language are kept as they
  are.
- An empty title becomes `Untitled`.

Agent work: `Hermes/Inbox/<Plain title>.md` or `Hermes/<Project>/<Plain title>.md`.

Generated references: `Reference/<Source>/<YYYY-MM>/<Short title>.md`, or
`Reference/<Source>/Undated/<Short title>.md`.

A generated title can carry parts a machine added, not a person. Before a
reference is named, only those parts are taken out (`referenceName` in the
module): a `blog-` prefix, a `--<id>` suffix, a hash, an id, and a date or
timestamp (`2026-04-30 11-05-53`). An id here is only one of the shapes our
programs make: the server's `ref_<hash>`, a UUID (a long random id in five
groups, such as `00000000-0000-0000-0000-000000000001`), or a run of letters
`a` to `f` and digits at least eight long. Words a person wrote after `--`,
such as `Plan--phase-12`, are kept. Nothing else is changed or
guessed: a slug keeps its hyphens. When nothing a person wrote is left (a
recording named only by its timestamp), the name is the source's untitled
name, such as `Untitled recording`, and a second one on the same day gets the
clash rules below. The full title, as the site gave it, is always kept in the
`title` property. Notes a person names are only checked and warned about;
nothing renames them.

### Month folders

The month is the date the thing was **made or published**, which does not
change. It is never the date it was last edited (`updatedAt`), because then an
old article edited today would move into this month's folder. A missing or
unreadable date goes to `Undated`, and so does a day that does not exist in
its month (`2026-02-31`).

### The date each source sends

The server works the date out and sends it as `datedAt` on each reference,
beside `updatedAt` (which it still sends, for showing only). The fields are
read in the order below, and the first one holding a date that can be trusted
wins. The list is code, `DATED_FIELDS` in
[`reference-shape.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/brain/reference-shape.js),
and a test fails if a source has no row there or a row names `updatedAt`.

A date is trusted only when it is written as an ISO date (`2026-03-14`, or
with a time after it), the day exists in its month, and the year is between
1990 and 2200. A stored timestamp object is read too. Anything else, such as
`March 14, 2026`, is sent as `null` rather than read with a guessed time zone.
`null` means the reference goes to `Undated`.

| Source | Fields, in order | Why |
|---|---|---|
| `content`, `frameworks`, `designs` | `publishedDate`, `datePublished`, `Published At`, `blogPublishedAt`, `publishedAt`, then `Created At`, `createdAt` | The published-date names are the same list, in the same order, that the public site sorts by (`cp_sortDate`). A publish keeps an earlier published date. A piece never published is dated by when it was made. |
| `newsletters` | `sentAt`, `createdAt` | `sentAt` is written once, when the issue is sent. `scheduledAt` is left out because a reschedule moves it. |
| `social_posts` | `createdAt` | Written once, when the post is made (or first copied in from the scheduling service). `scheduledAt` is left out because a reschedule moves it. |
| `recordings` | `recordedAt`, `createdAt` | When it was recorded; a pasted transcript with no recording time is dated by when it was stored. Neither can be changed by an edit. |
| `podcast_transcripts` | `source.recordedAt` | A transcript made from a recording is dated by the recording. `generatedAt` and `approvedAt` are left out because making the transcript again replaces the whole record and stamps both again. |

Two of these cannot follow the default fully; see "Known differences" below.

### When two names clash

No hash is ever added. In order:

1. The source and month folders already keep most titles apart.
2. Then a fact a person knows: the day (`(14 Mar)`), then the status
   (`(published)`).
3. Then a small number: `(2)`, `(3)`.

A day or status that would make a name this page refuses (too long, or a
status that holds a date or an id) is skipped, and the small number is used
instead.

Names are compared without regard to upper and lower case, because Windows
and macOS treat `Note.md` and `note.md` as the same file. A path is worked out
**once**, when the note is first written, and pinned in the plugin's saved
state. A program never overwrites or takes over a note a person made. If the
site's title changes later, the `title` property changes and the file name
stays.

## Tags

Only `topic/` tags, in the `tags` property, lower case with hyphens. The list
is the code's `TOPIC_TAGS`:

```text
topic/azure  topic/aws  topic/gcp  topic/hybrid-cloud  topic/agents
topic/ai  topic/kubernetes  topic/docker  topic/devops  topic/security
topic/finops  topic/data  topic/speaking  topic/mission-control
```

- At most three on a generated reference, five on a human or Hermes note.
- **No tag is better than a guessed tag.** A tag from the site becomes a topic
  tag only through the alias list (`TAG_ALIASES`). Today that list holds only
  each topic's own words (`Azure`, `hybrid cloud`, `hybrid-cloud`). Anything
  else is reported as unmapped in the preview report, and left off.
- Status, source, date, id, people, companies and events are not tags.
- No creator or agent adds a new tag on its own. Adding one is an owner
  decision, made in `TOPIC_TAGS` and this list together.

## Drafts and their tags

A promoted draft (written by
[`promote-idea.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/ideas/promote-idea.mjs)
into `Drafts/`) is a vault note that is also uploaded to the site, on Admin →
Drafts. So it follows the same naming rules, and one tag rule is different.

- **Its file name is the idea's plain title**, by `plainName` in the
  convention code: `Drafts/What a small lab teaches about cloud costs.md`. No
  `blog-` prefix, date, hash or id; the person's own capitals are kept. A
  title that is only a date or an id leaves nothing to name the file by, and
  the script asks for `--name` instead. A clash with a file already in
  `Drafts/` is settled by the rule above (`freeName`: the day, then the
  status, then `(2)`), and the script says so. A name given with `--name` is
  used as given, or refused if it is taken; it is never changed.
- **The upload does not read the file name.** It sends only the file's text
  (`useMarkdownDrafts.js`, the request is `{ markdown, origin }`), and the
  draft's id comes from its title (`markdownDraftContentId` in
  [`drafts-markdown.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/cms/drafts-markdown.js)).
  The `blog-` rule belongs only to the old repository import,
  `REPO_DRAFT_PATH_PATTERN` in
  [`repo-draft.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/cms/repo-draft.js),
  which the upload does not use.
- **Its properties.** The upload reads exactly seven: `title`, `subtitle`,
  `date`, `track`, `part`, `tags` and `reading` (`parseRepoDraft` in
  `repo-draft.js`, and `parseMarkdownDraft` in `drafts-markdown.js`, which
  passes only those and the body on; the stored draft is built from them).
  The script adds four more for the vault, which the upload ignores:
  `slug` (the short hyphenated name the draft used to be called by; the site
  makes its own address on first publish), `theme` (the idea's group;
  `part` is the position in a series), `status: drafted`, and
  `vault_topics`.
- **Decision on tags (#2177, its fourth pull request): `tags` on a draft are site tags.**
  The upload publishes them exactly as written, so they are the idea's own
  tags as before, in the same order, minus any `topic/` tag. A vault topic
  tag is never written into `tags` of a draft. Vault topics go in
  `vault_topics` (the code's `DRAFT_TOPICS_PROPERTY`), worked out only
  through the alias list (`topicTagsOf`), at most five. A tag with no alias
  is reported when the script runs and is not invented into a topic. A
  `topic/` tag in the idea is reported as kept off the site's tags; add a
  plain site tag to the idea, or on the Drafts page, if the site should have
  one. `idea-promotion.test.js` in `functions/` proves the upload ignores the
  four vault properties and gets no `topic/` tag.

Idea notes themselves may carry either kind of tag: `topic/` tags for the
vault, and plain lower-case words, which become the draft's site tags. The
[idea checker](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/ideas/check-idea-notes.mjs)
warns, and never fails a note or renames it, on a file name holding a hash,
an id, a date or a `blog-` prefix (the name checks above, `nameProblems`),
on a tag that is neither on the topic list nor one of its aliases, and on
more than five topics.

## Properties of a generated reference

| Property | What it holds |
|---|---|
| `title` | The full title from the site |
| `tags` | Topic tags only, at most three. One tag written on its own (`tags: topic/azure`) is checked as a list of one; any other value that is not a list is refused |
| `hcw_id` | The reference's identity: the server's `sourceKey` for the source and record. Never in the file name |
| `hcw_type` | `reference` |
| `hcw_source_label` | The source's folder name, for example `Site content`. The checker refuses a label that differs from the folder the note is filed in |
| `hcw_source` | The admin link it came from |
| `hcw_status` | The site's status, when it has one |
| `hcw_dated` | The stable date the month folder came from, or empty |
| `hcw_updated` | When the site last changed it (shown, never used for the folder) |
| `hcw_reference_truncated` | `true` when the site's text was longer than the part kept |
| `hcw_convention` | The convention version that chose the path (`CONVENTION_VERSION`) |

## What a reference note says

1. **What this is:** the site's summary, or the first clean paragraph of the
   text.
2. **Where it came from:** `Source: [Site content](link) · 2026-03-14`.
3. **Source notes:** the rest of the text, as Markdown. The paragraph that
   opened the note is not repeated here, even when a heading or code came
   before it; if it was shortened to open the note, the words that were cut
   off stay here in its place. When the site's summary opens the note, a
   paragraph that is exactly the summary is not repeated either, but a longer
   paragraph that only starts with the same words is kept whole.

Raw structured data (JSON, the format programs use to store records) never
opens a note, including a piece of it that was cut off part way (`[1,2,3`, or `[true` with
nothing after it), and by default is left out of it, with a line saying so and
pointing at the source link. A "Why it matters" section is never written by a
program; it waits until someone has actually assessed the piece. Nothing is
invented.

The [samples folder](vault-samples/README.md) shows a reference
from each kind of source text, an idea note, a draft and a Hermes note, all
with made-up data.

## Normal sync never mass renames

The plugin records the path of every reference it has written
(`state.references[id].path` in
[`references.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/obsidian-plugin/src/references.js)) and keeps using it.
The new path rule only applies to a reference the plugin has never written,
and only when the site's answer says it sends the dates the rule needs
(`referenceFormat` 2 or higher). A reference already written keeps its pinned
path, and its text keeps the format it was first written in: an `HCW/Site/`
reference is still updated in place in the old format. A new reference is
written only where no file exists yet, so a note a person made at that path
(in any mix of upper and lower case) is never overwritten or taken over. If
a person deletes a new-layout reference, or puts their own note (one without
that reference's `hcw_id`) at its path, the plugin drops the pin and writes
the reference again as a new one, at a free name, leaving their note as it
is. A folder that differs only in case from one already in the vault is
reused as the vault spells it. The choice is made page by page, so a server
rolled back part way through a sync files that page's new references under
`HCW/Site/`. A format change is therefore never a rename: existing files move only in the
later, separately approved clean-up, which reads the preview report
(`previewReport` in the convention code) first: where each file would go, the
name clashes, the undated items, the unmapped tags and anything blocked.

## The creator registry

Re-checked against the code on 2026-12-13. "Writer" means it puts files in the
vault; "shaper" means it decides what goes into a file without writing it.

| Creator | Role | Code or skill | Folder | Identity | Sample | Tests |
|---|---|---|---|---|---|---|
| Second Brain references | Writer | [`references.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/obsidian-plugin/src/references.js): new references take their path from `referencePath` and their text from `encodeReference`; references already written in `HCW/Site/` keep `notePath` in [`notes.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/obsidian-plugin/src/notes.js) and `encodeNote` in [`note-format.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/obsidian-plugin/src/note-format.js); written by [`vault-files.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/obsidian-plugin/src/vault-files.js) | New references `Reference/<Source>/<YYYY-MM or Undated>/` (from a site sending `referenceFormat` 2 or higher); references already written stay pinned in `HCW/Site/<title>--<hcw_id>.md`, and an older site still gets that path for new ones | `hcw_id` (`sourceKey`) | `reference-*.md` | `references.test.mjs`, `engine.test.mjs`, `vault-convention.test.mjs` |
| Enrolled notes | Writer | `enroll()` and `apply()` in [`engine.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/obsidian-plugin/src/engine.js), the picker in [`main.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/obsidian-plugin/src/main.js) | `HCW/Notes/<title>--<id>.md`, unchanged | `hcw_id` (a random id given at enrolment) | none (unchanged) | `engine.test.mjs`; `vault-convention.test.mjs` pins the path |
| Recovery copies | Writer | `preserve()` in [`engine.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/obsidian-plugin/src/engine.js) | `HCW/Conflicts/Recovery- <title>--<id>.md`, unchanged | `hcw_id`, and the original's id in `hcw_links` | none (unchanged) | `engine.test.mjs`; `vault-convention.test.mjs` pins the path |
| Idea promotion | Writer | [`promote-idea.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/ideas/promote-idea.mjs), `planPromotion` in [`idea-notes.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/ideas/idea-notes.mjs), folder check in [`promote-paths.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/ideas/promote-paths.mjs) | `Drafts/<Plain title>.md` (see "Drafts and their tags") | `title` (the Drafts upload makes the draft id from it) | `draft-from-idea.md` | `idea-notes.test.mjs`, `idea-vault-convention.test.mjs`, `idea-promotion.test.js`, `docs-content-guard.test.js` |
| Idea notes | Person (the runbook's convention; who made the files already in `Ideas/` was not checked) | Whoever follows the template and checker in the [idea notes runbook](../runbooks/obsidian-idea-notes.md) and [`check-idea-notes.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/ideas/check-idea-notes.mjs) | `Ideas/` | `title` | `idea-note.md` | `idea-notes.test.mjs`, `idea-vault-convention.test.mjs` (the checker's warnings) |
| Brain reference shape | Shaper | `referenceOf` and `SOURCES` in [`sources.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/brain/sources.js); `datedAt`, `bodyFormat` and dialogue Markdown in [`reference-shape.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/brain/reference-shape.js); the index job in [`indexing.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/brain/indexing.js); the references route, `syncReferences` in [`handler-actions.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/brain/handler-actions.js) | none | `sourceKey(container, id)` in [`model.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/brain/model.js) | none | `brain.test.js`, `indexing.test.js`, `reference-shape.test.js`, `vault-registry.test.js` |
| Hermes vault skill | External | Hermes's local skill, outside this repository; updated separately, not here | `Hermes/Inbox/`, `Hermes/<Project>/` | Its own properties (not read here) | `hermes-inbox-note.md` | none in this repository |

### Checked and found not to be creators

These read or store content that ends up in references, but write nothing into
the vault themselves:

- **The content and agent draft pipeline** (Drafts, the Agent Content API):
  stores drafts on the site. They reach the vault only as references, through
  the brain.
- **Newsletters, social posts, frameworks, designs, recordings and
  transcripts:** brain sources (the table above), not writers.
- **The Doc Vault** (the admin portal's private document store, a different
  thing from the Obsidian vault): its [runbook](../runbooks/doc-vault.md) says
  nothing is exported to Obsidian yet. An export would be a new creator and
  goes through the gate below first.
- **[`.claude/CLAUDE.md`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.claude/CLAUDE.md):** points at the idea
  notes runbook and this page; writes nothing.

### Not verified

- Files already in the owner's vault that none of the creators above would
  produce. Their origin is not guessed; the later clean-up lists them for the
  owner instead of assigning them a creator.

## The new-creator gate

Anything new that would put a file in the vault (a new brain source, a script,
an export, a template, an agent action, a "save to vault" button) needs all of
these before it ships, in the same pull request:

1. A row in the registry above, and an entry in `CREATORS` in the convention
   code.
2. A purpose folder from the folders table (or an owner decision adding one).
3. A readable sample note in the [samples folder](vault-samples/README.md), with made-up data.
4. Its clash behaviour, using `referencePath` or the same rules.
5. Tests.

A new brain source cannot skip this: `vault-registry.test.js` fails until
`SOURCE_LABELS`, the registry and the source table above all have it.

## Known differences from the defaults, with the evidence

The issue asked for anything the code shows cannot work as written to be
flagged rather than quietly changed. These are the ones found:

1. **References live in `HCW/Site/` today, not `Reference/`.** New references
   will go to `Reference/`; existing ones stay pinned in `HCW/Site/` until the
   clean-up. From plugin 1.1.2 an `HCW/Site/` copy whose pin was lost (a
   reinstall, or a vault copied from another computer) is found by the
   `--<id>.md` end of its name and its `hcw_id`, and kept there, instead of a
   second copy being written under `Reference/`. For that time there are two places. The other option is to keep
   `HCW/Site/` as the root for references, which avoids the split but keeps a
   folder name that does not say what it holds. Recommended: `Reference/`, as
   the issue says.
2. **The plugin waits for a server that sends `datedAt`.** The server
   sends `datedAt` (see "The date each source sends"), and the references
   route says so with `referenceFormat: 2` beside `protocol: 1`. A server
   older than that sends neither. The plugin must not file new references as
   `Undated` just because the field is missing (they would be pinned there
   for good), so it uses the new path only for a page of references that
   carries `referenceFormat` 2 or higher, and the old `HCW/Site/` path
   otherwise (`usesConvention` in
   [`references.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/obsidian-plugin/src/references.js)).
3. **The `blog-` prefix was not needed by the Drafts upload** (settled in the
   fourth pull request). The upload (`useMarkdownDrafts.js` sending to
   `drafts-markdown.js`) only shows the file name and reads the text; the
   draft id comes from the title. `blog-` is required only by
   `REPO_DRAFT_PATH_PATTERN` in
   [`repo-draft.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/cms/repo-draft.js), the old
   repository import, which the upload does not use. So the promotion script
   now writes plain names, and there is one convention, not two. One side
   effect, handled: the test that keeps drafts out of `docs/content`
   ([`docs-content-guard.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/test/docs-content-guard.test.js))
   found them by their `blog-` name, so it now also flags any markdown file
   there that opens with a draft's front matter (a `title:` and a `track:`
   line), whatever it is called. Drafts already in the vault keep their
   `blog-` names; nothing renames them.
4. **A draft's `tags` are site tags, not vault topic tags** (decided in the
   fourth pull request; see "Drafts and their tags"). The draft reader passes `tags` to
   the site as they are, so writing `topic/finops` there would put that text
   on the site. The draft keeps the site tags exactly as before; vault topics
   go in a separate `vault_topics` property the upload ignores.
5. **Site tags are free text** (`tags`, `Tags` or `keyTopics`, up to 30). No
   verified alias list exists yet, so only exact topic words map.
6. **A dialogue transcript can only be prose once the server cleans it.** The
   plugin cannot tell a cleaned transcript from raw data reliably, so the
   server now turns a dialogue (a list of speaker turns, or the same stored
   as JSON text) into Markdown, one `**Speaker:** text` paragraph per turn,
   and marks any other body that is still structured data
   `bodyFormat: "raw"`; the note leaves that out. The server's test for raw
   data is the same rule as the plugin's (`opensWithRawData`), and
   `reference-shape.test.js` runs both over the same texts. Existing
   transcript references in `HCW/Site/` have their text (not their path)
   rewritten once on the first sync after the server deploy, as for any
   edit on the site.
7. **A transcript made from an article has no stable date.** It stores no
   date of its own except `generatedAt` and `approvedAt`, and making it again
   replaces both. It is sent with `datedAt: null` and goes to `Undated`. The
   options are to accept that (recommended for now: there are few, and the
   article it came from has its own reference with its date), or to have the
   transcript writer keep the first `generatedAt` when it makes a transcript
   again, which is a change to the podcast code and not part of this issue.
8. **Frameworks and designs have no writer in this repository.** They came
   over in the database migration, and nothing here saves them now, so their
   field names could not be read from a writer. They use the content rule,
   because they were migrated with the same shape. A record with none of
   those fields is sent with `datedAt: null` and goes to `Undated`, never to
   a guessed month.
9. **A piece's date can change once, when it is first published.** A draft
   is dated by when it was made, and the same piece by its published date
   once it goes live (and a newsletter by `sentAt` once sent). This follows
   the default, made or published, and moves no file: the plugin works a
   path out once, when it first writes the note, and keeps it.

## Where the remaining work is

#2177 was delivered in four pull requests: this page and the convention code;
the server part (`datedAt`, `bodyFormat`, dialogue transcripts as Markdown
and contract tests for each source); the plugin (new references use
`referencePath` and `encodeReference`; pinned paths, enrolled notes and
recovery copies are shown unchanged by `references.test.mjs`); and the
scripts and documents (done, the fourth pull request: plain draft names with
`slug`, `theme`, `status` and `vault_topics` in the properties, the site-tag
decision above, the idea checker's warnings, and the runbook, the template
and `.claude/CLAUDE.md` pointing here).

Still to come, outside #2177 and each in its own approved step:

- Tidying the files already in the vault (moving `HCW/Site/` references,
  renaming `blog-` drafts and machine-named notes), using `previewReport`
  first.
- A wider alias list (`TAG_ALIASES`), once someone has checked it against
  real site tags.
- The local Hermes vault skill, which lives outside this repository.
