# AI provider data-processing notes

**What this is:** the data-processing and privacy notes for each third-party AI model provider the Hybrid Cloud Works platform calls (ADR 0013, ADR 0034).

**Models.** The model lines below are the code's defaults, from `DEFAULT_MODEL_TABLE`, `ADAPTER_MODELS` and `MEDIA_DEFAULT_MODELS` in `functions/src/lib/ai/model-tables.js` (read 2026-12-26). The owner can pick other models per provider on the AI Engine page, and a `CONTENTFORGE_*_MODEL` app setting overrides a default, so the live choice can differ. The vendors' training, retention and certification statements are summaries of their published terms and were not re-checked against those terms on that date.

**Data Minimization Principle:** All prompts sent to external AI providers consist solely of public educational material, open documentation, and author-provided article drafts, with the exceptions set out in the paragraphs below. **No subscriber personal data, customer passwords, or internal directory credentials are transmitted to any AI provider.** Pre-flight client scrubbers remove accidental API keys, GUIDs, and email addresses prior to network transmission.

**Second Brain exception (2026-10-26):** Owner-requested questions can retrieve
private, author-provided knowledge notes as well as creator content. The
`brainAssistant` task sends at most eight relevant text excerpts, capped at
5,000 characters each, through the configured Foundry provider only. It has no
tools, automatic publishing, background analysis, or access to subscriber and
operational containers. This private-note path does not inherit a guarantee
that arbitrary prose has been scrubbed of sensitive text: the material is the
owner's input. Enabling it is controlled separately by `BRAIN_AI_ENABLED`.
See [Second Brain](../architecture/second-brain.md).

**Bee notes (2026-12-29):** Voice notes and kept conversations from the owner's
Bee are ordinary Second Brain notes, so the paragraph above covers them: Foundry
only, and only when the owner asks a question. One the owner ticks for a draft
goes to Claude (the draft writer, below). Collecting,
listing, keeping and deleting them calls no model
([ADR 0058](../decisions/0058-bee-in-the-second-brain.md)).

**Doc Vault exception (2026-12-24):** When the owner asks for one stored
document to be read to fill a form, the `documentScan` task sends that
document through the configured Foundry provider only: at most 60,000
characters of its text, or one `.png` or `.jpg` picture of at most 5 MB. No
other provider is tried when Foundry cannot serve. The material is the
owner's own private document and is not scrubbed. The call has no tools and
saves nothing; its answer is checked field by field before it is shown, and
the audit row holds ids and counts only. It is switched off with the
**Document reader** task on the AI Engine page. See the
[Doc Vault runbook](../runbooks/doc-vault.md#reading-a-document-to-fill-a-form).

**Draft writer exception (2026-12-25, [ADR 0053](../decisions/0053-draft-writer.md)):**
When the owner asks the Drafts page to write or improve an article, the
`draftWriter` task sends the source page or the draft, the owner's own
answers to four questions, and at most five Second Brain notes they ticked
(5,000 characters of each) to Claude (Anthropic, section 1) only. Until
2026-12-30 that was the configured Foundry provider; the owner moved it, so
these private words now leave this site's own Azure subscription. No other
provider is tried. The answers and note picks are kept on the private draft,
never in a job record or a log, and are removed when the draft goes to
review. Finding references sends Anthropic (Claude, section 1) the draft's title
and tags, and nothing else. Notes also need `BRAIN_AI_ENABLED`.

**Title and subtitle suggestions (2026-12-26):** The AI button beside Title
and Subtitle on Drafts sends the draft's title, subtitle and text (at most
40,000 characters), with the owner's Voice & profile settings, through the
`forgeAssist` task: Claude (section 1) first and Foundry second by default,
like the other Forge Studio actions. The draft writer above has no second. It
sends no story answers and no notes, saves nothing, and is switched off with
the **Forge Studio assist** task on the AI Engine page.

