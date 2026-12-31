# ADR 0064: Articles live in one store, `content`

**Status:** Proposed (nothing is changed by this record; the owner decides)
**Decision date:** 2026-12-30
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

**One thing is open now.** The five copies are still answered in full by the public API to anyone who asks for
them by name or lists `source=blogs`, although the owner took the articles down. No page of the site shows them.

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

**Recommended: option B,** in three steps, each its own change:

1. Server: the public list refuses `source=blogs`, and the single-article route and the section counts stop
   reading it. Website: the last readers drop their fallback. The website goes first or at the same time, because a list that
   asks for `source=blogs` would otherwise get an error.
2. Leave the container as it is, unread, for one yearly archive ([ADR 0046](0046-content-archive.md)).
3. Then the owner decides on deleting it. That needs its own approval, because it cannot be undone.

If the five should stop being readable before that, a publisher can delete each through the existing route
`DELETE /api/cms/blogs/{id}`. That is permanent, so it is the owner's choice.

This record moves, changes and deletes no stored content.

## Consequences and accepted risks

- A framework, design or code piece that exists only in `blogs` would leave its list. The public API answered none
  on 2026-12-30: all five are articles.
- An old link by the copy's own name stops answering in the API. The pages for those names are already 404.

## Alternatives considered

Options A, C and D above.

## Validation and revisit triggers

- After step 1, `GET public/content?source=blogs` and a read of any of the five answer no article.
- Revisit if a record that exists only in `blogs` turns out to be wanted.

## Related decisions and references

- [ADR 0063](0063-former-addresses.md), former addresses
- [ADR 0046](0046-content-archive.md), the yearly archive
- `functions/src/lib/cms/linked-blogs.js`, how a page carries its older copy when it is archived
