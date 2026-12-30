/**
 * tasks.js — the AI task registry (ADR 0034 slice 1, #856).
 *
 * Every piece of work the site sends to a model is a task here: what it is
 * called, what it does, what an administrator will notice when it is off,
 * what kind of answer it needs (`modality`), the capabilities a model must
 * carry to serve it (`needs`), whether anonymous visitors can trigger it
 * (`public`), and the model the site recommends for it with the reason.
 *
 * `features-catalogue.js` derives AI_FEATURES (label, description, route) from
 * this table, so the feature switches, the call-site test and the portal's
 * toggles keep working unchanged; the ids are the feature names. The
 * catalogue (slice 2), the resolver (slice 3) and the Tasks tab (slice 4)
 * read `modality`, `needs` and `recommended`.
 *
 * RECOMMENDATIONS ARE CLAIMS WITH A DATE. Each names a provider and a model
 * the cost table prices (tasks.test.js refuses an unpriced one), and says
 * why in terms of cost, quality and measured latency, with the day the
 * claim was made. The weekly probe and the usage page are what contradict a
 * stale one; the fix is a new line here with a new date, reviewed like any
 * other code.
 *
 * Owner decision behind the choices (2026-12-26): Claude writes and checks.
 * Sonnet 5.6 does the work that reads or writes a whole piece, Haiku 5.5 the
 * short answers, and Microsoft Foundry's GPT-5 mini is the backup for both.
 * Three things are different on purpose:
 *   - Two private tools (Second Brain, Document reader) stay on Microsoft
 *     Foundry and nothing else. The Draft writer reads private words too, and
 *     is Claude and nothing else (owner decision 2026-12-30, ADR 0053).
 *   - The two public explain tasks are backed up by OpenAI, not Foundry,
 *     because the owner keeps the paid Foundry provider off the public route
 *     (2026-10-04) and the NVIDIA trial tier may not serve visitors.
 *   - Anything that must search the web or read a page is Claude only
 *     (claude-research.js); no backup can do it, and one that answered from
 *     memory would look like a check that never happened.
 *
 * THE AUDIO AND IMAGE TASKS (ADR 0034 slice 5, #860). Listen & Learn
 * speech, the podcast voice, the cover art and the manual images are tasks
 * here with their own `needs` (`tts`, `image`), and their call sites read
 * the selection document through the router's `modelForTask` instead of a
 * model field of their own; the settings pages that carried those fields
 * lost them. Each recommends the model that was its default the day before
 * — the migration (migrate-selection.js) turns a stored choice that
 * differed into that task's custom chain, so nothing changed for the owner
 * on merge. They default to mode `recommended` (`defaultMode`) because the
 * Priority list is a chat list and a media provider never joins it: a media
 * task in `global` mode would have nothing eligible. Two more tasks —
 * `pageOcr` (ocr) and `embeddings` (embedding) — are registered with no
 * provider carrying their need yet (`planned`): the Tasks tab shows them as
 * "no eligible model" rather than omitting them, they have no feature switch
 * and no call site, and `recommended` is null because a recommendation
 * nobody can serve would be a claim about nothing.
 *
 * THE INTERVIEW TASKS (ADR 0040, #1565). `recordingTranscript` (stt) left
 * the planned list on 2026-11-05: Gemini reads audio through its Files API
 * and generateContent, and the task was Gemini-only. Since ADR 0055 Plaud
 * transcribes (lib/podcast/plaud-embedded.js). The recording is a guest's
 * voice and goes to the one service the owner chose, never to a failover, so
 * `only` names Plaud, which the router does not run: the task is the on/off
 * switch the interview-transcribe job (lib/interviews/transcribe.js) reads
 * through `modelForTask`, and it has no model to choose. The transcript
 * then becomes a Q&A draft through `interviewDrafting`, a text task on the
 * owner's global order like forgeDrafting (lib/interviews/draft.js).
 *
 * `only` IS A PRODUCT RULE IN CODE, and no document lifts it (select.js
 * policy locks): the podcast and Listen & Learn are read by ElevenLabs and
 * only ElevenLabs (ADR 0055), and the images are made by the one Replicate client. Without it the
 * Priority list's Gemini step, judged on Gemini's TTS recommendation, would
 * read the podcast the day the ElevenLabs recommendation was not yet
 * confirmed by a refresh.
 *
 * A TASK WITH AN ORDER OF ITS OWN (`defaultChain`, 2026-12-24). The document
 * notes task is served by the Claude API first and Microsoft Foundry second
 * (owner decision). A recommendation alone could not promise that order: a
 * chat task's recommendation steps aside while the catalogue has not
 * confirmed its model, and the Priority list, which may put Foundry first,
 * would then decide. Since 2026-12-26 every task Claude leads works this way,
 * so the change held from the first call after the deploy. Such a task carries
 * its order as a default custom chain (defaultEntryFor), which holds until the
 * owner edits the task on the Tasks tab, and `only`, where a task has it,
 * still refuses every other provider whatever is stored.
 *
 * HOW HARD CLAUDE WORKS (`claude`). A Claude model decides how long to think
 * unless it is told, and thinking is paid for and waited for. `effort: 'low'`
 * marks the short answers; everything else is `medium`. A call somebody is
 * waiting for (one with a time budget) is always `low`, whatever the task says
 * (router.js attemptArgs). `maxTokens` is the room for thinking and answer
 * together; an answer that does not fit is thrown away, never cut short.
 *
 * HOW LONG A CALL MAY TAKE. For a background task, nobody waiting:
 *   - `attemptTimeoutMs`  the time the task's first provider gets, its retries
 *     included. A backup keeps its ordinary limit (60 s an attempt, NVIDIA 120),
 *     unless the task says otherwise:
 *   - `backupAttemptTimeoutMs`  the time one attempt of a backup gets, for a task
 *     that writes a long text (LONG_WRITING below). Never less than the ordinary
 *     limit, and `backgroundMs` still ends the call.
 *   - `backgroundMs`      the whole call: every provider, every retry and the
 *     repair of malformed JSON. It is what keeps a call inside its job's own
 *     limit, whatever order the owner saves (task-times.test.js).
 * For a call somebody waits for (it has a budget):
 *   - `leaderShare`       the part Claude gets when it leads. Half is the rule;
 *     a task that writes a long text takes three quarters, because half of the
 *     time is not enough for a real draft and the attempt would be wasted.
 *
 * WHOSE WORDS THEY ARE (`writing`, ADR 0060). Every task that answers in words
 * says whether it reads the owner's writing guidelines (voice.md, tone.md and
 * content-guidelines.md, lib/writing-guidelines/), or why it does not. The
 * router puts them in front of the task's own instructions, so this row is the
 * whole of the connection, and the page in Forge Studio shows the owner the
 * same rows. tasks.test.js refuses a text task with no `writing`. A task reads
 * all three files or none: they are written as one set, and the first says
 * which wins.
 *   - `note`          what is different about this task's use of them.
 *   - `except`        said to the owner on the page: when this task writes without them.
 *   - `twoHosts`      two characters speak, not the author.
 *   - `builtInVoice`  the task wrote in the built-in voice (content/owner-voice.js)
 *                     before the owner's files existed, and still does while
 *                     voice.md is not in use.
 */

