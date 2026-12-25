# ADR 0053: The draft writer, the owner's voice and chosen references

**Status:** Accepted (the owner approved the plan on 2026-12-25)
**Decision date:** 2026-12-25
**Owners:** Workload owner and architecture owner

## Context

The owner could start an article from a web link only on New Content, and what came back read like a product sheet. The writing guide (first person, teaching, honest) was given to agents and to the Deep review, but the AI writers never saw it. Sources could not be shown at all.

Telling a model to write in first person has a known cost: it makes up a lab, a class or a student to be personal about.

## Purpose and decision drivers

- An article sounds like the owner, and every personal detail in it is true.
- The owner's private words go to one provider and appear in no log, job record, public answer or agent key's answer.
- No draft is changed without the owner saying so.

## Decision

1. **One writer, three jobs.** The Drafts page stores a request on the draft (`POST cms/drafts/{id}/writer`) and queues `write-draft` with the draft's id. `write` makes an article from a web page, `improve` suggests a better version of a draft, `references` lists pages it could name.
2. **Personal details have one source.** The owner's four answers and the Second Brain notes they ticked. With none, the writer is told to write no story and its answer is checked for one. When it improves a draft, it may not tell more stories than the draft already did. A story still there after a second try is reported to the owner.
3. **Microsoft Foundry only.** The `draftWriter` task is locked to it in code. If Foundry cannot serve, the writer fails; nothing else is tried. The reference search uses Google and is sent the title and tags only.
4. **Nothing is replaced until accepted.** Only an empty draft is filled directly, and only while it is still the version the job read. A title is replaced only if it is still the one the page made up. Otherwise the result is a suggestion beside the draft, and the text it replaces is kept so the owner can go back. One earlier version is kept, not a history.
5. **One voice.** `functions/src/lib/content/owner-voice.js` holds the voice rules. The writing guide, New Content, Forge Studio and the draft writer all take them from there.
6. **References are ticked by the owner.** The writer adds no links, and every address the draft did not already hold is taken out of its answer, because a web page it reads could ask for one. The answer is read with the same Markdown reader the site uses, so the two agree on what is a link. Code samples keep their addresses, because the site shows them as plain text. Candidates are the source page, official pages it links to, pages the Deep review read, official pages from a search, and links the owner pastes. Each is opened once first. This replaces the rule that a source is never shown.

The private record is one field on the draft, `draftWriter`. Saves and creates refuse it, and public answers and agent keys never carry it. The answers, notes and suggestion are shown only to the person who asked for them, not to other editors, who also cannot discard a waiting suggestion. If another editor asks the writer for something of their own, the earlier person's answers are cleared. A request is used once, so nobody can run it again with the notes it named. The record is removed when the draft goes to review, and a job that finishes after that writes nothing.

## Consequences and accepted risks

- Most articles cost a few cents or less, by estimate from the price table; an article that needs a second try costs about twice that.
- The story check looks for common phrases. It will miss some and can flag a harmless one, so the owner still reads the article.
- A finished article that is later put through a Deep review goes to Google, as every reviewed draft does.
- The source page is read by the site's existing page reader, which can use an outside reading service when that is switched on. That service sees the address and nothing private.
- The source address is kept in the private record and not in `sourceUrl`, which a public answer can carry. It goes when the draft goes to review.
- The answers are lost when a draft goes to review. That is on purpose.

## Alternatives considered

- **Extend New Content.** Its result goes to the Review Queue and its request must finish in 75 seconds; a whole article with a second try does not fit.
- **Keep the answers in the job record.** Job records are kept and listed, so private words would outlive the draft.
- **Let the writer add its own links.** A model can name a page it never opened.

## Validation and revisit triggers

Tests hold the Foundry lock, the refusal of note use by anyone but the owner, that another editor cannot see or reuse the owner's words, the absence of private words in logs and results, and that text typed during a run survives. Revisit if the owner finds invented details in an article, or wants another provider to write.

## Related decisions and references

- [ADR 0051](0051-deep-review.md), the Deep review whose job shape and source helpers this reuses
- [ADR 0034](0034-ai-model-selection.md), how a task is locked to a provider
- [How external AI services process content](../security/ai-data-processing-notes.md)
