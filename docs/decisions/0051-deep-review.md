# ADR 0051: Deep review of a draft, as one press and a publish gate

**Status:** Proposed (owner asked for it on 2026-12-20; accepted when the pull request merges)
**Decision date:** 2026-12-20
**Owners:** Saul Patino (workload and architecture owner)

## Context

Before this change a draft met two checks before it could go live.

1. **The readiness score** ([`content-quality.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/cms/content-quality.js)).
   It counts words, headings and content blocks, and looks for banned phrases and
   placeholder text. It passes at 82. It is a good floor and it stays.
2. **The "critique"** ([`critique.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/content/critique.js)). One call to a small
   model that rates how generic the post sounds. It reads only the first 12,000
   characters, returns at most five tips, opens no source, checks no fact and tests
   no code. When the call fails it answers "pass" (it "fails open"). It runs only
   when an article is imported from a feed; a draft written on the Drafts page never
   gets it. Its score still counted in the publish gate for the drafts that had one.

On 2026-12-19 the owner had a read-only reviewer agent review the budgets post the
way an independent technical editor would: 43 claims listed, each checked against
the Microsoft Learn page that settles it, the code read line by line, the voice and
format held to the writing guide, every finding located, one verdict. It found two
errors the readiness score and the critique could never find (how often an alert
fires, and which role the Event Grid connection needs). The owner asked on
2026-12-20 for that review behind one button on any draft, and said the existing
AI review was useless.

## Purpose and decision drivers

- **Catch wrong facts before they are published.** A post on this site teaches;
  a wrong number or flag is the costliest mistake it can make.
- **A failure must never read as a pass.** The critique did exactly that.
- **The owner decides when a draft needs a review** (it costs money and minutes),
  but once asked, its verdict holds.
- **Evidence over memory.** A model's recollection of a product is not evidence;
  a documentation page read for this review is.
- Well-Architected: reliability of the content (operational excellence), cost
  that is visible per run (cost optimisation), no new secret (security).

## Decision

### 1. One press, one job

