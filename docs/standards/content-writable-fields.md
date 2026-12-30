# Content fields a request may write

This page is about the two oldest ways to write a content record (a blog
post, a framework, a blueprint, an interview): **create**
(`POST /api/createContentItem`) and **save**
(`POST` or `PATCH /api/updateContentItem`). It says which fields those two
routes may write, what happens today when a request names another field, where
to read what was recorded, and how the list is switched on for real later.

## Why there is a list

Until now the two routes worked from a list of **protected** names: a request
naming one of them is refused, and every other field is stored after a size
check. That kind of list fails open. A new sensitive field can be written by
anyone who can reach the route until someone remembers to add its name.

A list of **allowed** names works the other way round: a new field cannot be
written until someone adds it. The list is one file,
[`functions/src/lib/cms/content-writable-fields.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/cms/content-writable-fields.js).
Each group in it says which route may write it and where the evidence is: the
screen that sends the field, the server code that reads it, or the schema that
defines it.

The protected names have not gone away. A save still refuses them first, with
the same sentences as before
([`content-update-validation.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/cms/content-update-validation.js)).
A create leaves the same names alone: it stores the new record without them and
its answer lists the ones it left out (`ignoredFields`). That list is worked out
from the save's list in
[`content-create-fields.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/cms/content-create-fields.js),
and this page's list reads it from there, so a name a create leaves out is
never also counted as outside the list.

The other routes that write a content record already take named fields only,
so they are not part of this: the Drafts routes, the route that creates an
interview, and the draft written from a recording.

## What happens today: report only

The list **refuses nothing today**. This is called report-only mode: the check
runs, and when a request names a field that is not on the list, the write goes
ahead exactly as it did before and the fact is written down. A person and an
agent key (the key an automated agent signs in with) are treated the same.

The reason is caution. The list was built from what the screens and the code
show, and something may still send a field nobody found. Running in
report-only mode shows that before any request is refused.

## What is recorded

Two things, each time a create or a save that names a field outside the list
**has succeeded**. A request the route refuses for any other reason (the record
is not there, a value is not valid, the piece is a duplicate, the quality check
failed) records nothing, so the report counts real writes only.

1. **One log line.** It starts with `[content-fields]` and says the mode, the
   route (`create` or `update`), whether a person or an agent key sent it, and
   how many fields were outside the list. It never says which person or which
   key. It names a field only when the name
   is one written in the code, for example a field that is allowed on a create
   and was sent on a save. A name the caller made up is text the caller wrote,
   so the line gives a count of those and a short fingerprint of each (the
   first eight characters of its SHA-256 hash), never the name.
2. **One audit row.** It is written to the private audit container the save
   already writes to (`admin_audit_logs`, kept 90 days), with the action
   `content_fields_outside_list`. It holds the route, the mode, person or
   agent key, the count and the field names. Like every row in that container
   it also holds who made the request (the signed-in person's id, name and
   email, or the agent key's own identity). The field names are there because
   that container already lists the field names of every save. A name that is
   not a plain word of 60 characters or fewer is kept as its fingerprint there
   too.

Neither holds a record's id, a field's value or the request itself.

Recording can never fail a create or a save. If the log or the audit container
does not work, the write has already happened and its answer is the same. The
audit row is waited for at most two seconds; after that the route answers and
one more log line says the row was not confirmed.

## How to read it

The line below is PowerShell. It needs the Azure CLI signed in (`az login`)
and reads the last seven days:

```powershell
az monitor app-insights query --app appi-site-prod-cus-01 -g rg-web-site-prod-cus --offset 7d --analytics-query "traces | where message startswith '[content-fields]' | summarize times = count() by message | order by times desc" -o table
```

- **An empty table** means no create or save named a field outside the list in
  that week.
- **Rows** show each distinct line and how many times it happened. A line names
  the route, person or agent key, and the fields.
- **An error about the `application-insights` extension** means the Azure CLI
  wants to add it; answer `y` and run the line again.

A fingerprint in a line can be matched to a name: the audit row written at the
same moment carries the name. There is no admin screen for the audit rows yet,
so a session reads them for you on request.

## How it is switched to enforce

Enforcing means a create or a save that names a field outside the list is
answered `400` with the code `FIELD_NOT_WRITABLE` and the names of the fields,
before anything is read or written. A refused request writes one log line and
no audit row.

It is one app setting on the Function App: `CONTENT_FIELD_LIST_MODE`.

| Value | What the routes do |
| --- | --- |
| not set, empty, or anything else | report only (today) |
| `enforce` | refuse the write |

Only the word `enforce` enforces, in any capitals, with spaces around it
ignored. Any other value, a misspelling included, leaves the routes in
report-only mode. Nothing sets the setting today: it is not in `infra/`.

The steps, when the time comes:

1. Read a full week of the report with the line above. The week must show no
   field that a screen or an agent still needs.
2. For each field the report shows, decide: add it to the list (with its
   evidence), or leave it out because it should not be written.
3. Add `CONTENT_FIELD_LIST_MODE = "enforce"` to the app settings in
   `infra/functionapp.tf`, in a pull request of its own.
4. To go back, remove the setting. The routes return to report-only on the
   next deploy of the setting; no code change is needed.

## Adding a field

A screen or an agent that needs to write a new field adds its name to a group
in `content-writable-fields.js`, with the route and the reason. Tests beside
the file fail when:

- a name is added to the protected list (a create leaves it alone by default,
  and the written-out copies of the lists fail until someone has looked),
- the interview fields or the Drafts fields gain a name that has no decision
  here,
- a rule the agent key's policy applies to a field names a field that is not
  on the list.

## What this does not do yet

- **No check that the record has not changed since it was read.** A save does
  not carry the version it read, so two saves of the same record can overwrite
  each other. The Drafts routes do carry it. Adding it here needs the screens
  to send the version first, so it is a separate change.
- **One list per route, not per type.** A blog post and a framework share the
  list. Narrowing it by type is a later step.