/** The kinds of answer a task asks for, the audio and image ones included (ADR 0034 §2). */
export const MODALITIES = Object.freeze([
  'text',
  'json',
  'vision',
  'tts',
  'image',
  'stt',
  'ocr',
  'embedding',
]);

/** The capabilities a model can carry; a task's `needs` is a subset. */
export const CAPABILITIES = Object.freeze([
  'text',
  'json',
  'vision',
  'grounding',
  'tts',
  'image',
  'stt',
  'ocr',
  'embedding',
]);

const ASOF = '2026-10-05';

const foundryMini = (why) =>
  Object.freeze({
    provider: 'foundry',
    model: 'gpt-5-mini',
    reason: `${why} GPT-5 mini on Foundry: $0.25 in / $2.00 out per 1M tokens, 2–3 s on the card's Test (2026-10-04), billed to the app subscription under its own budget.`,
    asOf: ASOF,
  });

const CLAUDE_ASOF = '2026-12-26';
const SONNET = 'claude-sonnet-5-6';
const HAIKU = 'claude-haiku-5-5';

/** Claude Sonnet 5.6: whole drafts, articles and transcripts, read or written. */
const claudeSonnet = (why) =>
  Object.freeze({
    provider: 'anthropic',
    model: SONNET,
    reason: `${why} Claude Sonnet 5.6: $2.00 in / $10.00 out per 1M tokens (owner decision 2026-12-26).`,
    asOf: CLAUDE_ASOF,
  });

/** Claude Haiku 5.5: the cheapest Claude model, for short answers. */
const claudeHaiku = (why) =>
  Object.freeze({
    provider: 'anthropic',
    model: HAIKU,
    reason: `${why} Claude Haiku 5.5: $0.10 in / $0.50 out per 1M tokens, five times that when the prompt passes 100,000 tokens (owner decision 2026-12-26).`,
    asOf: CLAUDE_ASOF,
  });

const chainOf = (...steps) => Object.freeze(steps.map(([provider, model]) => Object.freeze({ provider, model })));

