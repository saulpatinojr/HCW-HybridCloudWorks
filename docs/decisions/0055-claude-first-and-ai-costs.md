# ADR 0055: Claude leads the text work, and the Cost page shows every AI service

**Status:** Accepted (the owner approved the plan on 2026-12-26)
**Decision date:** 2026-12-26
**Owners:** Workload owner and architecture owner

## Context

Two providers did most of the text work: Google Gemini searched the web and checked sources, and Microsoft Foundry (the Azure service that hosts AI models) wrote. The owner asked to move the site from Gemini to Claude, to stop using Google for AI altogether, and to see what every AI tool costs.

Two facts shaped how. The AI choices saved on the AI Engine page win over the defaults in the code, so new defaults alone would have changed nothing. And Anthropic, the company behind Claude, offers no way for a site to read how much prepaid credit is left.

## Purpose and decision drivers

- One provider the owner chose leads, with a backup, so an outage does not stop work.
- Private tools stay private: nothing in this change sends them anywhere new.
- What the owner switched off or excluded stays that way.
- Money figures are honest: an estimate is called an estimate, and an unknown price is shown as unknown.

## Decision

1. **Claude leads all text work.** Claude Sonnet 5.6 reads or writes whole pieces; Claude Haiku 5.5 writes short answers. Microsoft Foundry's GPT-5 mini is the backup.
2. **Three private tools stay on Microsoft Foundry only:** the Second Brain assistant, the Draft writer and the Document reader. The code holds this, whatever is saved on the AI Engine page.
3. **The two public "Explain" tasks** use Claude Haiku 5.5 with OpenAI as the backup, because the owner keeps Foundry off public pages and NVIDIA's trial tier may not serve visitors. The visitor limits and caching are unchanged.
4. **Web research has no backup.** Claude searches and opens pages itself. Another provider would answer from memory, which would look like a check that never happened. A page counts as read only when the API returns its content.
5. **An answer that was refused, cut off, empty or in the wrong shape is never used.** The backup is asked instead, and what the failed attempt cost is still recorded.
6. **Saved AI choices change once.** The saved document gets a mark, `claudeFirst`, and is never changed by this rule again. It is a mark and not a new version number, because the live website sends version 2. Exclusions, off switches and models the owner picked are kept.
7. **The Claude credit is an estimate from a balance the owner types.** The site takes off its own estimated Claude spend since then. A balance dated today counts from the moment it is saved; an earlier day counts from 00:00 UTC, which can only make the estimate lower. Calls with no known price are counted and shown. Alerts come at 20% and 5% left.
8. **Usage and subscriptions are shown side by side and never added,** because a plan's credits pay for calls that are also in the usage estimate.
9. **The first ledger row of six AI subscriptions is added once,** with no price, by the hourly cost check and not by a page view. A mark in the same document keeps a deleted row deleted.
10. **Gemini's code and key stay until a later pull request,** so this can be undone.

## Consequences and accepted risks

- A Deep review costs more: about $1 to $1.50 by estimate, up from about $0.50.
- While Claude is down or out of credit, the Deep review, the source check and web research stop. They say so and link the page to fix it.
- The credit estimate cannot see use of the Claude account outside this site, or credit added later. The owner types the new balance after adding credit.
- No request was sent to the real Claude API while this was built; the request shapes follow Anthropic's documentation and were tested against a stand-in.

## Alternatives considered

- **Change the defaults only.** Rejected: saved choices win, so the live site would have stayed on the old order.
- **A new version number for the saved choices.** Rejected: the live website would then have been refused when saving.
- **Read the balance from Anthropic.** Not possible: its documentation lists no such route for this kind of account.
- **Let the backup do web research from memory.** Rejected for the reason in decision 4.

## Validation and revisit triggers

- The first Deep review, Forge draft and Explain answer after the deploy, read by the owner.
- Look again if the backup writes most drafts that should come from Claude, if Anthropic adds a balance route, or if the model prices change.

## Related decisions and references

- [ADR 0034](0034-ai-model-selection.md) (how a model is chosen), whose "source grounding is Gemini only" and public-route default this replaces
- [ADR 0051](0051-deep-review.md) (Deep review), whose model choice this replaces
- [ADR 0053](0053-draft-writer.md) (Draft writer), whose reference search now uses Claude
- [ADR 0039](0039-cost-page.md) (the Cost page)
- [Cost runbook](../runbooks/cost.md)
- [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing)
