# Doc Vault: what goes here, what does not

> **Status: built on 2026-10-26** (owner request). The
> page is [Admin → Doc Vault](https://hybridcloudworks.com/admin/doc-vault). It
> works as soon as its storage exists; the one step that creates the storage is
> in [Set it up once](#set-it-up-once) and is the owner's.

**Scope:** what the Doc Vault is for, what to put in it and what to keep
elsewhere, how to add, read, copy, change, restore and delete a document, and
how it relates to your notes in Obsidian.

**Authority:** the vault only ever holds what you put in it, and it publishes
nothing. Every page and every request behind it needs the **publisher** role.

## What it is, in two sentences

The Doc Vault is a private shelf in the admin for what you want to keep: files
(agreements, certificates, invoices, pictures, slides) and your own writing (a
cover-letter template, an application you wrote out in full, notes). Nothing in it is shown on the public site unless you
tick it yourself as public evidence on a certification (see
[Show a document on the public site](#show-a-document-on-the-public-site)), and each
document remembers its last ten versions so a change can be undone.

## What goes here, and what does not

The Ambassador page has an **Evidence** tab too, and the two are easy to mix up.
They are separate on purpose.

| | **Doc Vault** | **Ambassador → Evidence** |
|---|---|---|
| What it holds | The files themselves, and your own templates, applications, letters and notes | Proof of a contribution to a programme: a talk, a certification, an article, with a link and a date |
| Who it is for | You, as a place to keep and copy from | A programme's review, as a record that you met its requirements |
| How it is organised | Category, tags and title | By programme, requirement and year |
| Adding to it | Upload files of any kind listed below, or paste a document | Add by hand, or import from Speaking, Certifications and Published content |
| Page | [Admin → Doc Vault](https://hybridcloudworks.com/admin/doc-vault) | [Admin → Ambassador](https://hybridcloudworks.com/admin/ambassador), the Evidence tab |

A rule of thumb: a paper or a piece of text goes in the Doc Vault. The record
that you did something, with its date, goes in Evidence. The two work together:
an application and an evidence item can each point at files in the vault, so a
file is stored once and used where it is needed (see
[Use a file from an application](#use-a-file-from-an-application)).

Also keep out of the vault: anything you want visitors to read (that is an
article: start it on [Admin → Drafts](https://hybridcloudworks.com/admin/drafts)),
passwords, API keys and other secrets (those belong in the Key Vault, one home
per secret), and other people's personal data.

## Who can use it, and why that role

Publisher or above. Here is the reasoning, so it can be changed on purpose and
not by accident:

- **Viewer** is the read-only role for watching the dashboards. It has no
  business reading private letters.
- **Editor** is the role an invited co-author gets to write and review
  articles. They need the content pipeline, not your applications and letters.
- **Publisher** is the first role trusted to put things in front of the
  public, which is the right bar for the place where the things that must never
  go public are kept. Super admin passes it too.

The role applies to every request, reading included: a private letter is as
private to read as to change. It is set in one place,
[`DOC_VAULT_ROLE`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/model.js).

**What that does not do.** Everyone you have made a publisher or super admin can
read, change and delete every document here. The vault records who made each
document, but it does not keep one publisher's documents from another's. If you
ever make someone a publisher who should not see these, change `DOC_VAULT_ROLE`
to `super_admin` (the file's own comment lists the other four places that move
with it). Every time a document is opened the vault writes a short record of
who and when (see [How "never public" is enforced](#how-never-public-is-enforced)),
so a shared role is at least visible.

## Set it up once

The vault keeps its documents in its own database container, called
`doc_vault`. The page and the API are deployed by the normal release, but a
container is created by a Terraform apply (Terraform is the tool that builds
the Azure resources from the files in `infra/`), and applying is yours to
confirm. Until it has run, the page shows "The Doc Vault has no storage yet"
and the API answers 503 `NOT_PROVISIONED`. Nothing is lost and nothing breaks.

1. Open the runs list for the `hcw-azure` workspace:
   <https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs>.
2. Open the newest run for the merge that added the Doc Vault. It should be
   waiting for confirmation.
3. Read the plan. You should see **1 resource to add**:
   `azurerm_cosmosdb_sql_container.hcw["doc_vault"]`, plus the same standing
   changes every run for this workspace shows (the plan check names them, and
   says the addition is declared). If the plan shows anything else being
   destroyed or changed, stop and do not confirm.
4. Choose **Confirm & Apply**. The container is created in a few seconds.
5. Open [Admin → Doc Vault](https://hybridcloudworks.com/admin/doc-vault) and
   press **Try again**. You should see an empty list and the line "Private.
   Only signed-in admins see this. Nothing here is shown on the public site
   unless you tick it Public on a certification." If you still
   see "no storage yet", wait a minute and press Try again once more.

If you would rather check by command first (PowerShell, from the repository
root; this only plans, it changes nothing):

```powershell
terraform -chdir=infra plan
```

A good plan lists the one container to add.

## Add documents

### Paste one

1. Press **Paste a document**.
2. Give it a **title**, choose a **category** (Template, Application, Letter,
   Agreement, Certificate, Invoice, Evidence, Image, Notes, Reference or
   Other), add **tags** if you like (separate them with
   commas; up to 12, each up to 40 characters) and a **related link** if one
   helps (an https address, or a page of this admin).
3. Paste the **text**. Plain text or markdown, up to 256 KB. It is stored and
   shown exactly as written; it is never turned into a web page.
4. Press **Add to the vault**. You should see the document open on the right
   and a message "Added to the vault".

### Upload files

1. Press **Upload files**, choose one or many files, and choose the category
   for files that do not name one.
2. Press **Upload**. The files go one at a time and each gets a line saying what
   happened. A file with a problem is reported and the rest carry on.

What happens depends on the kind of file:

- **A text or markdown file** (`.md`, `.markdown`, `.txt`, `.text`) is read, and
  its text becomes a document you can copy and edit here.
- **Any other file** (PDF, Word, Excel, PowerPoint, a picture, a `.csv`) is kept
  exactly as it is, as a **stored file**: an entry with a title, a category and
  tags, and the file under **Attached files**. What is accepted is under
  [Attached files](#attached-files) below.
- **The same file twice is kept once.** The vault compares the contents, not the
  name, and says "Already in the vault". A different file with a title that is
  taken is numbered, "Agreement (2)".

A text file can open with a block between two `---` lines, as an Obsidian note does:

```markdown
---
title: Cover letter for the Example Program application
category: Letter
tags:
  - outreach
  - example
link: https://example.com/role
---

Dear team, …
```

Four keys are read: `title`, `category`, `tags` (a `[list]`, a comma line, or
Obsidian's one-per-line form) and `link` (also `url` or `related`). Every other
key is **not kept**, and the result line names it so nothing disappears quietly.
Without a title in the block, the first `# heading` is the title, and after that
the file name.

### The same title again is a new version

Adding a document with the **same title and category** as one already in the
vault does not make a second copy. It becomes the newest version of the first,
and the text it replaces is kept in History. Case, accents, punctuation and
spacing do not matter ("Résumé, v2" and "resume v2" are the same title). If the
text is exactly the same, nothing is written and the result says so. Two
documents with the same title in **different** categories are two documents.

## Find a document

The page has two parts (since 2026-12-24).

- **On the left, the categories.** They work like folders: **All documents**
  first, then each category with how many documents it holds, then
  **New folder**, then **Trash**.
  Press one and the list shows only that category. A category is a label a
  document carries, so nothing is moved: to put a document in another one, open
  it, press **Edit** and change its category. On a phone the categories are one
  row across the top that scrolls sideways. You can add folders of your own:
  see [Add a folder of your own](#add-a-folder-of-your-own).
- **On the right, the list.** Each row shows the name, the category, the type
  (Text, or what a stored file is: PDF, Word, a picture), the size and the day
  it last changed. Above it:
  - **Search the vault** looks in titles, tags and categories as you type.
  - **Filter by tag** and **Filter by type** narrow the list. **Clear the
    search and filters** puts it back.
  - **Order** sorts it: newest first, oldest first, by name, or largest first.
  - The two square buttons switch between rows and tiles. The page remembers
    which you chose, in this browser only.
- **The buttons at the end of a row** act on that document without opening it.
  **Download** saves a stored file exactly as it was stored, and a text
  document as a Word file. **Move to Trash** asks first. In Trash the two
  buttons are **Put back** and **Delete forever** (which asks first).

Two things to know about the Type column:

- **Text documents** are the ones typed or pasted into the vault. A stored
  `.txt`, `.md` or `.csv` file is a stored file, so it is under **Other files**.
- A stored file's row says only "Stored file", with no size, when the page
  cannot tell what the file is: in **Trash** (the vault's file list leaves out
  documents in Trash), or when that list could not be read. Such rows are under
  **Other files** too. Opening the document always shows the file.

### Add a folder of your own

Since 2026-12-24 the list on the left is not fixed. The eleven built-in
categories are always there, and you can add up to 30 folders of your own
beside them. A folder of yours works exactly like a built-in one: it is in
every **Category** pull-down, and a document is filed in it the same way.

To add one:

1. Open [Admin → Doc Vault](https://hybridcloudworks.com/admin/doc-vault).
2. At the bottom of the list on the left, above **Trash**, press **New
   folder**. A small box opens in its place.
3. Type the name and press **Add** (or Enter). You should see the folder at
   the end of the list with a `0` beside it, and a "Folder added" message.
   **Cancel** (or Esc) closes the box without adding anything. This works
   while **Trash** is shown too: the folder appears on the list at once.
4. To put a document in it, open the document, press **Edit**, choose the
   folder under **Category** and press **Save changes**. A new document can
   be filed there from the start: press the folder first, then **Paste a
   document** or **Upload files**. The paste form's **Category**, and the
   upload panel's **Category for files that do not name one**, start on that
   folder.

If the box shows a red line under the name, nothing was added. It says which
rule the name broke:

| The line says | Why |
|---|---|
| "There is already a folder with that name." | Names are compared without regard to capitals, against the built-in categories and your own. `letter` is the built-in **Letter**. Letters that only look different are read as the same too: full-width letters (the wide forms some keyboards type) and an accented letter typed as two keys are stored in their ordinary form |
| "A folder name cannot hold invisible characters. Type the name again." | The name held a character that is not shown, such as a zero-width space. It usually arrives with text copied from a web page; typing the name by hand removes it |
| "That name is already used by the page." | **Trash** and **All documents** are places on the page, not folders |
| "A folder name can be at most 40 characters." | Shorten it |
| "The vault can hold at most 30 folders of your own." | Remove an empty one first (below) |

To remove a folder of yours:

1. Make sure it is empty. A folder that still holds a document cannot be
   removed, and a document waiting in **Trash** still counts: move its
   documents to another folder, or delete them for good, first.
2. Press the small cross beside the folder's name. It is shown only beside a
   folder of your own that holds nothing. You should see "Folder removed".
   This cannot be undone, but an empty folder holds nothing to lose: add it
   again with the same name if you change your mind.

If a document ever shows a category that is not on the list (a folder
removed at the very moment the document was being filed in it), the document
still opens and saves. Its **Category** pull-down shows that name first;
choose another folder and press **Save changes** to move it.

To rename a folder of yours:

1. On the list on the left, press the small pencil beside the folder's name.
   It is shown beside every folder of your own, whether or not the folder
   holds documents. The folder's row turns into a box holding its name.
2. Type the new name and press **Save** (or Enter). **Cancel** (or Escape)
   closes the box and changes nothing. The name follows the same rules as a
   new folder's name, in the table above.
3. While the server moves the folder's documents the box says "Renaming…",
   and for a folder with more than 100 documents it also says how many are
   left. Leave the page open until it finishes. You should then see "Folder
   renamed", and the folder under its new name in the same place on the
   list, with the same number beside it.

Everything filed in the folder moves with it, documents waiting in **Trash**
included. The page follows by itself: if the list was showing that folder it
now shows it under the new name, the **Category** pull-downs offer the new
name, and an open document shows it. Renaming does not make a new version of
any document and does not change its "last changed" date; only the folder
name on the document changes. Changing only the capitals of a name ("house"
to "House") is a rename like any other.

If you see something else:

| What the box says | What it means | What to do |
|---|---|---|
| "There is already a folder with that name." | A built-in category or another folder of yours has that name, capitals ignored | Choose another name |
| "…The rename may have stopped part-way; nothing is lost…" | The request failed in a way that does not say how far the server got (a lost connection, a timeout, a server error). The page reads the list again so you see what the server has. Nothing is lost either way | Look at the list. **Both names are there:** press the pencil beside the **old** name, type the same new name and press **Save**. **One name with "Rename not finished" under it** (this is what a change of capitals looks like, or a new folder whose old one is already gone): press its pencil and press **Save** with the name as it is. **Neither:** nothing was changed; try again. Finishing carries on where it stopped and never moves a document twice |
| "The documents could not all be moved this time." or "The server did not say whether the rename finished." | Three tries in a row moved nothing, or the answer was not one the page could read | Wait a minute, then finish it as in the row above |
| "The vault already holds the most folders of your own it can…" | A rename to a new name needs room for one more name while the documents move, and the vault already holds 30 folders of your own. Changing only the capitals of a name needs no room and still works | Remove an empty folder (the small cross), then rename |
| "An earlier rename into this folder has not finished…" | This folder is still being filled by a rename that stopped | Finish that one first: press **Save** with the name as it is. Then rename the folder |
| "That folder is no longer there." | It was removed or renamed in another tab | Press **Refresh** |
| "Renaming a folder arrives with the next server deploy. Nothing was changed." | The website is ahead of the server | Nothing to fix on the page: it works once the server is deployed (the owner's run of the [server deploy](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml)) |

A folder with the line "Rename not finished: press rename and Save to
finish." under its name has a rename that stopped part-way. Until you finish
it, the folder still shows every one of its documents and counts them, and
it cannot be removed while any of them is waiting to move.

Two things to know after a rename:

- A message that says some documents "stayed in the old folder" means the
  new folder already held a document with the same title (this can only
  happen when a rename is finished after a stop, and a document of that
  title was added to the new folder in between). Those documents stay where
  they were, the old folder stays on the list, and the new folder says
  "Rename not finished". Open each one and change its title or its
  **Category** by hand; renaming the old folder to the same name again then
  finishes.
- A document's **History** still shows the old folder name on the versions
  saved before the rename. Restoring one of those versions restores its
  text, title, tags and link and leaves the document in the folder it is in
  now; the message says so.

A built-in category has no pencil and no cross: it cannot be renamed or
removed.

If the list on the left shows "New folders arrive with the next server
deploy" in place of **New folder**, the website is ahead of the server. The
built-in categories work as before, and the button appears once the server
is deployed (the owner's run of the
[server deploy](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml)).

Where the names are kept: in one record inside the vault's own private
store, never in a document. A folder name is your own text, so it is written
to no log line, and the audit log says only "own folder" where it would name
a built-in category. The names are kept in the yearly content archive, with
the documents filed in them.

## Read, copy and edit

Press a document's name in the list. It opens in place of the list, full
width; **Back to the list**, above it, returns to the list as you left it.

- **Copy** puts the text on the clipboard exactly as saved.
- **Copy as plain text** does the same without the markdown marks (heading
  `#`, `**bold**`, link syntax), for pasting into a form or an email where the
  marks would show. A link keeps its address in brackets after its words.
- Both use the browser's clipboard, and fall back to the older copy command
  where the clipboard is blocked. The page's tests cover both ways and the
  refusal, but they run in a test browser, not in Edge, Chrome and Firefox on
  Windows: if Copy does nothing on yours, the page says so, and the text stays
  in a box you can select with Ctrl+A and copy with Ctrl+C.
- **Download .docx** and **Download .pdf** make a Word or a PDF file of the
  text shown, in your browser, named after the title. Nothing is sent anywhere
  to make it: the file is built on your computer from the text on the screen
  and saved by the browser's own download. Headings, bold, italic, bulleted
  and numbered lists (a list that starts at another number, such as 5, keeps
  it, at any level), quotes, code with its indents, and links are kept; a picture is written
  as its description, and a table is kept as its lines of text, not as a table. When you are reading an earlier version, that version is
  the one downloaded, and its file name says which.
  - The **Word** file keeps every character. Its numbered items are written
    with their numbers as text, the same numbers the PDF shows, so Word does
    not renumber them if you add an item later.
  - The **PDF** is drawn with the standard PDF fonts, which hold the Western
    European letters only. Curly quotes, long dashes and the euro sign are
    written as `'`, `"`, `-` and `EUR`; any other character (another alphabet,
    an emoji) shows as `?`. For such a text, download the Word file and save
    it as PDF from Word.
  - The code that makes these files loads only when you press one of the two
    buttons, so the rest of the admin is no slower for it.
- **Edit** opens the form. Saving keeps the text it replaces in History. Spell
  check is switched off in the text box on purpose: some browsers send what you
  type to a cloud service to check it, and these are private letters.

## Attached files

Owner decisions 2026-12-05 (letters and applications are kept here privately,
as Word or PDF files) and 2026-12-23 (agreements, certificates, invoices,
pictures and the like too). A document can hold **attached files** beside its
text, and a **stored file** is a document that is only its file.

What the vault accepts, and why:

- **PDF, Word (`.docx`), Excel (`.xlsx`), PowerPoint (`.pptx`), pictures
  (`.png`, `.jpg`, `.gif`, `.webp`, and a phone's `.heic`) and text (`.txt`,
  `.md`, `.csv`).** The vault checks the file's contents, not just its name: a
  PDF starts with the characters `%PDF-`, and an Office file is a packed folder
  (a ZIP) whose own list of contents names its parts. A file whose contents do
  not match its name is refused, so a renamed program or web page is never
  kept. An Office file with macros (small programs inside it) is refused, and
  so is an older one (`.doc`, `.xls`, `.ppt`): open it and save it in the newer
  format. An `.svg` picture is refused because it can carry a program.
- **At most 20 MB per file, and 10 files per document.** If a document needs
  more than ten files, store them as files of their own.
  The limit holds even when two files are attached at the same moment: each
  file takes one of ten numbered places, the database lets only one file
  into each place, and the file that would make eleven is refused and its
  copy removed.
- **A document in Trash keeps its files.** You can still download them, but
  you cannot add or remove one until you put the document back.

Where the files are kept: in the site's private blob storage (Azure's file
store for the site), in the `content` container under a `doc-vault/` folder.
That container is never served to visitors, and the folder is reserved: the
upload route editors use, and the Image Gallery, refuse to touch it, so only
the vault's own routes (publisher role) can read, add or remove these files.
The check compares a path the way storage reads it, so another spelling of
the folder (`./doc-vault/`, `x/../doc-vault/`, `doc-vault\`) is refused too,
and the gallery does not hand on a path with a `.` or `..` part or a
backslash at all.
The file's name, kind and size are kept beside the document in the vault's
database container; the name is never written to a log line or an audit row.

Every download is recorded the same way opening a document is: an audit row
saying who and when, and which file by its id, never its name or contents.

Adding a file does not change the document itself, so if the same document is
open in another tab, that tab can still save its text.

On the page, the **Attached files** box sits under an open document:

1. Open the document: press its name in the list.
2. In **Attached files**, press **Attach a file** and choose one file. The page checks it first (its name, its size and its first
   bytes) and says why when it cannot be attached; nothing is sent then.
3. When it is kept, it appears in the list with its kind, size and date, and a
   message says "File attached".
4. **View** shows a PDF, a picture or a text file on the page. Word, Excel,
   PowerPoint and `.heic` files are downloaded instead, because a browser
   cannot show them.
5. **Download** beside a file saves it under its own name. **Remove** asks
   first, then takes the file off the document.

### Use a file from an application

On [Admin → Ambassador](https://hybridcloudworks.com/admin/ambassador), open a
program's application and choose **Documents**.

1. **Choose from the vault** lists everything here: the stored files and the
   documents written here as text. Search by name, title or tag, narrow the
   list with **Category** and **Type**, press the eye beside a row to look at
   it, tick the ones you want and press the **Add** button (it says how many,
   for example "Add 1 file"). A text document is kept by a
   pointer to it, like a file, and downloads from the application as a `.md`
   text file.
2. **Upload files** stores new files here and adds them to the application in
   one step. Each is filed under a category guessed from its name and tagged
   with the program's name, so you can find it here too.
3. The files are grouped by what they are (Agreement, Certificate, Invoice or
   receipt, and so on). Change a file's type on its row if the guess was wrong.
4. **Remove** takes the file off the application only. It stays in the vault.

An evidence item has the same two buttons under **Files**.

### Use a file as a certification's evidence

On [Admin → Certifications](https://hybridcloudworks.com/admin/certifications),
open a certification and find the **Evidence** box.

1. **From URL** adds a row for a link (a badge page, a transcript online).
2. **From Docs** lists everything here, the same list as above. Tick the
   ones you want and press **Add**. The certification keeps a pointer to
   each; the file stays here, and **Remove** (the bin on its row) takes it
   off the certification only.
3. Press **Save**. Opening this list needs the publisher role; without it,
   **From URL** still works.

These documents are private unless you tick **Public** on one (next section):
the public certifications list shows only ticked items. An Ambassador evidence item filed from the certification points at the
certification, so it shows the same links and documents under "From the
record" without a second copy. Change them on the certification.

If you move a file to Trash here while an application points at it, its row
there says "Not in the vault". **Put back** in Trash brings it back.

The website and the server go live separately: the website when its change
merges, the server when the owner runs its deploy. Until the server part is
deployed, the box says "Attached files are not available yet", and everything
else on the page works as before.

### Show a document on the public site

Since 2026-12-26 ([ADR 0054](../decisions/0054-public-certification-evidence.md))
a stored file can be shown to visitors as evidence of a certification. It is
the only way anything here reaches the public site, and it happens only when
you tick it.

Before you tick: a visitor who can see a document can also save it, and the
file's name is shown with it. Tick only what is fine to be public, and check
that it shows no candidate number, address or score you want kept private.

1. Open [Admin → Certifications](https://hybridcloudworks.com/admin/certifications)
   and open the certification.
2. In the **Evidence** box, tick **Public** on the row of each link or
   document a visitor may see. A row that cannot be ticked says why when you
   point at it: a Word, Excel or PowerPoint file, an HEIC picture or a text
   document cannot be shown by a browser, so save it as a PDF, add that to
   the vault and tick the PDF instead.
3. Press **Save**. Ticking a document needs the publisher role; an editor
   can tick a link only. Showing a hidden certification on the Certifications page
   while one of its documents is ticked needs the publisher role too.
4. Open the **Publishing** tab and press **Publish snapshot**. The public
   list changes only when you publish.
5. Check it: on the [Certifications page](https://hybridcloudworks.com/certifications), find
   the certification's card and press its document icon. You should see the
   Evidence window with the items you ticked, and a document should open
   inside the window.

To take a document back, untick **Public** and press **Save**. The file stops
being served at once, before any publish. Until the next **Publish snapshot**
the Evidence window may still list its name; opening it then says the
document is not available. Moving the document to Trash here, or hiding the
certification from the Certifications page, closes it the same way.

### Reading a document to fill a form

The server can read one document from the vault and suggest values for a form
that is being filled in: the fields of an evidence item (its title,
description, date, link, technology, tags and counts), or the answers to an
application's questions.

**How it works on the page.**

1. On an evidence item (under **Files**) or in an application (under
   **Documents**), add a document with **Choose from the vault** or **Upload
   files**.
2. The row says "Reading the document…", usually for a few seconds and at
   most a minute, then what it
   filled, for example "Filled from this document: Title, Date, Technology."
   Several documents are read one after another.
3. A box that is still empty after a reading is shown in light yellow with the
   words **Still needed** under it. Type in it and the mark goes away.
4. Nothing is saved by a reading. Press **Add**, **Save** or **Save details**
   as usual to keep what you accept.

A reading fills a box only when the box is empty. It never replaces what you
typed, and it never replaces what another document filled. The small scan
button on a file's row (its label is "Read", the file's name, "again") reads
that document again, and can then correct only
what that same document filled before. In an application, only the questions
answered in free text are filled; a choice, a yes or no, a link and a profile
field are yours to give. An answer longer than its question allows is not used
and is never cut.

Three cases where nothing is read, and no line appears on the row:

- An application whose program has no question list, and where no question
  has been typed under **Responses** yet. Type the questions first, then press
  the scan button on the file's row.
- A file that was uploaded by an admin without the publisher role, or while
  the server was older than the vault's file routes. Such a file is kept in
  the older private store, not in the vault.
- An application that has been submitted. Its boxes are switched off.

If the row says "Reading a document arrives with the next server deploy", the
website is ahead of the server; the form works by hand until the deploy.

**What it reads, and what it cannot.**

| It can read | It cannot read yet |
|---|---|
| A text document (its own text) | A scanned PDF, which is a set of page pictures with no text in it |
| A text file (`.txt`, `.md`, `.csv`) | A spreadsheet (`.xlsx`) or a slide deck (`.pptx`) |
| A Word file (`.docx`) | A `.gif`, `.webp` or `.heic` picture |
| A PDF that has text in it (up to 10 MB, the first 40 pages) | A file protected by a password |
| A `.png` or `.jpg` picture (up to 5 MB) | |

For a file it cannot read, the answer says so in one sentence and the fields
stay to be filled by hand. Only the first 60,000 characters of a long document
are read, and the answer says when the text was cut.

**Where the document goes.** To the model in this site's own Azure
subscription (Microsoft Foundry, the Azure service that hosts the models), and
to no other provider. If Foundry is switched off or not set up, the document
is not read at all; nothing else is tried. This is true of filling a form
only: the **Write notes with AI** button on a stored file sends the file to
the Claude API first and to Foundry second (see
[Write notes about a stored file with AI](#write-notes-about-a-stored-file-with-ai)). Microsoft explains how the model
deployment is reached without a key on
[Configure key-less authentication with Microsoft Entra ID](https://learn.microsoft.com/azure/foundry/foundry-models/how-to/configure-entra-id).

**Nothing is saved by reading.** The suggestions are shown in the form. They
are kept only when you save the form, after changing or clearing whatever you
like. The model is told to use only what the document states and to leave a
field empty when the document does not state it; the server then checks every
value the same way the form's own save does, and drops a link that is not a
web address or a date that is not a real day. Check the suggestions before
you save: a model can still misread a document.

**The switch.** On [Admin → AI Engine](https://hybridcloudworks.com/admin/ai-engine),
the task is called **Document reader**. Switched off, a read is refused with a
sentence that names the switch, and every field stays to be filled by hand.

**Limits.** At most 200 documents are read in one day (the count starts again
at midnight UTC), so a page stuck in a loop cannot run up a bill. Reading
needs the publisher role, like the rest of the vault, and an agent key cannot
use it. The record of each read (in the audit log) holds which document, what
kind of file, which form and how many fields came back; never the text, the
title, a file name or a question.

### Write notes about a stored file with AI

Since 2026-12-24. A stored file (a PDF, a Word file, a picture) has a
**Notes about this file** box beside it for your own words. The **Write notes
with AI** button fills that box for you: a model reads the file and writes a
few short lines saying what the file is, who issued it, its dates, its
numbers and identifiers, and anything that expires.

1. Open [Admin → Doc Vault](https://hybridcloudworks.com/admin/doc-vault) and
   press the name of a document that is a stored file.
2. Press **Edit**. The form opens; its large box is labelled **Notes about
   this file (optional)**.
3. Press **Write notes with AI**, beside that label. The button says "Reading
   the file…" for a few seconds. You can keep using the rest of the form
   while it works.
4. Look at what came back.
   - If the box was empty, the notes are now in it.
   - If the box already held your own words, nothing in it changed. The notes
     are shown under the box as **Suggested notes**, with three buttons:
     **Replace my notes** puts them in place of what you had, **Add below**
     keeps your words and puts the notes under them, and **Dismiss** throws
     the suggestion away.
5. Read the notes and correct anything that is wrong: a model can misread a
   file. Then press **Save changes**. **Nothing is saved until you do**; the
   button itself only fills the box. Press **Cancel** to keep the document as
   it was.

Pressing the button again replaces notes it wrote earlier, as long as you
have not edited them. Once you have typed in the box, your text is never
replaced without one of the two buttons above.

The button is in the Edit form of a stored file only. A document you typed or
pasted has its text in that box, so there is nothing to write notes about.
When a document holds several files, the first one added is read.

**What it reads.** The same kinds of file as
[Reading a document to fill a form](#reading-a-document-to-fill-a-form), with
the same limits: a text file, a Word file, a PDF that has text in it, or a
`.png` or `.jpg` picture; the first 60,000 characters of a long one. The
notes are at most 1,500 characters.

**Where the file goes. This is different from reading a document to fill a
form.** Owner decision 2026-12-24: the file's text (or the picture) is sent
to the **Claude API** first, which is Anthropic's service, outside this
site's own Azure subscription. If the Claude API has no key or is switched
off, or it is asked and answers with any error (it is overloaded, it has no
credit, or it refuses this file as too large or as a picture it cannot
read), the file is sent to **Microsoft Foundry** (the model in this site's
own Azure subscription) and that answers in its place. If Foundry also fails,
the button answers with a red line and nothing changes. No other provider is
ever tried. What each of the two does with what it is sent is in
the [AI provider data-processing notes](../security/ai-data-processing-notes.md).
Do not press the button on a file you would not want to leave this site's
own subscription; type its notes by hand.

**The switch and the order.** On
[Admin → AI Engine](https://hybridcloudworks.com/admin/ai-engine), under
Tasks, the task is called **Document notes**. It shows the two providers in
order, and they are the only two it can be given. Switched off, the button
answers with a sentence that names the switch.

**Limits.** At most 200 files are read for notes in one day (the count starts
again at midnight UTC, and is separate from the form-filling count). A press
that is refused because the task is switched off, or because neither service
is set up, does not count; one whose file was sent and then failed does. It needs
the publisher role, and an agent key cannot use it. The audit log records
which document and file, what kind of file and how long the notes were;
never the notes, the text, the title or a file name.

If the button answers with a red line, nothing changed:

| The line says | It means | Do this |
|---|---|---|
| "This file could not be read…" | A scanned PDF (page pictures with no text), a spreadsheet, or another kind in the "cannot read yet" column | Type the notes by hand |
| "Document notes are switched off." | The **Document notes** task is off | Turn it on under [Admin → AI Engine](https://hybridcloudworks.com/admin/ai-engine) |
| "No AI service is set up for document notes…" | Neither the Claude API nor Microsoft Foundry is ready | Check the Anthropic and Microsoft Foundry cards on [Admin → Integrations → Services](https://hybridcloudworks.com/admin/integrations?tab=services&group=gen-ai) |
| "Today's limit for AI notes has been reached." | 200 files were read today | Try tomorrow, or type the notes |
| "Reading the file took too long." | The model did not answer in time (about 50 seconds for the whole press) | Press the button again |
| "Writing notes with AI arrives with the next server deploy." | The website is ahead of the server | Type the notes by hand until the server is deployed |

## Versions

Each document keeps its newest ten versions, the current one included. Open
**History** under the document:

- **View** shows an earlier version without changing anything, and says which
  version you are reading.
- **Restore** makes that version the newest. It does not delete anything: the
  text it replaces becomes the next entry in History. If that version was in
  a folder of yours that you have removed or renamed since, its text, title, tags and
  link are restored and the document stays in the folder it is in now; the
  message says so.

Two tabs cannot overwrite each other. If the document changed somewhere else
while you were editing, the save is refused, your text stays in the form, and
**Reload latest** brings in the other change.

## Delete

**Move to Trash** (on an open document, or the bin button at the end of its
row) takes a document off the list. It waits in **Trash** for 30
days with its history; **Put back** returns it. After 30 days it, and its
versions, are removed for good the next time the vault list is opened.
**Delete forever** (in Trash only, with a confirmation) removes it from the
vault at once and cannot be undone. One thing it cannot reach: backups. The
vault is backed up with the other authored work, by the database's own rolling
30-day point-in-time backup and, when the out-of-account export is switched on
(`cosmos_export_enabled`, see [Cosmos restore](cosmos-restore.md)), by a weekly
full copy and daily changes kept in a locked-down storage container for 35 days.
A deleted document can therefore still be in a backup for up to 35 days, and
restoring a backup brings back what was in the vault when it was taken. The
backup copies are deleted automatically when their time is up.

**Attached files go with the document.** Delete forever removes each attached
file first, then the document. Removing one file (its **Remove** button) works
the same way. The database backups above keep the record of a file (its name,
kind and size) but not the file itself. The file's bytes live in blob storage,
which keeps its own short safety net. The storage account keeps versions
(a copy of a file each time it is replaced or deleted), so Remove and
**Delete forever** leave the file's previous version behind for up to about
30 days (the `expire-noncurrent-versions` rule in
[`infra/storage.tf`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/infra/storage.tf)),
and a deleted version stays recoverable for a further 7 days (blob soft
delete). So a removed file can be recovered by someone with storage rights
for up to about 37 days, and after that it is gone for good.

This is not how interview recordings are deleted: their delete also removes
every earlier version at once (`deleteBlobWithVersions` in
`functions/src/lib/interviews/interview-assets.js`). Doing the same here would
need the site's storage permission changed to allow deleting versions, which
is the owner's decision, so nothing was changed. If you want a removed letter
gone at once rather than after about 37 days, say so and it can be added.

Why Trash and not a plain delete: the vault is the primary home of this
writing, so one wrong click on a letter should not be the end of it.

## Obsidian and the site

The site is the primary home of this writing. Obsidian stays on your computer
as a second, visual map of the same notes. A later export feature is meant to
read the vault into Obsidian, so each document is stored with what a note
needs: an id, a title, a category, tags, the created and last-changed dates and
the text (and the last ten versions for history). The list route
(`GET /api/cms/doc-vault`) returns every field of that list except the text for
each document, and `GET /api/cms/doc-vault/{id}` returns one with its text.
Nothing is exported to Obsidian yet. (The list route also accepts `?q=` and
`?tag=` search words, but words in a web address are recorded by the site's
request log, so the page filters in the browser instead and a tool that reads
the vault should do the same.)

Your vault's idea notes and drafts have their own routes, described in
[Idea notes in Obsidian](obsidian-idea-notes.md).

## How "never public" is enforced

There is one exception, described in the section above and at the end of this
one: a stored file the owner ticked **Public** on a certification. Everything
else stays private.

Not by a setting that someone could change by accident, but by four things that
each have a test (`functions/src/lib/doc-vault/no-leak.test.js`):

1. **Its own container.** No public route, the pre-render, the sitemap or the
   search index names `doc_vault`; the test reads every source file and fails
   if one does.
2. **No public fields.** A vault document has no `Live`, `contentStatus` or
   `slug`, so the public clauses refuse it in every state it can be in.
3. **Every public route, tested.** The test runs each public route against a
   store that answers every read with a vault document, and checks that no
   response carries it.
4. **The page is under `/admin`.** It is behind the sign-in, disallowed to
   crawlers, and absent from the sitemap.

Attached files live outside the `doc_vault` container, in blob
storage, so they have their own two locks: the `content` blob container they
are in is not one the public media route serves (`PUBLIC_MEDIA_CONTAINERS` in
`functions/src/lib/blob-paths.js`), and their `doc-vault/` folder is reserved
there, so no route but the vault's own can name it. Both are tested in
`functions/src/lib/doc-vault/attachments.test.js`.

One admin route outside the vault reads from it. When the Ambassador page's
evidence is answered, a row filed from another Page's record lists the vault
documents that record keeps, and the server reads the current title of each
text document so the list shows today's name
(`functions/src/lib/ambassador/record-file-names.js`). It reads titles only,
only for a signed-in person with the publisher role or above, writes nothing,
and like the vault's own list it writes no audit row, because it returns no
text. It is named in the test's allowed list with this reason.

One public route reads from it, and only what the owner ticked. `GET
public/certifications/{certId}/evidence/{documentId}/{attachmentId}`
(`functions/src/lib/certifications/public-evidence.js`) serves one stored
file to a visitor when, in the records as they are at that moment, the
certification is displayed, that exact file is on it with the **Public** tick,
its document is not in Trash and the file is a PDF, a picture or plain text.
Anything else gets the same "not found" answer, so the route does not say
what the vault holds. It reads a file and its name, never a document's text,
and it is named in the test's allowed list with
[ADR 0054](../decisions/0054-public-certification-evidence.md) as the reason.
A visitor's view writes no audit row.

What the vault never writes down: the text, the title, the tags and the link of
a document are never put in a log line, an audit row or an error message. An
audit row (kept 90 days) holds only the document's id, its version, its
category, how it arrived and its size, with your admin id and no name or email.
A row is written for every change, and also every time a document, or one of its
earlier versions, is opened (the action is `doc_vault_read`); the list does not
write one, because it returns no text. So if a publisher's sign-in were ever
misused to read the vault, the rows would show when and which document, never
what it said.

A document's id is not a plain hash of its title. It is made with a secret that
the vault creates in its own container the first time you add a document, so an
id that turns up in a row, a web address or a log cannot be checked against a
guessed title. (The secret is backed up with the documents; losing it would not
lose any text, but a title added again afterwards would then become a second
document instead of a new version.) Every answer from the vault also tells
browsers and proxies not to keep a copy.

## If something looks wrong

| You see | It means | Do this |
|---|---|---|
| "The Doc Vault has no storage yet" | The `doc_vault` container has not been created | [Set it up once](#set-it-up-once) |
| "The Doc Vault is for publishers and above" | You are signed in as a viewer or editor | Ask the owner for the publisher role |
| "being deleted for good" (409) | A Delete forever was interrupted part-way | Open Trash, open the document and choose **Delete forever** again to finish it (opening the vault list also finishes it once 30 days have passed) |
| "changed in another tab or on another device" | Someone (you, elsewhere) saved first | Copy your text, press **Reload latest** |
| A file is refused as a kind the vault does not keep | The file is not one of the kinds under [Attached files](#attached-files) | Save it as a PDF or in the newer Office format, then upload that |
| "That file is not plain UTF-8 text" | A `.csv` or text file was saved in an older way of writing letters | In Excel choose Save As, "CSV UTF-8"; in Notepad choose Save As with the encoding UTF-8 |
| "Already in the vault" | A file with exactly the same contents is stored already | Nothing: use the one that is there |
| A file line says "Not added: the file holds binary data" | The file is not text | Open it in a text editor and paste |
| The list says "Only the newest 500 documents are listed" | The vault is bigger than one list | Search by title, tag or category |
| "New folders arrive with the next server deploy", or "Writing notes with AI arrives with the next server deploy" | The website is newer than the server, which has no folder or notes routes yet | Nothing to fix on the page: both work once the server is deployed (the owner's run of the server deploy) |
| "Renaming a folder arrives with the next server deploy" | The website is newer than the server, which has folders but not yet the route that renames one | Nothing to fix on the page: add, move and remove still work, and renaming works once the server is deployed |
| "That folder still holds documents" | A folder of yours can be removed only while it is empty, and documents in Trash count | Move its documents to another folder, or delete them for good, then press the cross again |
| "Attached files are not available yet" | The website is newer than the server, which has no attached-files routes yet | Nothing to fix on the page: it works once the server is deployed (the owner's run of the server deploy) |
| "is named .pdf but is not a PDF file inside" (or another kind) | The file was renamed, or saved in another format | Open it in the program that made it and save it again |
| "A document can hold at most 10 files" | The document already holds ten | Remove one, or keep the new file with a document of its own |
| A downloaded PDF shows `?` in place of some letters | The text has characters the standard PDF fonts do not hold | Download the Word file instead, and save it as PDF from Word |
| "The file could not be made in this browser" | The download code did not load (a lost connection, or the site updated since the page was opened) | Reload the page and press the button again; Copy still works |

## Where the code is

| Part | File |
|---|---|
| Rules (fields, ids, versions) | [`functions/src/lib/doc-vault/model.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/model.js) |
| Reading an uploaded file | [`functions/src/lib/doc-vault/markdown.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/markdown.js) |
| Attached files: what is accepted, where it is kept | [`functions/src/lib/doc-vault/attachment-file.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/attachment-file.js) and the routes in [`attachments.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/attachments.js) |
| Stored files and the list other pages choose from | [`functions/src/lib/doc-vault/files.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/files.js), and the kinds in [`file-kinds.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/file-kinds.js) |
| Choosing and previewing a file on any admin page | [`frontend/src/components/admin/shared/vault-files/`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/tree/main/frontend/src/components/admin/shared/vault-files) |
| Reading a document to fill a form | [`functions/src/lib/doc-vault/scan.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/scan.js) (the route, the instructions to the model and the checks on its answer) and [`scan-text.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/scan-text.js) (getting the text out of a Word file or a PDF; a PDF is read in a separate thread, `scan-pdf-worker.js`, that is ended after 12 seconds or when it uses too much memory, so a damaged or hostile file cannot hold the server) |
| Folders of your own | [`functions/src/lib/doc-vault/folders.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/folders.js) (what a name may be), [`folder-store.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/folder-store.js) (the one record that keeps them) and [`folder-routes.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/folder-routes.js), and for renaming one [`folder-rename.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/folder-rename.js), `folder-rename-plan.js` and `folder-notes.js` beside it; on the page, [`CategoryRail.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/docVault/CategoryRail.jsx) and [`useVaultFolders.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/docVault/useVaultFolders.js), with `FolderRow.jsx` and `useFolderRename.js` for the rename box |
| Write notes with AI | [`functions/src/lib/doc-vault/notes.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/notes.js) (the route) and [`notes-prompt.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/notes-prompt.js) (the instructions to the model and the trimming of its answer); the order of the two providers is the `documentNotes` task in [`functions/src/lib/ai/tasks.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/ai/tasks.js); on the page, [`fileNotesModel.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/docVault/fileNotesModel.js) and [`useFileNotes.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/docVault/useFileNotes.js) |
| The routes | [`functions/src/lib/doc-vault/handlers.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/handlers.js) and [`functions/src/functions/doc-vault-http.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/functions/doc-vault-http.js) |
| The page | [`frontend/src/pages/admin/DocVaultPage.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/DocVaultPage.jsx) and the `docVault/` folder beside it |
| Download .docx and .pdf | [`frontend/src/pages/admin/docVault/docBlocks.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/docVault/docBlocks.js) (reading the text, with `docInline.js` and `docInlineScan.js` for a line's own text) and [`docExport.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/docVault/docExport.js) (making the files: `docxExport.js` with the [docx](https://docx.js.org/) library, `pdfExport.js`, `pdfWriter.js` and `pdfText.js` with [jsPDF](https://github.com/parallax/jsPDF)) |
| The Attached files box | [`frontend/src/pages/admin/docVault/AttachmentsPanel.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/docVault/AttachmentsPanel.jsx) and [`useDocAttachments.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/pages/admin/docVault/useDocAttachments.js) |
| The container | `doc_vault` in [`infra/cosmos-containers.json`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/infra/cosmos-containers.json), made from [`scripts/lib/migration-manifest.mjs`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/scripts/lib/migration-manifest.mjs) |
| The "never public" test | [`functions/src/lib/doc-vault/no-leak.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/doc-vault/no-leak.test.js) |

The container is classed with the other authored work for the out-of-account
export (a weekly full copy and daily changes once it is switched on,
[ADR 0028](../decisions/0028-cosmos-out-of-account-export.md)).