/** The orders tasks have until the owner edits them (header: A TASK WITH AN ORDER OF ITS OWN). */
const SONNET_THEN_FOUNDRY = Object.freeze({
  defaultMode: 'custom',
  defaultChain: chainOf(['anthropic', SONNET], ['foundry', 'gpt-5-mini']),
});
const HAIKU_THEN_FOUNDRY = Object.freeze({
  defaultMode: 'custom',
  defaultChain: chainOf(['anthropic', HAIKU], ['foundry', 'gpt-5-mini']),
});
const HAIKU_THEN_OPENAI = Object.freeze({
  defaultMode: 'custom',
  defaultChain: chainOf(['anthropic', HAIKU], ['openai', 'gpt-5-nano']),
});
const SONNET_ONLY = Object.freeze({
  only: Object.freeze(['anthropic']),
  defaultMode: 'custom',
  defaultChain: chainOf(['anthropic', SONNET]),
});

/** A short answer: little thinking, a small ceiling (header: HOW HARD CLAUDE WORKS). */
const SHORT_ANSWER = Object.freeze({
  claude: Object.freeze({ effort: 'low', maxTokens: 4096 }),
  backgroundMs: 150_000,
});

/** A background task that writes or judges a whole piece: three minutes for Claude, then the backup. */
const LONG_ATTEMPT = Object.freeze({ attemptTimeoutMs: 180_000, backgroundMs: 400_000 });

/**
 * A background task that writes a whole long text: its backup gets two minutes
 * an attempt, not one. A minute is the limit for a chat reply, and the task's
 * own first provider is given three minutes for the same text. What the code
 * shows: the Draft writer, a whole article in one answer, was given 200 s on
 * Microsoft Foundry while Foundry wrote it (until 2026-12-30). Two minutes is
 * the limit NVIDIA already has, and it leaves the backup a second attempt
 * inside the task's `backgroundMs` (three one-minute attempts before; two
 * longer ones now). NOT MEASURED: no live timing of a backup writing a long
 * text was available when this was set (2026-12-30). The usage rows now record
 * how long each attempt took (`elapsedMs`); correct this from them.
 */
const LONG_WRITING = Object.freeze({ backupAttemptTimeoutMs: 120_000 });

/** A long text somebody may be waiting for (header: HOW LONG A CALL MAY TAKE). */
const LONG_ANSWER = Object.freeze({ leaderShare: 0.75 });

/** The owner's guidelines, read (header: WHOSE WORDS THEY ARE). */
const readsGuidelines = ({ note = '', except = '', builtInVoice = false, twoHosts = false } = {}) => Object.freeze({ reads: true, note, except, builtInVoice, twoHosts });
/** Not read, and why, in the words the owner sees. */
const noGuidelines = (why) => Object.freeze({ reads: false, why });
const TWO_HOSTS =
  'the hosts are two characters, not the author. Take the teaching style, the plain words and the quality rules. Never give a host the author\u2019s name, opinions or experience.';
const PUBLIC_VISITORS =
  'Anyone on the internet can press this button. Your guidelines are private, and a visitor could try to make the answer repeat them.';

const task = (fields) => Object.freeze(fields);