**Doc Vault notes exception (owner decision 2026-12-24):** The Doc Vault has
a second task that reads a stored document, and it does **not** stay on
Foundry. When the owner presses **Write notes with AI** on a stored file, the
`documentNotes` task sends that file (at most 60,000 characters of its text,
or one `.png` or `.jpg` picture of at most 5 MB) to the **Claude API
(Anthropic, section 1) first**, and to the configured Foundry provider second
when the Claude API has no key, is switched off, or answers with any error
(an outage, an overload, or a refusal of the file itself, for example as too
large). So a file the Claude API refused has still been sent to it. No third
provider is tried: the task is locked to those two in code
(`only: ['anthropic', 'foundry']` in `functions/src/lib/ai/tasks.js`), and no
setting on the AI Engine page can add another. So a private document the
owner chooses to press that button on leaves this site's own Azure
subscription and is processed by Anthropic under the terms summarised in
section 1. The material is the owner's own and is not scrubbed. The call has
no tools and saves nothing: the notes go back to the form and are kept only
if the owner saves it; the audit row holds ids and counts only. It is
switched off with the **Document notes** task on the AI Engine page. Filling
a form from a document (the paragraph above) is unchanged and stays on
Foundry only. See the
[Doc Vault runbook](../runbooks/doc-vault.md#write-notes-about-a-stored-file-with-ai).

---

## 1. Anthropic (Claude)

- **Models (defaults):** `claude-sonnet-5-6` for drafting, analysis and multimodal work; `claude-haiku-5-5` for short general calls.
- **Workloads:** Since 2026-12-26 ([ADR 0055](../decisions/0055-claude-first-and-ai-costs.md)) the first provider for all text work except the Second Brain and the Document reader, and the only one for the Draft writer: drafting, checks, captions, scripts, interview drafts, the public "Explain" buttons, and the Deep review, which sends the whole unpublished draft. Claude also searches the web and opens pages for the Deep review, reference search and source checks. Since 2026-12-24 also the Doc Vault's **Write notes with AI** button, for which Claude is the first provider (`claude-haiku-5-5` by default) and the material is the owner's private stored file (the Doc Vault notes exception above).
- **Data in transit:** Transmitted over TLS 1.3 to `https://api.anthropic.com/v1/messages`.
- **Training policy:** Anthropic Commercial Terms of Service explicitly guarantee that **customer prompts, completions, and code submitted via the API are NOT used to train Anthropic models**.
- **Retention:** Commercial API data is retained ephemerally on Anthropic's secure servers for a maximum of 30 days solely to identify abuse and ensure trust and safety, after which it is purged.
- **Security standards:** SOC 2 Type II certified, encrypted in transit (TLS 1.3) and at rest (AES-256).

---

## 2. OpenAI

- **Models (defaults):** `gpt-5-mini` for drafting, analysis and multimodal work; `gpt-5-nano` for short general calls. No provider carries embeddings today (the `embeddings` task in `functions/src/lib/ai/tasks.js` is listed with no route).
- **Workloads:** The backup for the public "Explain" buttons, and a further backup for other text work where the owner's priority list names it.
- **Data in transit:** Transmitted over TLS 1.3 to `https://api.openai.com/v1/chat/completions`.
- **Training policy:** OpenAI Business terms guarantee that **data submitted through the API is NOT used to train or improve OpenAI models**.
- **Retention:** API inputs and outputs are retained for up to 30 days for abuse and misuse monitoring, with zero data retention available for authorized healthcare/enterprise tiers.
- **Security standards:** SOC 2 Type II compliant, CCPA/GDPR Data Processing Addendum (DPA) executed, AES-256 encryption at rest.

---

## 3. Google Gemini (Generative Language API)

- **Models (defaults):** `gemini-3.5-flash-lite` for drafting and general calls, `gemini-3.6-flash` for analysis and multimodal work; for speech, the TTS models in `ADAPTER_MODELS` (for example `gemini-3.8-flash-tts`).
- **Workloads:** None by default since 2026-12-26 (ADR 0055): text work moved to Claude, reading aloud to ElevenLabs (section 7) and interview transcripts to Plaud (section 6). It is kept as a choice: a task the owner chooses it for sends it that task's text or pictures. A one-word check of the key runs each week.
- **Data in transit:** Transmitted over TLS 1.3 to `https://generativelanguage.googleapis.com/v1beta/models`.
- **Training policy:** When accessed using paid API keys tied to Google Cloud billing (`GEMINI-API-KEY`), **customer data is NOT used to train Google models**.
- **Retention:** Audio synthesis jobs and generated MP3 audio chunks are processed in memory and streamed directly to client storage; ephemeral caching expires within hours.
- **Security standards:** ISO/IEC 27001, SOC 1/2/3, Google Cloud Privacy Commitments apply to paid API project traffic.

---

## 4. NVIDIA API Catalog

- **Models (defaults):** `z-ai/glm-5.3` for every purpose. `deepseek-ai/deepseek-v4.1-flash` and `z-ai/glm-5.3-flash` keep cost rows and can be chosen with an override.
- **Workloads:** Secondary fallback provider for owner-triggered content drafting when primary providers experience rate limiting or outages (#701, #812).
- **Data in transit:** Transmitted over TLS 1.3 to `https://integrate.api.nvidia.com/v1`.
- **Training policy:** NVIDIA Hosted Inference API does not retain prompt or completion data for foundation model retraining.
- **Retention:** Ephemeral session processing only; no persistent storage of prompts.
- **Rate limiting & controls:** Managed by client-side backoff and pacing under ~40 requests per minute.

---

## 5. Replicate

- **Models utilized:** `google/imagen-4-fast` (the only image model the code calls).
- **Workloads:** Cover image and hero graphic generation for approved editorial articles.
- **Data in transit:** Transmitted over TLS 1.3 to `https://api.replicate.com/v1/predictions`.
- **Data payload:** Short visual prompt descriptions (e.g. "Minimalist abstract diagram of hybrid cloud connectivity with blue and indigo gradients"). No text bodies or PII.
- **Retention & storage:** Generated image URLs are valid for 24 hours. The application downloads the output image immediately to the `covers` container of the content storage account `stsiteprodcus01` (resource group `rg-stor-site-prod-cus`; `functions/src/lib/triggers/ai-cover.js`) and serves it from the site's own origin.
- **Spend ceiling:** `CONTENTFORGE_IMAGE_COST_USD = 0.02` per image and a monthly budget of `CONTENTFORGE_IMAGE_MONTHLY_BUDGET_USD = 10`, both app settings in `infra/functionapp.tf`; `CONTENTFORGE_IMAGE_MONTHLY_MAX` (default 200 images) holds even when the price is unset. Replicate itself has no spend limit set (owner decision 2026-10-05), so this guard is the only stop.

---

## 6. Plaud (transcription)

- **Workloads:** Turns a recording into text with the speakers told apart: an interview's recording, and a recording uploaded on the Recording Hub. Plaud's own library is read separately, through the owner's connection, and only brings recordings and summaries to this site.
- **Data payload:** The recording itself, so **a guest's or a speaker's voice and everything they said**. This is the one case where a person's voice goes to an outside service. The guest's agreement covers publication and the private keeping of the recording. Since 2026-12-26 its wording also says that an outside service turns the recording into text; interviews made before keep the earlier wording.
- **How an interview's recording gets there:** It stays in a private container. Plaud is given a signed link to that one file, which stops working when the transcription ends and after 6 hours at the latest. Anyone who got hold of a live link could download that one recording until then. The link is never logged or shown.
- **How a Recording Hub upload gets there:** Through a public address nobody could guess. The file is deleted as soon as Plaud is done with it, and after seven days at the latest.
- **Data in transit:** TLS, to `https://platform-us.plaud.ai/developer/api` unless `PLAUD_EMBEDDED_BASE_URL` names another of Plaud's servers.
- **Retention at Plaud:** Seven days by default for a transcription, by Plaud's documentation (read 2026-09-08). This site copies the result as soon as it is ready. Plaud's terms on training were not checked.
- **What is kept here:** The transcript in private storage or on the private recording. The usage row holds minutes only; an audit row holds ids, dates and lengths, never a title or a word.
- **Limit:** 1,500 interview minutes a month (`INTERVIEW_TRANSCRIPTION_MONTHLY_MINUTES`). Plaud publishes no price past its free hours, so no dollar limit is possible; an upload on the Recording Hub is recorded but not limited.

---

## 7. ElevenLabs (speech)

- **Workloads:** Reads podcast episodes and Listen & Learn episodes and classes aloud, and turns a public YouTube video into text when an episode is built from one.
- **Data payload:** For reading aloud, the finished script; for an article, the text of an article that is already public. For intro music, only the owner's description of the music, or, when the owner presses Describe it, the few seconds they chose from their own file, which ElevenLabs stores on its side and checks for copyrighted music. A class made from a private recording sends the class's script, never the recording or its title. For a video, only the video's public address: ElevenLabs downloads it itself.
- **Data in transit:** TLS, to `https://api.elevenlabs.io`.
- **The owner's voice:** If the owner makes a copy of their voice, the recording and the copy are held by ElevenLabs, in the owner's account. The site keeps only the voice's id. It is removed on ElevenLabs' My Voices page.
- **Training and retention:** ElevenLabs' terms were not checked for this page.
- **Licence:** Audio made on the free plan has no commercial licence, so it is never sent to the podcast host and never handed out on the public Learning section. The same holds for ElevenLabs audio whose plan was not recorded.
- **Limits:** The account's credits are read before a run and the run is refused when they would not cover it. A video is at most 2 hours, and one episode's videos 3 hours together.
