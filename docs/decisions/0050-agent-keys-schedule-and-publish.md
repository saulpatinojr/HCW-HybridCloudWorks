# ADR 0050: An agent key may schedule and publish blog posts, behind two switches that start off, through the site's own pipeline

**Status:** Accepted
**Decision date:** 2026-12-13
**Owners:** Site owner (workload and architecture)

## Context

[ADR 0037](0037-agent-content-api.md) made publishing a human act: the Agent
Content API had no publish, schedule or slug route, and
[ADR 0038](0038-koda-admin-access.md) kept `publishContent`,
`saveContentSchedule` and `unscheduleContent` off the admin allow-list.
[ADR 0049](0049-agent-content-mcp-route.md) carried the same line into the MCP
route. The reason was the agent, not the pipeline: Koda drafts well but does
not judge a finished post well enough to send it live.

On 2026-12-13 the owner asked for Claude, through the Claude Publisher key, to
publish and to manage the content calendar, because it can follow the site's
format and the owner's voice. The owner also asked that each post use its own
creative layout (pictures, code, "Did you know?" boxes, facts) and read as an
architect who teaches, not as generated text.

The site already has everything a publish needs: the schedule routes a person
calls from the Calendar (`content-workflow/schedule.js`), the fifteen-minute
timer that publishes a scheduled post (`scheduled-publish.js`), and
`processPublishContent` (`lib/cms/publish.js`), the pipeline the publish route,
the timer and the Telegram worker share, with its status, consent, quality,
image, slug and metadata gates.

## Purpose and decision drivers

- Claude can put a finished post on the calendar or publish it when the owner
  asks, without the owner opening the site.
- Every gate a person's publish meets still runs. Nothing is reimplemented and
  no bypass flag is reachable.
- Koda, Hermes and Claude Network Guy can do nothing new unless the owner turns
  a switch on for them.
- The rules for how a post should read live in the code, next to the gates
  that enforce part of them, so they cannot drift.

## Decision