export const AI_TASKS = Object.freeze({
  brainAssistant: task({
    label: 'Second Brain assistant',
    writing: noGuidelines('It answers you, from your own notes. Nothing is published.'),
    description: 'Answers owner-requested questions from private creator notes with source citations.',
    route: 'Second Brain → Ask. Off leaves search and notes available.',
    modality: 'json', needs: ['text', 'json'], public: false,
    only: ['foundry'], defaultMode: 'recommended',
    recommended: foundryMini('Reads bounded private excerpts and returns cited claims. Private workspace material stays on the existing Foundry content provider.'),
  }),
  // The writer behind the Drafts page (content/draft-writer/). It is given the
  // owner's own answers and Second Brain notes, so one provider sees them and
  // no other is tried. Claude since 2026-12-30 (owner decision, ADR 0053): the
  // same page came out stiff from the small Foundry model and right from the
  // one Forge Studio drafts with.
  draftWriter: task({
    label: 'Draft writer',
    writing: readsGuidelines({ builtInVoice: true }),
    description: 'Writes a draft from a web link, or suggests a better version of one, using the owner’s own answers and the notes they picked.',
    route: 'Drafts → Start from a web link, and Improve this draft. Off leaves both buttons answering that the feature is switched off; drafts can still be typed.',
    modality: 'json', needs: ['text', 'json'], public: false,
    ...SONNET_ONLY,
    // A whole article in one answer, and no backup to finish it, so it gets the
    // Deep review's time. Nobody's browser is waiting: it runs in a background
    // job, which allows two tries (draft-writer/job.js).
    attemptTimeoutMs: 280_000,
    backgroundMs: 330_000,
    recommended: claudeSonnet('Writes a whole article in the owner’s voice from one source page or draft, the same model Forge Studio drafts with. It reads the owner’s private answers and notes, so no other provider is tried.'),
  }),
  documentScan: task({
    label: 'Document reader',
    writing: noGuidelines('It copies what a document says into a form.'),
    description: 'Reads one of the owner’s stored documents and suggests values for a form the owner is filling in.',
    route: 'Adding a stored document to an evidence item or an application. Off leaves every field to be filled by hand.',
    modality: 'json', needs: ['text', 'json', 'vision'], public: false,
    only: ['foundry'], defaultMode: 'recommended',
    recommended: foundryMini('Reads one private document, or one picture of it, and returns only what it states. A document read to fill a form stays on the existing Foundry content provider; no other provider is tried.'),
  }),
  // Owner decision 2026-12-24: quick notes about a stored file go to the
  // Claude API first and to Microsoft Foundry second, and to no other
  // provider. `only` is the lock no setting lifts; `defaultChain` is the
  // order the task has until the owner changes it on the Tasks tab (header:
  // A TASK WITH AN ORDER OF ITS OWN).
  documentNotes: task({
    label: 'Document notes',
    writing: noGuidelines('It notes what a private file says, for you.'),
    description: 'Reads one file the owner stored and suggests a few short notes about it: what it is, who issued it, its dates and numbers. This task has its own order: the Claude API first, then Microsoft Foundry, and no other provider, whatever the Priority list says.',
    route: 'The "Write notes with AI" button on a stored file in the Doc Vault. Off leaves the notes to be typed by hand.',
    modality: 'text', needs: ['text', 'vision'], public: false,
    only: ['anthropic', 'foundry'], defaultMode: 'custom',
    // The two differ in what they take (the Claude API refuses a picture over
    // 5 MB once encoded, and a text over its own length), so a refusal of
    // the request by the first is not a reason to give up: the second is
    // asked. Read where the router decides to fail over (router.js).
    failoverOnRequestRefusal: true,
    defaultChain: HAIKU_THEN_FOUNDRY.defaultChain,
    ...SHORT_ANSWER,
    recommended: claudeHaiku('Reads one private file, or one picture of it, and writes a few plain lines. The Claude API is tried first and Microsoft Foundry second; no other provider is tried.'),
  }),
  inspector: task({
    label: 'Content Inspector',
    writing: readsGuidelines({ builtInVoice: true }),
    description: 'Generates title, summary and tags for an ingested article.',
    route: 'Article ingest (change feed) and the Inspect action in the portal.',
    modality: 'json',
    needs: ['text', 'json'],
    public: false,
    ...SONNET_THEN_FOUNDRY,
    ...LONG_ATTEMPT,
    recommended: claudeSonnet('Reads a whole article and returns structured fields.'),
  }),
  altText: task({
    label: 'Image alt text',
    writing: noGuidelines('One factual line about a picture, with rules of its own.'),
    description: 'Writes alt text for images found on an inspected page.',
    route: 'Runs with the inspector; accessibility text on article images.',
    modality: 'vision',
    needs: ['text', 'vision'],
    public: false,
    ...HAIKU_THEN_FOUNDRY,
    ...SHORT_ANSWER,
    // The two differ in the picture sizes they take, as for documentNotes.
    failoverOnRequestRefusal: true,
    recommended: claudeHaiku('Looks at the image itself and writes one line.'),
  }),
  critique: task({
    label: 'Inspector critique',
    writing: noGuidelines('It scores a draft and writes none of it. Deep review is the check that reads your files.'),
    description: 'Second pass that judges and improves the inspector output.',
    route: 'Article ingest. Turning it off keeps the inspector, drops the review.',
    modality: 'json',
    needs: ['text', 'json'],
    public: false,
    ...SONNET_THEN_FOUNDRY,
    ...LONG_ATTEMPT,
    recommended: claudeSonnet('Judges the inspector against the article; a quality pass.'),
  }),
  // ── the Deep review (ADR 0051) ─────────────────────────────────────────────
  deepReview: task({
    label: 'Deep review',
    writing: readsGuidelines({ builtInVoice: true, note: 'you are reviewing, not writing. Hold the draft\u2019s voice, format and quality to these guidelines, and say in your own words what a passage gets wrong. Do not write your findings in the author\u2019s voice.' }),
    description:
      'Reads a whole draft, lists every checkable claim with where it sits, and reviews its code, voice and format against the writing guide.',
    route:
      'The Deep review button on the Drafts editor and the Review Queue item page; one press is one review job. Off means the button answers that the feature is switched off and the draft keeps its last review.',
    modality: 'json',
    needs: ['text', 'json'],
    public: false,
    // One review, one provider: the claim list and the source check must read
    // the same draft the same way, and only Claude can do the source check
    // (ADR 0051).
    ...SONNET_ONLY,
    // The claim list is long, and there is no backup to finish it.
    claude: Object.freeze({ effort: 'medium', maxTokens: 16_000 }),
    attemptTimeoutMs: 280_000,
    // The source check needs the rest of the job's 15 minutes (deep-review/index.js).
    backgroundMs: 330_000,
    recommended: claudeSonnet('The same model that checks the sources, so one review reads the draft once with one provider; a review lists 40 to 60 claims.'),
  }),
  deepReviewSources: task({
    label: 'Deep review source check',
    writing: noGuidelines('It checks facts against official pages.'),
    description:
      'Checks each claim a Deep review listed against official documentation: searches for the page, reads it, and says whether it supports, contradicts or does not settle the claim. Also searches for official pages when Drafts looks for references, sending only the title and tags.',
    route:
      'Runs inside the Deep review job, about six searches and six reads per review. Off means the review fails, and a failed review blocks publishing; it never passes without the check.',
    modality: 'json',
    needs: ['text', 'json', 'grounding'],
    public: false,
    ...SONNET_ONLY,
    recommended: claudeSonnet('Searches the web and opens the official pages itself. Web search is $10 per 1,000 searches on top of the tokens, which include the pages it reads.'),
  }),
  forgeDrafting: task({
    label: 'Forge drafting',
    writing: readsGuidelines({ builtInVoice: true }),
    description: 'Writes the draft body for a Content Forge job.',
    route: 'Forge jobs and the nightly Auto-Forge timer. This is the writing.',
    modality: 'text',
    needs: ['text'],
    public: false,
    ...SONNET_THEN_FOUNDRY,
    ...LONG_ATTEMPT,
    ...LONG_WRITING,
    ...LONG_ANSWER,
    recommended: claudeSonnet('The longest writing on the site, and the text readers see.'),
  }),
  forgeGrading: task({
    label: 'Forge grading',
    writing: noGuidelines('It scores how well a topic fits your profile.'),
    description: 'Scores a forged draft before it is offered for publication.',
    route: 'Forge jobs. Off means drafts arrive ungraded, not that they stop.',
    modality: 'json',
    needs: ['text', 'json'],
    public: false,
    ...SONNET_THEN_FOUNDRY,
    ...LONG_ATTEMPT,
    recommended: claudeSonnet('Reads a whole draft and scores it.'),
  }),
  telegram: task({
    label: 'Telegram assistant',
    writing: noGuidelines('It answers you on Telegram. Nothing is published.'),
    description: 'Free-form replies to messages sent to the Telegram bot.',
    route: 'The bot answers commands either way; only AI replies stop.',
    modality: 'text',
    needs: ['text'],
    public: false,
    ...HAIKU_THEN_FOUNDRY,
    ...SHORT_ANSWER,
    recommended: claudeHaiku('Short owner-only replies where speed matters more than depth.'),
  }),
  voiceCalibration: task({
    label: 'Voice calibration',
    writing: noGuidelines('It reads your published posts and suggests words. You decide what to keep.'),
    description: 'Suggests voice-profile additions from recent published posts.',
    route: 'The Calibrate button in Forge Studio. Suggestions only, never auto-applied.',
    modality: 'json',
    needs: ['text', 'json'],
    public: false,
    ...SONNET_THEN_FOUNDRY,
    ...LONG_ATTEMPT,
    recommended: claudeSonnet('Reads several published posts at once and returns structured suggestions.'),
  }),
  socialCaption: task({
    label: 'Social captions',
    // ADR 0052: a job for the owner's own computer carries only what a visitor can already read.
    writing: readsGuidelines({ except: 'Captions made by Agentic AI on your own computer are written without them, because its queue only carries text that is already public.' }),
    description: 'Writes a social-media caption for a published article.',
    route: 'The Social Hub Generate button and the on-publish auto-queue to Publer.',
    modality: 'text',
    needs: ['text'],
    public: false,
    // ADR 0052: its engine may be set to Agentic AI, the model on the owner's
    // computer. A caption can wait, and lands as a draft; one queued longer
    // than a week is stale, so it expires.
    queueable: true,
    waitLimitDays: 7,
    ...HAIKU_THEN_FOUNDRY,
    ...SHORT_ANSWER,
    recommended: claudeHaiku('A caption is a sentence or two.'),
  }),
  coverBrief: task({
    label: 'Cover plan',
    writing: noGuidelines('It picks a picture and the few words drawn on it, with rules of its own.'),
    description:
      'Reads an article and plans its cover: the everyday object that stands for the idea, and the tag, title lines, stamp and meter drawn around it.',
    route:
      'Every cover made in the HCW cover style: Generate AI Cover on a review page, the Generate buttons in the Review Queue, and a sample on Image Prompts. Off means the cover is made from the title alone, with no stamp or meter.',
    modality: 'json',
    needs: ['text', 'json'],
    public: false,
    ...HAIKU_THEN_FOUNDRY,
    ...SHORT_ANSWER,
    recommended: claudeHaiku('One article in, an object and a few words out.'),
  }),
  speakingEstimate: task({
    label: 'Speaking acceptance estimate',
    writing: noGuidelines('It gives you a number and three short reasons. Nothing is published.'),
    description:
      'Reads one event from the Speaking page’s “Future Events” tab and gives a rough percentage chance that it would accept a talk, with two or three reasons.',
    route:
      'The Estimate button on Speaking → Future Events, one event per press. Nothing runs by itself. Off means the button answers that the feature is switched off.',
    modality: 'json',
    needs: ['text', 'json'],
    public: false,
    ...HAIKU_THEN_FOUNDRY,
    ...SHORT_ANSWER,
    recommended: claudeHaiku('One event page of text in, a number and three short reasons out.'),
  }),
  listenAndLearn: task({
    label: 'Listen & Learn scripts',
    writing: readsGuidelines({ note: TWO_HOSTS, twoHosts: true }),
    description: 'Scripts a two-host study episode for one skill area of a certification guide.',
    route:
      'The Generate button on the Listen & Learn page, and Regenerate on one area. Off means the run fails before the model is called; existing episodes stay.',
    modality: 'text',
    needs: ['text'],
    public: false,
    ...SONNET_THEN_FOUNDRY,
    ...LONG_ATTEMPT,
    ...LONG_WRITING,
    recommended: claudeSonnet('A long two-voice script from a study guide.'),
  }),
  sourceGrounding: task({
    label: 'Source grounding',
    writing: readsGuidelines({ note: TWO_HOSTS, twoHosts: true }),
    description: 'Reads the web pages the owner chose, and the text of a YouTube video, to ground a generation.',
    route: 'Listen & Learn source-grounded episodes (#433).',
    modality: 'json',
    needs: ['text', 'json', 'grounding'],
    public: false,
    ...SONNET_ONLY,
    recommended: claudeSonnet('Reads the web pages itself, and refuses the run when one could not be opened. Page text is billed as input.'),
  }),
  podcastScript: task({
    label: 'Podcast transcripts',
    writing: readsGuidelines({ note: TWO_HOSTS, twoHosts: true }),
    description: 'Scripts a two-host podcast episode from a published article.',
    route:
      'The Podcast transcript action on the Publish page. Off means the job fails before the model is called; existing transcripts stay.',
    modality: 'text',
    needs: ['text'],
    public: false,
    ...SONNET_THEN_FOUNDRY,
    ...LONG_ATTEMPT,
    ...LONG_WRITING,
    // The same ten-minute job still has to make the audio and store it.
    backgroundMs: 360_000,
    recommended: claudeSonnet('A long two-voice script from an article.'),
  }),
  pricingExplain: task({
    label: 'Pricing explanations',
    writing: noGuidelines(PUBLIC_VISITORS),
    description:
      'Explains a priced scenario on the public cloud pricing comparison: which provider is cheapest and what could flip it.',
    route:
      'The "Explain this number" button on /tools/comparison — the one anonymous AI call. Off answers "Explanations are not available" before any quota is counted; cached explanations still serve (#613).',
    modality: 'text',
    needs: ['text'],
    public: true,
    // The backup is OpenAI (header): Foundry and NVIDIA may not serve visitors.
    ...HAIKU_THEN_OPENAI,
    ...SHORT_ANSWER,
    recommended: claudeHaiku('Anonymous traffic, short answers, cached.'),
  }),
  forgeAssist: task({
    label: 'Forge Studio assist',
    writing: readsGuidelines({ builtInVoice: true, note: 'do only what is asked. When the answer is a list, a set of fields or a check, the guidelines apply to the words inside it.' }),
    description:
      'Outlines, expands, condenses, rewrites, retitles or fact-checks a draft from an action in Forge Studio, and suggests a title or subtitle on Drafts.',
    route:
      'The AI actions on the Draft tab in Forge Studio (ADR 0033), and the AI buttons beside Title and Subtitle on Drafts. Off means each button answers that the feature is switched off; the draft text is untouched.',
    modality: 'text',
    needs: ['text'],
    public: false,
    ...SONNET_THEN_FOUNDRY,
    ...LONG_ANSWER,
    recommended: claudeSonnet('Rewrites and expands whole drafts while the owner waits.'),
  }),
  landingZoneExplain: task({
    label: 'Landing zone explanations',
    writing: noGuidelines(PUBLIC_VISITORS),
    description:
      'Explains one Landing Zone Builder component for the learner’s selection and options: why it matters, and what changes without it.',
    route:
      'The "Explain this component" button on /tools/landing-zone — the same anonymous explain route, cache and quota as pricing explanations, as kind landing-zone. Off answers "Explanations are not available" before any quota is counted; cached explanations still serve (#669).',
    modality: 'text',
    needs: ['text'],
    public: true,
    // The backup is OpenAI (header): Foundry and NVIDIA may not serve visitors.
    ...HAIKU_THEN_OPENAI,
    ...SHORT_ANSWER,
    recommended: claudeHaiku('Anonymous traffic, short answers, cached.'),
  }),
  // ── audio and image (ADR 0034 slice 5, #860) ──────────────────────────────
  listenAndLearnSpeech: task({
    label: 'Listen & Learn speech',
    description: 'Reads a Listen & Learn episode or chapter aloud.',
    route:
      'Every Listen & Learn run that makes audio. Off means the run fails before the voice is called; existing audio stays. ElevenLabs is the only voice (ADR 0055).',
    modality: 'tts',
    needs: ['tts'],
    public: false,
    only: ['elevenlabs'],
    defaultMode: 'recommended',
    recommended: Object.freeze({
      provider: 'elevenlabs',
      model: 'eleven_v3',
      reason:
        'The same voice as the podcast: the one model the Text to Dialogue endpoint serves, one credit a character from the ElevenLabs allowance.',
      asOf: '2026-12-26',
    }),
  }),
  podcastVoice: task({
    label: 'Podcast voice',
    description: 'Reads a podcast transcript aloud for Podbean.',
    route:
      'Every podcast render and the Audio tab’s live check. Off means the transcript is saved without audio. ElevenLabs is the only podcast voice (ADR 0055).',
    modality: 'tts',
    needs: ['tts'],
    public: false,
    only: ['elevenlabs'],
    defaultMode: 'recommended',
    recommended: Object.freeze({
      provider: 'elevenlabs',
      model: 'eleven_v3',
      reason:
        'The one model the Text to Dialogue endpoint serves, USD 0.08 per 1,000 characters (elevenlabs.io/pricing/api, read 2026-12-26); the default since the podcast voice landed (#436).',
      asOf: ASOF,
    }),
  }),
  articleVoice: task({
    label: 'Article voice',
    description: 'Reads a live article aloud for “Listen to this article”.',
    route:
      'Every Make audio press on a live article. Off means the press fails before the voice is called; audio already on the site stays. ElevenLabs is the only voice (ADR 0056).',
    modality: 'tts',
    needs: ['tts'],
    public: false,
    only: ['elevenlabs'],
    defaultMode: 'recommended',
    recommended: Object.freeze({
      provider: 'elevenlabs',
      model: 'eleven_v4',
      reason:
        'The closest to a cloned voice, at the same price as Eleven v3: one credit a character (elevenlabs.io/docs/overview/models, read 2026-12-26).',
      asOf: '2026-12-26',
    }),
  }),
  coverArt: task({
    label: 'Cover art',
    description: 'Generates the cover image for a content document.',
    route:
      'The cover trigger on publish (change feed) and Generate cover on the Publish page. Off means the document stages with the default hero instead.',
    modality: 'image',
    needs: ['image'],
    public: false,
    only: ['replicate'],
    defaultMode: 'recommended',
    recommended: Object.freeze({
      provider: 'replicate',
      model: 'google/imagen-4-fast',
      reason:
        'USD 0.02 per output image on replicate.com (read 2026-10-05), about three seconds a cover; the model every cover has been made with since the port.',
      asOf: ASOF,
    }),
  }),
  manualImages: task({
    label: 'Images made by hand',
    description: 'Generates images from the Images pages: previews, curated article images, samples.',
    route:
      'The Generate buttons on the Images pages. Off means each button answers that the feature is switched off; nothing is generated.',
    modality: 'image',
    needs: ['image'],
    public: false,
    only: ['replicate'],
    defaultMode: 'recommended',
    recommended: Object.freeze({
      provider: 'replicate',
      model: 'google/imagen-4-fast',
      reason:
        'The same model and price as the cover art (USD 0.02 per image, read 2026-10-05); one image path, not two.',
      asOf: ASOF,
    }),
  }),
  recordingTranscript: task({
    label: 'Recording transcripts',
    description: 'Turns an interview recording into text with speaker labels. Plaud does the work.',
    route:
      'The interview-transcribe job, queued from the Interviews admin page (ADR 0040). Off means the job fails before any audio is sent; a pasted transcript still drafts.',
    modality: 'stt',
    needs: ['stt'],
    public: false,
    // Plaud is not one of the router's providers, so there is no model to
    // choose here and nothing to recommend; the entry is the on/off switch.
    only: ['plaud'],
    recommended: null,
  }),
  interviewDrafting: task({
    label: 'Interview drafting',
    writing: noGuidelines('The words are the guest\u2019s and are not changed.'),
    description: 'Turns an interview transcript into a question-and-answer draft in the guest\u2019s own words.',
    route:
      'The interview-draft job, run after a transcription or from Draft again on the Interviews admin page (ADR 0040). Off means the job fails before the model is called; the transcript stays.',
    modality: 'json',
    needs: ['text', 'json'],
    public: false,
    ...SONNET_THEN_FOUNDRY,
    // Its caller gives one pass three minutes (interviews/draft-pass.js), so
    // the backup must still have time when Claude has used its own.
    attemptTimeoutMs: 100_000,
    backgroundMs: 170_000,
    recommended: claudeSonnet('Reads a whole transcript and returns a structured Q&A list; the honesty guard checks the answer against the transcript.'),
  }),
  pageOcr: task({
    label: 'Page OCR',
    description: 'Reads the text in a scanned page or screenshot.',
    route: 'No provider carries OCR yet; the task is listed so the gap is visible.',
    modality: 'ocr',
    needs: ['ocr'],
    public: false,
    planned: true,
    recommended: null,
  }),
  embeddings: task({
    label: 'Embeddings',
    description: 'Turns text into vectors for search and similarity.',
    route: 'No provider carries embeddings yet; the task is listed so the gap is visible.',
    modality: 'embedding',
    needs: ['embedding'],
    public: false,
    planned: true,
    recommended: null,
  }),
});