A **Deep review** card on the Drafts editor and on the Review Queue item page
(blog board) queues the `deep-review` platform job
([`deep-review-jobs.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/functions/deep-review-jobs.js), role
`editor`, 15 minute timeout) through the existing `enqueueJob` route. The page polls
it with `lib/jobs.js` (frontend). The button waits for a save, because the review
reads the stored draft.

### 2. What one review does ([`lib/content/deep-review/`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/tree/main/functions/src/lib/content/deep-review))

| Pass | How | Model |
|---|---|---|
| Rule checks (`checks.js`) | No model. Secrets by their published shapes (blocking, never repeated in the finding), real-looking GUIDs, long dashes, the closing `## TL;DR :)`, JSON blocks that do not parse, Mermaid blocks with no diagram type, an unclosed code fence, and the readiness rubric's own issues (a placeholder blocks). | none |
| Claim list (`claims.js`) | Every checkable statement, quoted from the draft, with its kind (fact, number, command, code, opinion) and a search query. At most 60. | task `deepReview` |
| Editorial read (`editorial.js`) | Code, consistency, voice, format and integrity, against the owner's writing guide ([`writing-guide.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/agent-content/writing-guide.js), the same text agents get). It is told not to judge facts. Only a high finding may block. | task `deepReview` |
| Source check (`sources.js`) | Claims in batches of eight, three batches at a time. **Find:** Google Search grounding returns the official page for each claim. **Read:** those pages and the draft's own official links (at most 20) are read with the URL context tool, and each claim is supported, contradicted or not settled. | task `deepReviewSources` |

Every quote is located in the draft by code (`location.js`), as "Section “Alerts”,
paragraph 2", never by the model counting.

**The evidence rule.** A claim counts as verified or incorrect only when the page
the answer cites was reported **read** by the URL context tool in that same call,
and is on an official documentation host (`OFFICIAL_HOSTS`: Microsoft Learn, AWS
docs, Google Cloud, HashiCorp, GitHub Docs and the like, all written by the vendor).
github.com, community forums and package registries are left out on purpose:
anyone can publish there, so a draft could link its own page and "verify" itself.
Anything else becomes "unverified", with the reason. A pass whose answer is not
the shape it was asked for (no list of claims, no findings list, a source answer
that answers none of its claims, or no claim at all in a draft of 150 words or
more) is retried where it is a source call and otherwise fails the review; it
never turns into an empty, passing review. This needed one router addition,
[`generateResearchedJson`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/ai/router-grounded.js): the
grounded call from #433 with Google Search allowed and with the list of pages read
returned, instead of failing when one page cannot be read.

### 3. The verdict ([`verdict.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/content/deep-review/verdict.js))

- **CHANGES_REQUIRED** when any finding blocks: a claim the documentation
  contradicts, a secret, a placeholder, or a high editorial finding marked blocking.
- **SIGN_OFF_WITH_FIXES** when nothing blocks but something should be fixed.
- **SIGN_OFF** when only notes are left.

Unverified claims do not block (documentation is sometimes silent), but each is
listed with why, and when more than a quarter of the factual claims are
unverified a medium finding says the review checked less than it seems.

### 4. Where it is kept, and the gate

The review is stored on the content document as `deepReview`, with a fingerprint
of the text it read (`contentHash`). Its one writer is the job; the field is
protected in `content-update-validation.js` and dropped by `content-create.js`,
so no save or create can plant or change a verdict, and it is stripped from
published snapshots. A `running` review with a start time in the future is read
as failed, so a planted one cannot hold a draft forever.

The publish pipeline ([`publish-pipeline.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/cms/publish-pipeline.js))
refuses a publish when the draft's review **asked for changes, failed, or is still
running** (a run older than 20 minutes is read as failed). No bypass flag reaches
past it: the way through is to fix the draft and run the review again. A draft
with no review is not stopped. The agent keys' `check_readiness` and publish go
through the same rule ([`publishing.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/agent-content/publishing.js)).

The critique no longer counts in the readiness score at publish or in
`check_readiness`; the Deep review is the AI judgement now. The critique still runs
inside feed import, where it asks the importer for one rewrite of a weak summary.

### 5. Model and cost

Both tasks use **Gemini 3.6 Flash** ($1.50 in, $7.50 out per million tokens in the
site's cost table). The claim and editorial pass is `only: ['gemini']`, so one
review reads the draft with one provider and never waits on the trial tier; the
source check is Gemini by construction, because only Gemini can search and read
pages here. Expected per review: about 250,000 tokens (most of it the pages read),
roughly **$0.40 to $0.70** in tokens, plus 100 to 150 Google Search queries, which
Google bills at $14 per 1,000 after 5,000 free a month
([Grounding with Google Search, pricing](https://aistudio.google.com/docs/google-search),
read 2026-12-20). The card shows the token cost of each run; the AI Engine usage
page records the tokens; neither counts search queries.

No new secret: it uses the existing `GEMINI-API-KEY`.

## Consequences and accepted risks

- A review takes two to four minutes and money, so it runs only when pressed.
- Gemini down or switched off means the review fails, and a failed review blocks
  publishing. That is deliberate; the owner reruns it later.
- A model can still misjudge a page it read. The evidence rule removes the worst
  case (a citation of a page nobody opened), not every misreading. Findings carry
  their source so the owner can check in one click.
- Writing the review changes the draft's version. A page holding the older
  version that then saves meets the existing conflict banner, which keeps the
  typed text. The Drafts page reopens the draft after a review when it has no
  unsaved edits, so this only happens when the owner edits during a review.
- The search queries are not on the AI Engine usage page.

## Alternatives considered

- **Make the critique better.** One call cannot open sources; the shape was wrong.
- **Search only, no reading.** Search snippets are short and a citation can be a
  redirect; reading the page and checking it was read is what makes "verified"
  mean something.
- **Run the review automatically on Send to review.** Costs money on every move,
  including drafts the owner is not ready to judge. Left to the button.
- **Block publishing when there is no review.** Would stop every feed import and
  every older draft. Not chosen; the owner can ask for it.
- **Claude as the reviewer.** The Anthropic provider is switched off on the AI
  Engine page, and the source check has to be Gemini anyway. A later change can
  move the claim and editorial pass; it is one line in `tasks.js`.

## Validation and revisit triggers

- Unit tests for every pass, the evidence rule, the verdict, the job, the gate,
  the router call and the card.
- Revisit when Google changes Interactions tool names or pricing, when the review
  verdict and the owner disagree often (a sign the editorial prompt needs work),
  or when the owner wants an unreviewed draft blocked.

## Related decisions and references

- ADR 0034 (AI model selection, task registry); #433 (source grounding, the
  Interactions API contract in `router.js`); ADR 0050 (agent publish goes through
  `processPublishContent`).
- [URL context](https://ai.google.dev/gemini-api/docs/url-context) and
  [Grounding with Google Search](https://aistudio.google.com/docs/google-search).
- [Structured outputs with tools](https://aistudio.google.com/docs/structured-output)
  (read 2026-12-20): JSON answers combined with Google Search and URL context are
  a preview feature for Gemini 3 and 4 models, which Gemini 3.6 Flash is.
