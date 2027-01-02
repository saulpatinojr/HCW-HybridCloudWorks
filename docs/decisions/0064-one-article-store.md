# ADR 0064: Articles live in one store, `content`

**Status:** Accepted (the owner approved option B on 2026-12-31; step 1 is done, steps 2 and 3 are not)
**Decision date:** 2026-12-31
**Owners:** Workload owner and architecture owner

## Context

The database has two places (Cosmos DB containers) that hold articles: `content` and the older `blogs`. An audit
found the public list answering no articles from `content` and all of them from `blogs`, and asked which of the
two is really the site's store.

What was checked on 2026-12-30, in the code and with read-only requests to the public API:

| Question | Answer |
|---|---|
| What does the public list answer? | `GET public/content`: 0. `GET public/content?source=blogs`: 5, one AWS and four Azure |
| Why 0? | The owner took every article down that day ([#2535](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/2535)). The day before, the site was built with 23 articles, all from `content` |
| What are the 5? | Older copies of five of those 23. Taking the article down did not hide its copy; why is not established, because the stored links between the two were not read |
| Which one do the article pages come from? | `content` only. The nightly content job never reads `blogs` for a page, and since #2535 the article lists and pages ignore an answer from `blogs` |
| Does anything still add to `blogs`? | No code creates a document there. Older jobs still update one (its cover, or hiding it with its page) |
| Who still reads it? | The public list and the single-article route as a fallback, the section counts, the framework, design and code lists when `content` has none, Live Pages behind a checkbox, the social composer, the image gallery's "is this picture used?" check, the clean-up timers and the backups |

So `content` is the site's store and `blogs` is a leftover. The audit's reading that visitors are served from
`blogs` came from the day `content` was emptied.

**What was open on 2026-12-30, and step 1 closes.** The five copies were still answered in full by the public API to anyone who asks for
them by name or lists `source=blogs`, although the owner took the articles down. No page of the site showed them.

## Purpose and decision drivers

- Taking an article down takes it down everywhere.
- A fix to how articles are read is made once.
- Nothing is lost before the owner has seen it.

## Options

| Option | Cost | For | Against |
|---|---|---|---|
| A. Leave both | None now | No work | The five stay readable, and every reader keeps two paths |
| B. `content` only: stop the public reads of `blogs`, keep the container unread, delete it later | Small: one server and one website pull request. No data moves | Closes the gap at the next server deploy; can be undone by reverting | The container stays in the backups until it is deleted |
| C. Move the five into `content`, then B | Medium: a one-time script, a check of each record and of its pictures | Keeps them as editable pieces | The owner has just taken these articles down, and `content` already holds the records they were copied from |
| D. Make `blogs` the store | Large | None found | The whole Pipeline writes `content` |

## Decision

**Option B,** in three steps, each its own change:

1. **Done, 2026-12-31.** Server: the single-article route and the section counts read `content` only, and the public
   list answers `source=blogs` with an ordinary empty list, without reading anything. It is empty and not an error
   because the website and the server are deployed at different times, and an older website still asks. Website: the
   code lists, the framework lists and the design pages drop their fallback, and a single piece answered from `blogs`
   by a server not yet deployed counts as not found. It takes effect in the API with the server deploy that carries it.
2. Leave the container as it is, unread, for one yearly archive ([ADR 0046](0046-content-archive.md)).
3. **Changed on 2027-01-01, see below.** Then the owner decides on deleting it. That needs its own approval, because it cannot be undone. Nobody has read
   its 242 records, so a check was built on 2026-12-31 to answer first whether anything in them is worth keeping. The
   owner runs it on [Health, Overview](https://hybridcloudworks.com/admin/health?tab=overview), card **Old article
   store**. It sorts each record into one group: a copy, a note, text that is only there, or empty. It only reads, and
   it deletes nothing by itself ([how to run and read it](../runbooks/content-archive.md#check-the-older-article-store)).

**Change to step 3, 2027-01-01.** The owner ran the check (242 records: 3 copies, 92 empty or nearly empty, 147 to look
at) and asked to delete old records by selecting them, without waiting for a yearly archive. The card now offers that
after a complete check: one record at a time or a group at once, after a question, and only for a super admin. A record
is deleted only while it is still the version the check read, and each delete first writes a row in the audit log. It is permanent, and
the database's 30 days of continuous backup are the way back. Deleting the empty container itself stays a separate
decision ([how to delete records](../runbooks/content-archive.md#delete-old-records)).

If the five should stop being readable before that, a publisher can delete each through the existing route
`DELETE /api/cms/blogs/{id}`. That is permanent, so it is the owner's choice.

This record and step 1 move, change and delete no stored content.

## Consequences and accepted risks

- A framework, design or code piece that exists only in `blogs` leaves its list. The public API answered none
  on 2026-12-30: all five are articles.
- An old link by the copy's own name stops answering in the API. The pages for those names are already 404.
- Two admin screens read the older store through the same public list, so step 1 gave them the empty list too. What
  asked for it was removed on 2026-12-31, because it could no longer do anything: the "Include pages from the old blog"
  box on [Live pages](https://hybridcloudworks.com/admin/live-pages), and the second read the
  [Social hub](https://hybridcloudworks.com/admin/social-hub) made when `content` had no article. The counter that
  recorded that second read (`POST cms/telemetry/legacy-blogs-read`) went with it. What it had already counted stays
  in the database.
- What still works with the older store stays: archiving or deleting a page carries its linked older copy, the image
  gallery checks whether an older record uses a picture, and the clean-up timers and the backups read it as before.

## Alternatives considered

Options A, C and D above.

## Validation and revisit triggers

- After the server deploy, `GET public/content?source=blogs` and a read of any of the five answer no article.
- `functions/src/lib/public-one-article-store.test.js` runs every public GET route against a store where `blogs`
  holds a public piece, and fails when a file those routes load names `blogs` without being on its list of reasons.
- The check of step 3 counts a record as a copy only when all of its sentences, in every field, were found in one kept
  article or version. A shared title or a stored link is not enough, unless the record itself is nearly empty. A few
  short values or links that were not found are named. An article in the trash or rejected does not count as kept. The
  check does not look inside the yearly archive files or the nightly backups.
- Revisit if a record that exists only in `blogs` turns out to be wanted.

## Related decisions and references

- [ADR 0063](0063-former-addresses.md), former addresses
- [ADR 0046](0046-content-archive.md), the yearly archive
- `functions/src/lib/cms/linked-blogs.js`, how a page carries its older copy when it is archived