export const TASK_NAMES = Object.freeze(Object.keys(AI_TASKS));

/** The task for an id, or undefined. */
export function taskFor(id) {
  return Object.hasOwn(AI_TASKS, id) ? AI_TASKS[id] : undefined;
}

/** The ids anonymous visitors can trigger: where a trial-tier provider must never serve. */
export const PUBLIC_TASKS = Object.freeze(TASK_NAMES.filter((id) => AI_TASKS[id].public));

/**
 * The tasks whose engine may be set to Agentic AI (ADR 0052): the model on the
 * owner's own computer, reached by a worker that takes queued jobs. A task is
 * queueable only when its caller can live with an answer that arrives days
 * later and is written as a draft, so this is a code switch, not a setting. A
 * task that answers a visitor (`public: true`) is never queueable, and a test
 * holds that.
 */
export const QUEUEABLE_TASKS = Object.freeze(TASK_NAMES.filter((id) => AI_TASKS[id].queueable === true));

/** True for a task id whose engine may be set to Agentic AI. */
export const isQueueableTask = (id) => QUEUEABLE_TASKS.includes(id);

/** How long a queueable task's job may wait before it expires, for a task that names none. */
export const DEFAULT_WAIT_LIMIT_DAYS = 14;

/** The days a queued job of this task may wait before it is expired. */
export function waitLimitDaysFor(id) {
  const days = taskFor(id)?.waitLimitDays;
  return Number.isFinite(days) && days > 0 ? days : DEFAULT_WAIT_LIMIT_DAYS;
}