1. **Two new capability switches** in `lib/agent-content/keys.js`:
   `calendar.schedule` ("Put posts on the content calendar") and
   `posts.publish` ("Publish posts"). No row in `agent-keys.js` lists them in
   `switchesOnWhenMade`, so they start off for every key, existing records
   included (a switch a record never stored reads as its row's default). The
   owner turns them on per key on that key's tab, which draws the switches from
   the server's list, so no screen changes.
2. **Six routes** under `/api/agent-content/v1/`, each mirrored as an MCP tool:
   - `GET writing-guide` (any valid key, `get_writing_guide`): the writing
     guide as Markdown (`lib/agent-content/writing-guide.js`). It names the
     owner's voice, eight layouts to rotate through, the content modules with
     their exact syntax, and the gate numbers and banned phrases, read from
     `publish-contracts.js` and `content-modules.js`.
   - `GET content/{id}/readiness` (`drafts.read`, `check_readiness`): the
     quality and image reports the pipeline would build, for a blog post an
     agent may act on (a draft, or In Review, Approved or Forge ready; never
     public, deleted or an interview), without the image URL and prompt
     names (`hasHeroImage` and `hasPromptName` say whether they are set).
     Writes nothing.
   - `GET calendar` (`calendar.schedule`, `list_calendar`): scheduled and
     recently live posts (`collectContentSchedules`) and the posts waiting for
     a date that `schedule_post` would accept (the same refusals), in UTC.
     A post restored from the bin keeps its soft-delete fields as null, so the
     query treats a null field as not deleted, the way the repository's other
     queries do.
   - `POST content/{id}/schedule` and `POST content/{id}/unschedule`
     (`calendar.schedule`, `schedule_post`, `unschedule_post`):
     `saveContentSchedule` and `unscheduleContent`, called as a publisher
     would call them, with the agent as `updatedBy`.
   - `POST content/{id}/publish` (`posts.publish`, `publish_post`): approve,
     then `processPublishContent(id, { user, markLive, createSlugPageTrigger,
     addToCurated })`, exactly as the timer calls it.
3. **Narrower than a person, never wider** (`lib/agent-content/publishing.js`):
   only a blog post (an interview has consent rules a key must not reach, and
   a post whose type or target is an interview counts as one, the pipeline's
   own test); only
   from In Review, Approved or Forge ready, so a draft still goes through
   review; never a page the site treats as public (`isPublicDocument`: `Live`,
   the older `Status: 'Live'`, or a published status), so nothing here unpublishes or changes what is
   live; the quality and image reports are read before anything is written,
   so a post that would fail is refused with the reports and its status stays
   as it was; and the approve-and-date write carries the `_etag` of the
   document those checks read, so a post someone changed in between (sent
   back to Drafts, for instance) is refused with a 409 and never approved.
   Unscheduling is pinned the same way, so it never erases a date someone
   set after the agent's read. The pipeline's own read of the post is checked
   too: a post that became public, was deleted or stopped being a blog post
   between the approval and the publish is refused with a 409, and the
   pipeline's write is already pinned to the document it read. No answer here
   carries the image URL or prompt names, a refused publish included, and
   every answer is marked `Cache-Control: private, no-store`, and so is every
   answer from the MCP route, since its tool results carry the same drafts,
   readiness and calendar.
4. **No delete, unpublish or slug route** for any key, as before. The admin
   allow-list of ADR 0038 is unchanged: publishing reaches a key only through
   these routes.
5. **The MCP instructions** tell the agent to read the writing guide before
   drafting and to schedule or publish only when the owner asks in the
   conversation, after the readiness check, stating the title, date and time
   zone first.

## Consequences and accepted risks

- A post Claude publishes is public at once. The owner's word in the
  conversation is the control, with the switch as the hard stop; the owner can
  turn `posts.publish` off and keep `calendar.schedule`, so every post waits
  on the calendar where it can be moved or taken off.
- The image gate needs a cover image and its prompt lineage, which the draft
  fields an agent can write do not carry. Until a follow-up gives the key image
  tools, the owner sets the cover in the Editor, and `check_readiness` says so.
- A refusal from the pipeline after the approve step (a gate that read
  differently at publish time) leaves the post Approved with the pipeline's
  report, as a person's failed publish does. Its date is now, so the
  15-minute publish timer tries it again by itself; the agent's answer reports
  the refusal but not that retry, so the owner sees the outcome on the
  calendar, not in the conversation.
- The publish is pinned to the version the approval wrote: if anyone edits
  the post between the approval and the pipeline's read, the publish is
  refused and the post stays approved, so only the version the agent checked
  can go live.
- A key with the publish switch but not reading drafts is told only which
  gate refused a post, not the report (critique, issues, phrase hits), which
  stays behind the read switch as `check_readiness` does.
- `list_calendar` shows every scheduled item, interviews included, with any
  stored publish error, although an agent can act only on blog posts. This is
  accepted: the titles are already readable through the drafts switch, and the
  calendar is the owner's single view of what is due. Narrowing it to blog
  posts is the change to make if that view should differ for agents.

## Alternatives considered

- **List `publishContent` on the admin allow-list (ADR 0038).** Rejected: that
  route takes bypass flags and works on every content type; the new route
  takes no flags and only blog posts.
- **A separate publishing service for agents.** Rejected: a second pipeline
  would drift from the gates people rely on.
- **Schedule only, never publish.** Kept available: it is the owner's choice
  per key, by leaving `posts.publish` off.

## Validation and revisit triggers

- `functions/src/lib/agent-content/publishing.test.js` holds the refusals, the
  gate preflight that writes nothing, the schedule and publish calls without a
  bypass, and the calendar window; `writing-guide.test.js` holds the guide to
  the gate numbers and banned phrases; `keys.test.js` holds both switches off
  for every key.
- After the server deploy, with the switches on for Claude Publisher,
  `tools/list` shows `list_calendar`, `schedule_post`, `unschedule_post` and
  `publish_post`, and a schedule shows on the Calendar with `claude (agent)`
  as the last editor.
- Revisit if a published post needs pulling back, if a second person gains a
  key, or when the key gets image tools.

## Related decisions and references

- [ADR 0037](0037-agent-content-api.md): the Agent Content API and its keys.
- [ADR 0038](0038-koda-admin-access.md): the admin allow-list, unchanged here.
- [ADR 0049](0049-agent-content-mcp-route.md): the MCP route these tools join.
- [Agent Content API runbook](../runbooks/agent-content-api.md), part 8
  ("Let Claude schedule and publish").
