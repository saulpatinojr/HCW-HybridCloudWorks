# ADR 0062: AI presets, task groups and undo

**Status:** Proposed (built on a branch; the owner has not reviewed the preset names or the built-in set)
**Decision date:** 2026-12-30
**Owners:** Workload owner and architecture owner

## Context

The site sends each piece of AI work (a "task") to a provider in an order the owner chooses on the
[AI Engine page](https://hybridcloudworks.com/admin/ai-engine?tab=routing). Those choices are one stored
document, the selection document ([ADR 0034](0034-ai-model-selection.md)).

Three things made the choices hard to change:

- The Tasks tab listed about thirty tasks one by one. Changing the order for one kind of work meant
  editing and saving each task.
- A change of strategy, such as "ask the backup first today", had no single action. The change to Claude
  on 2026-12-26 needed code that rewrote the saved document once ([ADR 0055](0055-claude-first-and-ai-costs.md)).
- A save replaced the document. Nothing kept the earlier one, so a wrong save could not be taken back.

The multi-provider design is a strength the owner wants kept whole. So the rule for this decision was:
nothing may remove, hide or override a choice the owner can make today.

## Purpose and decision drivers

- A strategy switch is one action with a preview and an undo, and needs no deploy.
- Every provider, task, backup step, lock and setting stays. A preset is a faster way to make the same
  choices, never a narrower set of them.
- The locks stay in one place. The resolver (the code that picks the provider for a call,
  `functions/src/lib/ai/select.js`) and the task table (`functions/src/lib/ai/tasks.js`) decide what a task
  may use. Nothing new decides it.

## Decision

1. **Tasks are grouped by what they are for.** One table (`functions/src/lib/ai/task-groups.js`) lists eight
   groups, and every task is in exactly one. A group is only a heading: no rule reads it. The website keeps a
   copy, because it deploys before the server, and a test fails when the two differ.
2. **A group can be given one order in one save.** The Tasks tab writes, for each task of the group, the same
   entry the task's own editor writes, and saves the document once through the existing route. A provider that
   cannot serve a task is left out for that task. Each task keeps the model it already uses for a provider.
   Every task can still be set by itself.
3. **A preset is a named set of orders.** It holds an order for some or all tasks and, for a saved preset, the
   Priority list. Three are built in, worked out from the task table and not typed as lists of models:
   - **Site defaults:** every task returns to the order the site ships with.
   - **Backup first:** every task that has a backup asks the backup first and Claude second.
   - **Follow the Priority list:** every writing and checking task that is not locked follows the Priority list.

   The owner can save the choices in force as a preset of their own (at most 20) and delete it.
4. **A preset never changes a task's "Never use" ticks.** They are the owner's off switch for one task.
5. **Applying a preset is a save of the selection document, and nothing else.** It goes through the same check
   as the Tasks tab's save (including "this task would have no model") and the same writer. A preset that
   names a provider a lock refuses is not rewritten or special-cased: the resolver turns that step away, as it
   would for a hand edit, and the preview shows it.
6. **A preview comes first and writes nothing.** For each task it shows the order today and the order after,
   both as the resolver answers them, with the reason when a task stays the same. The apply must carry the date
   the preview was made against, so what is stored is what was previewed.
7. **Every save keeps the document it replaced.** That includes saves from the Tasks tab and the Priority
   list. The last 20 are kept, newest first, with when, who and what replaced them. Putting one back is the
   same kind of save, so it can itself be undone. It restores the earlier choices exactly, ticks included.
8. **Presets and history are one document** in the existing `admin_settings` container
   (`ai-routing-presets`), beside the selection document. No new container. It holds choices and names only:
   no key, no prompt and no answer.
9. **Every save is guarded twice against a change made elsewhere:** by the date the page read, and by the
   record's ETag (the version stamp the database puts on a record). Until this change the route was not handed
   the guarded write, so only the date was compared.
10. **The role is `editor`, the role the Tasks tab's save asks for.** No agent key reaches these routes, the
    same as the selection document today.
11. **Each feature shows which provider and model would answer now.** A small line beside an AI button reads
    the resolver's answer from the route the Tasks tab already uses, once a minute for the whole page. It says
    whether that is the first choice, a backup, or the only provider by a lock. It shows nothing when there is
    no answer, and never appears on a public page.
12. **A long-writing task's backup gets two minutes an attempt, not one,** for Forge drafting, Listen & Learn
    scripts and podcast transcripts when they run in the background. No limit was lowered and the task's whole
    time limit is unchanged.

## Consequences and accepted risks

- The built-in presets follow the task table. When a recommended model changes in the code, applying
  **Site defaults** brings the saved choices up to date in one press. A saved preset holds the model names it
  was saved with and does not follow.
- **Site defaults** clears the Priority list as a third step where the saved document had it. The change to
  Claude left that third step on 14 tasks; the shipped order has none. The preview shows this for each task.
- An undo can be refused: if a provider the earlier version relied on has since lost its key or been switched
  off, the save's own check ("this task would have no model") refuses it, with that sentence.
- If the history cannot be written, the save still stands and the answer says the earlier version was not
  kept. A save is never lost to keep a history row.
- The history holds who made each change, as the selection document already does. It is left out of the
  content archive ([ADR 0046](0046-content-archive.md)); the choices in force are still archived.
- With a two-minute backup attempt, a backup that never answers gets two attempts where it had three. An
  answer that takes between one and two minutes now arrives where it was cut off before.
- **Not measured:** no live timing of a backup writing a long text was available. The usage rows now record
  how long each attempt took; the two-minute figure should be corrected from them.
- The model line beside a feature is the resolver's answer. It does not know about the environment setting
  that pins one provider, or about a task whose engine is set to the owner's own computer
  ([ADR 0052](0052-agentic-ai-local-worker.md)); for that reason it is not shown on Social captions.
- No request was sent to a real AI provider while this was built.

## Alternatives considered

- **A chain step that means "the recommended model for this provider".** Rejected for now: it changes the
  shape of the selection document, which the live website and the older server both read. The built-in presets
  give the same result (one press after a model change) with the document unchanged.
- **Presets that also set the "Never use" ticks.** Rejected: a preset would then switch a provider back on for
  a task the owner had switched it off for.
- **Filtering a preset by the locks before it is applied.** Rejected: that would be a second place that knows
  the locks. The resolver is the one place, and the preview shows its answer.
- **History inside the selection document.** Rejected: every AI call reads that document, and it would grow
  by twenty copies of itself.
- **A new database container.** Not needed.
- **Raising the backup's time to the full three minutes.** Rejected: it would leave no second attempt inside
  the task's limit.

## How the website uses this

The website deploys on merge and the server later. Against a server that does not have the new routes:

- The Tasks tab, with its groups and "Set one order", works in full. It uses the routes that exist today, and
  the older server ignores the note the page sends about what the save was.
- The Presets tab says in one line that presets and undo arrive with the next server update, and offers
  nothing to press.
- The model line beside each feature works in full: it reads a route the server already has.
- No history is kept for a save until the server is deployed.

## Validation and revisit triggers

- Tests hold every built-in preset, and a saved preset that names every provider for every task, to each
  task's own rules as the resolver answers them (`functions/src/lib/ai/presets.test.js`).
- A test applies a preset, reads the history, undoes it and compares the stored choices byte for byte
  (`functions/src/lib/admin-integrations/ai-presets.test.js`).
- Look again when the owner has used presets for a month: whether the three built-in ones are the right
  three, and whether the two-minute backup attempt matches the times on the usage rows.

## Related decisions and references

- [ADR 0034](0034-ai-model-selection.md) (how a model is chosen, and the selection document)
- [ADR 0055](0055-claude-first-and-ai-costs.md) (Claude leads; the one-time change of the saved choices)
- [ADR 0053](0053-draft-writer.md) (the Draft writer's lock)
- [ADR 0038](0038-koda-admin-access.md) (which routes an agent key may call)
- [AI Engine models and costs runbook](../runbooks/ai-engine-model-review.md)
