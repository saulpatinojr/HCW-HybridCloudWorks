# ADR 0055: Claude leads the text work, and the Cost page shows every AI service

**Status:** Accepted (the owner approved the plan on 2026-12-26)
**Decision date:** 2026-12-26
**Owners:** Workload owner and architecture owner

## Context

Two providers did most of the text work: Google Gemini searched the web and checked sources, and Microsoft Foundry (the Azure service that hosts AI models) wrote. The owner asked to move the site from Gemini to Claude and to see what every AI tool costs.

Two facts shaped how. The AI choices saved on the AI Engine page win over the defaults in the code, so new defaults alone would have changed nothing. And Anthropic, the company behind Claude, offers no way for a site to read how much prepaid credit is left.

## Purpose and decision drivers

- One provider the owner chose leads, with a backup, so an outage does not stop work.
- Private tools stay private: nothing in this change sends them anywhere new.
- What the owner switched off or excluded stays that way.
- Money figures are honest: an estimate is called an estimate, and an unknown price is shown as unknown.

## Decision

1. **Claude leads all text work.** Claude Sonnet 5.6 reads or writes whole pieces; Claude Haiku 5.5 writes short answers. Microsoft Foundry's GPT-5 mini is the backup.
2. **Two private tools stay on Microsoft Foundry only:** the Second Brain assistant and the Document reader. The code holds this, whatever is saved on the AI Engine page. The Draft writer was the third until 2026-12-30, when the owner moved it to Claude only ([ADR 0053](0053-draft-writer.md), amendment).
3. **The two public "Explain" tasks** use Claude Haiku 5.5 with OpenAI as the backup, because the owner keeps Foundry off public pages and NVIDIA's trial tier may not serve visitors. The visitor limits and caching are unchanged.
4. **Web research has no backup.** Claude searches and opens pages itself. Another provider would answer from memory, which would look like a check that never happened. A page counts as read only when the API returns its content.
5. **An answer that was refused, cut off, empty or in the wrong shape is never used.** The backup is asked instead, and what the failed attempt cost is still recorded. Since 2026-12-30 one check does this for every provider, first or backup (`functions/src/lib/ai/answer-check.js`, with one table of each provider's stop reasons); before that it covered Claude and Gemini only, and an answer from Microsoft Foundry, OpenAI or NVIDIA was used as it came. When no provider is left the caller gets an error with a code, never the shortened text. Only the Test and Playground buttons, which cap the length themselves, take an answer that was cut off. Each usage row of such a call also says how long the provider took (`elapsedMs`), its place in the task's order (`chainPosition`), whether a backup wrote it (`fallback`), why the step before it failed (`fallbackReason`) and, on the row of a failed attempt that was billed, why it failed (`failure`). The reasons are one of four fixed words (`timeout`, `refused`, `cut-off`, `error`), never text; all five are optional, so older rows read as before.
6. **Saved AI choices change once.** The saved document gets a mark, `claudeFirst`, and is never changed by this rule again. It is a mark and not a new version number, because the live website sends version 2. Exclusions, off switches and models the owner picked are kept.
7. **The Claude credit is an estimate from a balance the owner types.** The site takes off its own estimated Claude spend since then. A balance dated today counts from the moment it is saved; an earlier day counts from 00:00 UTC, which can only make the estimate lower. Calls with no known price are counted and shown. Alerts come at 20% and 5% left.
8. **Usage and subscriptions are shown side by side and never added,** because a plan's credits pay for calls that are also in the usage estimate.
9. **The first ledger row of six AI subscriptions is added once,** with no price, by the hourly cost check and not by a page view. A mark in the same document keeps a deleted row deleted.
10. **Gemini stays, and is never a default** (owner's decision later the same day; the plan had been to remove it). It writes or reads pictures only for a task the owner names it for, or once the owner adds it to the Priority list. No default list and no automatic change of the saved settings may include it (`CHOSEN_ONLY_PROVIDERS`). Web research, reading aloud and transcripts do not use it.

### Audio: Plaud listens, ElevenLabs speaks

11. **ElevenLabs reads every episode aloud,** Listen & Learn's as well as the podcast's. This replaces ADR 0029 §2b, which gave Listen & Learn to Gemini. Without a key or credits an episode is saved as text only.
12. **Audio with no commercial licence is not public.** Audio made on the ElevenLabs free plan, or by ElevenLabs on a plan nobody recorded, cannot be approved for the Learning section, and the public pages leave it out as well.
13. **Plaud turns interview recordings into text.** This replaces Gemini in ADR 0040. A recording is sent once: Plaud's number for the work is kept on the interview, and a later run asks about it instead of sending the recording again.
14. **A private recording is lent, not published.** Plaud can only download from a web address, so it gets a signed link to that one file. The link stops working when the job ends, and after 6 hours at the latest. Every wrong link gets the same "not found".
15. **A recording is at most 100 MB and 6 hours.** The file passes through the app's memory on its way to Plaud, and the whole site shares that memory. One instance of the app holds at most 100 MB of recordings at a time; a request over that is told to come back in 20 seconds.
16. **The limit on transcription is in minutes, not dollars:** 1,500 a month (`INTERVIEW_TRANSCRIPTION_MONTHLY_MINUTES`). Plaud publishes no price past its free hours, so a dollar figure would be made up. `INTERVIEW_TRANSCRIPTION_WINDOW_MINUTES` is no longer used. Uploads on the Recording Hub are recorded too, under their own name, and do not count toward this limit.
17. **A class can be made from a recording.** It is always a draft, it never says which recording it came from, one on the site is never replaced, and no agent key can start one. One made again after it was deleted starts from nothing: it does not get the old approval back.
18. **ElevenLabs turns a YouTube video into text** for an episode built from one, because Claude cannot watch a video. A video is at most 2 hours, and one episode's videos 3 hours together.

## Consequences and accepted risks

- A Deep review costs more: about $1 to $1.50 by estimate, up from about $0.50. Its limits (how many searches, how many pages, how much of each page) hold a review of 60 claims to about $2.60. The sum is written out in `sources.js`. It reads fewer and shorter pages than it could, so a few more claims may come back as not confirmed.
- When the site stops waiting for Claude, Claude still bills the call and nothing says how much. Such a call is counted with the calls that have no known price, so the real credit is a little lower than the estimate.
- While Claude is down or out of credit, the Deep review, the source check and web research stop. They say so and link the page to fix it.
- The credit estimate cannot see use of the Claude account outside this site, or credit added later. The owner types the new balance after adding credit.
- A live link to a recording works for anyone who has it until the job ends. It is never logged, stored or shown in full.
- If two recordings are asked for at once, the second download is refused for a short while. Whether Plaud tries again by itself after that answer was not tested; if it does not, the job says so and Transcribe can be pressed again.
- A published Listen & Learn chapter that ElevenLabs read before the plan was recorded loses more than its player: it also leaves the public podcast-style list of episodes and is not counted in the section's numbers. It comes back once its audio is made again on a paid plan.
- No request was sent to the real Plaud transcription or ElevenLabs speech-to-text service while this was built.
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
- **Put the recording in the public container while Plaud reads it.** Rejected: its address would work for anyone, and a failed clean-up would leave a private conversation open.
- **Give Plaud a storage link.** Not possible: the storage account is closed to the internet (ADR 0031).
- **Allow exactly one download at a time.** Not chosen: a service that fetches one file in several parts at once would block itself. Counting bytes keeps the same limit on memory.

## How the website uses this

The website reads the new fields only when the server sends them, and sends a new field only when the owner changed it. The Claude balance is saved on its own, so saving it cannot overwrite another Cost setting. The Learning sample button appears only after the server has answered for the Learning voices, because an older server would ignore the choice and bill a podcast sample instead.

## Validation and revisit triggers

- The first Deep review, Forge draft and Explain answer after the deploy, read by the owner.
- Look again if the backup writes most drafts that should come from Claude, if Anthropic adds a balance route, or if the model prices change.

## Related decisions and references

- [ADR 0034](0034-ai-model-selection.md) (how a model is chosen), whose "source grounding is Gemini only" and public-route default this replaces
- [ADR 0062](0062-ai-presets-and-undo.md) (presets, task groups and undo: a later change of strategy is one action and needs no rule like decision 6)
- [ADR 0051](0051-deep-review.md) (Deep review), whose model choice this replaces
- [ADR 0053](0053-draft-writer.md) (Draft writer), whose reference search now uses Claude
- [ADR 0039](0039-cost-page.md) (the Cost page)
- [ADR 0029](0029-podcast-hosting-and-audio-surface.md) (podcast and voices), whose §2b this replaces
- [ADR 0040](0040-interviews-from-the-admin.md) (interviews), whose Gemini transcription this replaces
- [ADR 0033](0033-contentforge-alignment.md) (audio versions and approval)
- [ADR 0038](0038-koda-admin-access.md) (what an agent key may read of a recording)
- [Cost runbook](../runbooks/cost.md)
- [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing)
