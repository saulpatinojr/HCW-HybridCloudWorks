# Review AI Engine models and costs

The [AI Engine](https://hybridcloudworks.com/admin/ai-engine) separates model
discovery from model selection. **Refresh model lists** reads the configured
providers' catalogues. It updates available choices and retirement status; it
does not replace a saved choice or rewrite recommendations. A provider refresh
failure preserves its previous models. An incomplete paginated response is a
failure, rather than evidence that models retired.

The Priority list selects chat models. Speech and image models belong on
[Tasks](https://hybridcloudworks.com/admin/ai-engine?tab=routing), where Custom
filters choices to the task's capabilities and product rules. A provider default
can select different models for drafting, analysis, images as input, and short
answers. Its eligibility model is not necessarily the model a particular
operation calls.

## Choose by workload

The existing recommendations implement the owner's provider and budget rules,
rather than a universal ranking. Their reasons and review dates are displayed
on Tasks. The following is the current recommendation policy, not a claim that
each model is the newest available or wins every benchmark.

| Workload | Existing recommendation | Reason and constraints |
| --- | --- | --- |
| Deep review, source check, web research | Claude Sonnet 5.6 only | It searches the web and opens the pages itself. No backup can do that ([ADR 0055](../decisions/0055-claude-first-and-ai-costs.md)). |
| Inspector, critique, grading, calibration, Forge drafts and studio help, study, podcast and interview writing | Claude Sonnet 5.6, then Foundry GPT-5 mini | Reads or writes a whole piece. |
| Captions, alt text, Telegram replies, talk estimates, document notes | Claude Haiku 5.5, then Foundry GPT-5 mini | Short answers at the lowest Claude price. |
| Second Brain, Document reader | Foundry GPT-5 mini only | Private material; no saved setting can move it. |
| Draft writer | Claude Sonnet 5.6 only | Writes a whole article from the owner's private answers and notes, so one provider sees them; no saved setting can move it ([ADR 0053](../decisions/0053-draft-writer.md)). |
| Public explanations | Claude Haiku 5.5, then OpenAI GPT-5 nano | Cached and limited per visitor; Foundry and the NVIDIA trial tier are kept off public pages. |
| Listen & Learn speech | Gemini 3.8 Flash TTS | Current long-form multi-speaker model; Flash-Lite is the cheaper Custom option. |
| Podcast voice | ElevenLabs v3 | Product is restricted to the existing ElevenLabs dialogue adapter. |
| Cover and manual images | Replicate Imagen 4 Fast | Existing image adapter and per-image pricing. |

Compare candidates using the same real workload: response validity, output
quality, latency, and cost for the expected input and output sizes. A one-word
connection Test establishes connectivity; it does not establish task quality or
which model is cheapest. Media task Test resolves routing without making paid
audio or images.

Recording transcripts, Page OCR, and Embeddings are **planned** registry entries
without connected implementations. Changing a model or key cannot enable them.
They do not expose routing controls until their adapters and call sites exist.

## Change many tasks at once, and undo

Three ways to change the AI choices, from the smallest to the largest. All three write the same stored
choices, and none needs a deploy: the next AI call uses what was saved. The decision behind them is
[ADR 0062](../decisions/0062-ai-presets-and-undo.md).

**One task.** On [Tasks](https://hybridcloudworks.com/admin/ai-engine?tab=routing), each task has its own
controls, as before.

**One group of tasks.** The tasks are listed under headings by what they are for (Writing, Review and checks,
and so on).

1. Open [Tasks](https://hybridcloudworks.com/admin/ai-engine?tab=routing) and find the group's heading.
2. Press **Set one order for these N tasks** under it (N is the number of tasks in the group).
3. Under **Add a provider**, choose who is asked first, then second. Use the arrows to reorder.
4. Check the **then the Priority list** switch. It starts on when any task of the group has the Priority list
   behind its order today. Leave it on to keep that backup.
5. Read the list that appears. It says, for each task, the order it would get and whether the Priority list
   follows it. A provider that cannot serve a task is named as left out for that task, a task none of them can
   serve is not changed, and a task that would lose the Priority list says so.
6. Press **Save for N tasks**. You should see each task's "will use" line change. If you see a red sentence
   instead, nothing was saved; the sentence says which task would be left with no model.

**Every task: a preset.** A preset is a named set of orders.

1. Open [Presets](https://hybridcloudworks.com/admin/ai-engine?tab=presets).
2. Press **Preview** beside a preset. Nothing is stored yet. For each task you see the order today and the
   order after, and why a task stays the same (for example, it is locked to one provider). If the change would
   take a backup away from any task, a yellow line above the list says how many, and each such task is marked.
   The built-in presets never do this; a preset you saved, or an earlier version, can.
3. Press **Apply**. You should see "Stored. The next AI call uses it." If you see "changed in another window",
   nothing was stored: press **Preview** again. If you see "The earlier version could not be kept for undo, so
   nothing was changed", nothing was stored either: press **Apply** again in a moment.

**To go back.** Every save, from any of the three ways above or from the Priority list, keeps the version it
replaced.

1. Open [Presets](https://hybridcloudworks.com/admin/ai-engine?tab=presets) and look under
   **Earlier versions**. The newest is first; twenty are kept.
2. Press **Preview undo** on the one to return to, read what would change, then press **Put it back**.
3. If it is refused with "this task would have no model", a provider that version relied on has since lost
   its key or been switched off. Switch it back on under
   [AI services](https://hybridcloudworks.com/admin/ai-engine?tab=services), or set that task by hand.

**To keep today's choices for later.** On the Presets tab, type a name under **Save today's choices as a
preset** and press **Save preset**. Deleting a saved preset cannot be undone, so its button asks twice.

A preset never changes a task's **Never use** ticks, and it cannot move a locked task off its own providers.
**Site defaults** and **Backup first** keep the Priority list behind every task that has it today.
If the Presets tab says "Presets and undo arrive with the next server update", the website is newer than the
server: run the server deploy, and use the Tasks tab until then.

## Gemini speech review, 2026-10-27

Google's official [TTS cookbook](https://github.com/google-gemini/cookbook/blob/main/quickstarts/Get_started_TTS.ipynb)
names `gemini-3.8-flash-tts` and `gemini-3.8-flash-lite-tts`. It states that these
models speak text verbatim and take speaker information in `speech_metadata`
annotations. The adapter supports that request shape while retaining the
legacy prompt shape for older models. Both raw PCM and complete WAV replies
are converted to the existing MP3 output.

The new models are adapter-supported choices, not proof that the configured
account can use them. A provider listing confirms availability. Google's official
[pricing](https://ai.google.dev/gemini-api/docs/pricing) and
[speech guide](https://ai.google.dev/gemini-api/docs/speech-generation) were
verified on 2026-10-27 once documentation access became available:

| Model | Input / audio output per 1M tokens through 2026-12-31 | From 2027-01-01 |
| --- | --- | --- |
| Gemini 3.8 Flash TTS | $0.50 / $9 | $1 / $18 |
| Gemini 3.8 Flash-Lite TTS | $0.50 / $6 | $1 / $12 |

Flash TTS is the reviewed recommendation for long-form multi-speaker stability.
Flash-Lite is the lower-cost option for bulk production. Existing explicit
model selections survive migration. The adapter's legacy fallback remains
available for callers that do not use task routing.

Generated speech uses **25 audio tokens per second** when the provider supplies
no token counts. The earlier input-audio approximation of 32 tokens per second
overestimated output usage. Duration-derived counts remain marked estimated.
Published introductory prices have explicit expiration dates, shared by the
catalogue and usage recorder; they cannot silently remain permanent discounts.

The same review corrected Claude Opus 4.6 ($5 input / $25 output) and Haiku 4.5
($1 / $5), and added published standard token rates for current OpenAI GPT-6
models, Claude Opus/Sonnet 5.5, Gemini 3.8 Flash, and Gemini 4 Argon. Sources:
[OpenAI pricing](https://developers.openai.com/api/docs/pricing) and
[Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing).
Foundry deployments, explicit model choices, and public-route provider rules
remain in force; a newer public model is not evidence of an available Azure
deployment. Token estimates do not include provider-specific cache discounts,
long-context surcharges, grounding/tool fees, or account discounts. Live
production account configuration and provider invoices were not accessed.

## Interpret usage costs

[Usage & Cost](https://hybridcloudworks.com/admin/ai-engine?tab=usage) shows the
last 200 recorded calls, not a complete monthly bill. Missing costs and
unpriced models are excluded from subtotals and explicitly marked unknown.
A confirmed zero-cost trial call remains distinct from an unknown price.
Small nonzero costs retain enough precision to remain visible.

New calls require a model-specific confirmed rate rather than an unrelated
provider default. Image callers supply their per-image cost explicitly.
Speech estimates return unknown when the selected model has no confirmed
rate. Existing stored cost rows are not rewritten by a refresh or a rate-table
change; historical unknowns need separate reconciliation against provider
usage or billing evidence.

Before revising a recommendation, verify its current API support and pricing,
update the dated reason and model-specific rate together, then validate both
the recommendation and the configured provider's availability. Documentation
access alone does not establish account authorization or a live model response.