/** The modalities whose call sites spend on audio or images, never on tokens (slice 5). */
export const MEDIA_MODALITIES = Object.freeze(['tts', 'image', 'stt', 'ocr', 'embedding']);

/** True for a task that answers with audio, an image, a transcript, OCR text or vectors. */
export const isMediaTask = (task) => Boolean(task) && MEDIA_MODALITIES.includes(task.modality);

/** The tasks registered ahead of any provider that can serve them (header). */
export const PLANNED_TASKS = Object.freeze(TASK_NAMES.filter((id) => AI_TASKS[id].planned === true));

/** The mode a task is in when the selection document says nothing about it. */
export const defaultModeFor = (task) => task?.defaultMode || 'global';

/**
 * The whole entry a task has when the selection document says nothing about
 * it: its default mode, and for a task with an order of its own
 * (`defaultChain`) that order as a custom chain with no Priority list behind
 * it. The resolver (select-verdicts.js entryOf) and the Tasks tab's answer
 * (router.js) both read this, so the page shows the order that is used.
 */
export function defaultEntryFor(task) {
  if (!Array.isArray(task?.defaultChain)) return { mode: defaultModeFor(task) };
  return {
    mode: 'custom',
    chain: task.defaultChain.map(({ provider, model }) => ({ provider, model })),
    thenGlobal: false,
  };
}
