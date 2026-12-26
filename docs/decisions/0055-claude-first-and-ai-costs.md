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

- A Deep review costs more: about $1 to $1.50 by estimate, up from about $0.50. Its limits (how many searches, how many pages, how much of each page) hold a review of 60 claims to about $2.60. The sum is written out in `sources.js`. It reads fewer and shorter pages than it could, so a few more claims may come back as not confirmed.
- When the site stops waiting for Claude, Claude still bills the call and nothing says how much. Such a call is counted with the calls that have no known price, so the real credit is a little lower than the estimate.
- While Claude is down or out of credit, the Deep review, the source check and web research stop. They say so and link the page to fix it.
- The credit estimate cannot see use of the Claude account outside this site, or credit added later. The owner types the new balance after adding credit.
- No request was sent to the real Claude API while this was built; the request shapes follow Anthropic's documentation and were tested against a stand-in.

## Going back to the old server

If the new server code misbehaves, the server can be put back to the version before this decision. The running website works with both, so it needs no change of its own.

What is lost:

- **The typed Claude balance.** The old server does not know the field. It drops it the next time anything on the Cost page's ledger or settings is saved. The ledger rows themselves stay.
- **The marks that say which first ledger rows were already added.** They go in the same save. After coming forward again, a first row you had deleted is added once more. Rows you kept are recognised and not doubled.
- **AI choices saved on the AI Engine page since the change.** They stay stored, but they may name Claude Sonnet 5.6 or Claude Haiku 5.5. The old server sends those models a setting they do not accept (`temperature`), so a task that names one can fail instead of moving on to its backup. If nothing was saved on that page since the change, there is nothing to correct: the change was only made in memory, and the old server reads the old choices.

What to do, in this order:

1. Write down the Claude balance and its date from the [Cost page](https://hybridcloudworks.com/admin/cost).
2. Ask a session to open a pull request that reverts this change (undoes it) in the `functions/` folder and in `frontend/src/lib/aiEngine/seed.js`, and to merge it. Both go together: a test holds that website file equal to the server's list, and the checks fail without it.
3. When the checks on `main` are green, start [Deploy functions](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml) with **Run workflow** on `main`, then approve it. Do not re-run an older deploy: it is refused or brings back other old code. A green run means the old server is live.
4. Open the [AI Engine page](https://hybridcloudworks.com/admin/ai-engine), tab **Tasks**. For each task that names Claude Sonnet 5.6 or Claude Haiku 5.5, choose the model it had before, or put Microsoft Foundry first. Set the tasks that read the web (Deep review, Deep review source check, Source grounding) to **Recommended**: on the old server only Google Gemini can do them.
5. On the **AI Services** tab, which holds the order of the providers, do the same for the Claude card, and save.
6. Press **Test** on the first provider in the list. An answer means text work runs again.

After coming forward again, type the Claude balance once more and look through the ledger for first rows you do not want. Then open the **Tasks** tab: the choices you made in steps 4 and 5 stay as they are if the AI choices had been saved once on the new server, so set those tasks and the order back to Claude first by hand.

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
