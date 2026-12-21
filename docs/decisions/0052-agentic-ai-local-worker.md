# ADR 0052: Agentic AI, a model on the owner's computer reached by a pull worker

**Status:** Proposed (owner asked for it on [#2264](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2264)
on 2026-12-21; design only, not authorised for building until an outside review and the owner's approval)
**Decision date:** 2026-12-21
**Owners:** Saul Patino (workload and architecture owner)

The exact shapes of a job, a claim and a result, and every route and answer, are in the companion
[job contract](../architecture/agentic-ai-job-contract.md). This record says what was chosen and why; the
contract says what the code must do, line by line.

## Context

The site's AI Engine (the admin page that decides which AI model answers each kind of request) knows two kinds
of provider today, both in
[`provider-order.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/ai/provider-order.js):

- **Chat providers** (Gemini, OpenAI, Anthropic, NVIDIA, Foundry). They sit in the Priority list, and the router
  (the code that sends a request to a provider, [`router.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/ai/router.js))
  tries them one after another while the caller waits: if the first fails or is slow, the next one answers.
- **Media providers** (ElevenLabs for speech, Replicate for images). They never answer a chat request and are not
  in the Priority list.

Which provider and model serve each task (social captions, Forge drafting and so on, listed in
[`tasks.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/ai/tasks.js)) is
worked out by one function, the resolver
([`select.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/ai/select.js),
[ADR 0034](0034-ai-model-selection.md)).

The owner now runs a model on a computer of their own. It is served by
[Unsloth](https://unsloth.ai/docs/basics/api), which offers an OpenAI-compatible API (it accepts the same
`/v1/chat/completions` request the OpenAI tools send) on the worker's computer itself, protected by an API key Unsloth
generates. The owner wants it on the site as a provider called **Agentic AI**, for work that does not need an
answer while someone waits.

Three facts make this different from every provider so far:

1. **The site cannot reach the worker's computer.** The site runs in Azure. That computer sits behind an ordinary router,
   with no public address and no open port, and the owner does not want one opened. So the worker's computer has to
   reach out to the site, not the other way round.
2. **The worker's computer is often off.** It may be asleep, offline or shut down. A request sent to it may wait hours.
3. **The router assumes a fast answer or a fast failure.** Its whole design is "if this provider does not answer,
   try the next". The owner's rule for this service is the opposite: **no silent cloud fallback**. A job meant for
   the local worker waits for the local worker.

Two smaller facts matter for the design:

- The site already has a background job system ([`job-model.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/job-model.js),
  the `jobs` Cosmos container and the `platform-jobs` queue). But its jobs are run by the site itself, and its
  sweeper (a timer that tidies up stuck jobs, `jobs-sweeper.js`) puts any job that has waited too long back on the
  queue for the site to run. A job waiting for the worker's computer would be picked up by the site, which has no local model to
  run it on.
- The site already has machine sign-in keys for agents (Koda and the others, [ADR 0037](0037-agent-content-api.md),
  [`keys.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/agent-content/keys.js)):
  a random secret shown once, kept only as a SHA-256 hash (a one-way fingerprint), checked in constant time and
  revoked by deleting the hash. That pattern is sound and is reused here, but agent keys open content routes, and a
  local worker needs far less.

## Purpose and decision drivers

- **Nothing new listens on the worker's computer.** No inbound connection, no open port, no tunnel. It works on any network that allows outbound HTTPS (Security).
- **No silent fallback, and always a label.** A job meant for Agentic AI is answered by Agentic AI or by no one,
  and every result says which engine made it, on the screen and in the stored record (Operational excellence).
- **Drafts only.** What comes back is a draft a person reviews. This service never publishes, schedules, posts or
  deletes, matching the site's standing content rules.
- **A stolen worker token reaches almost nothing.** It can take the next job and hand back an answer. It cannot
  read content, drafts, settings or another job (Security).
- **A sleeping worker computer never strands a job.** A job claimed and then abandoned goes back to the queue by itself
  (Reliability).
- **No secret in this repository or in any issue or pull request.** The Unsloth API key never leaves the worker's computer;
  the worker token lives only on the worker's computer and, as a hash, on the site.
- **No new standing cost.** Polling from one worker computer must cost pennies, not a new Azure service (Cost optimisation,
  [ADR 0015](0015-cost-governance.md)).

## Decision

### 1. Agentic AI is a third kind of provider: a queued provider

The provider id is `agentic`. Its name on the admin pages is **Agentic AI**, and its label on a result is
**Agentic AI (local)**.

It is a new kind, a **queued provider**, beside the chat and media providers:

- It is in a new list, `QUEUED_PROVIDERS = ['agentic']`, in `provider-order.js`.
- It is **not** in `DEFAULT_PROVIDER_ORDER` (the Priority list), **not** in `KNOWN_PROVIDERS` (the providers a
  task's custom chain may name), and the resolver **never** returns it. So the router cannot reach it, and no
  failover can move a request onto it or off it.
- Its capabilities in `PROVIDER_CAPABILITIES` are `['text', 'json']`. No vision, no grounding (web search), and
  no tools in this first version (section 9).

**How a task chooses it.** Each task gains an **engine** setting, `cloud` (the default, everything works as
today) or `agentic`. It is stored with the task in the selection document (`admin_settings/ai-routing`) and set
by the per-task engine picker on the Agentic AI card (T3 of #2264).

- A task may choose `agentic` only if `tasks.js` marks it `queueable: true`. That is a code switch, not a
  setting: a task is queueable only when its caller can live with an answer that arrives hours later and is
  written as a draft.
- A task with `public: true` (one that answers a visitor) is never queueable, enforced by a test, the same way
  [ADR 0034](0034-ai-model-selection.md) locks trial-tier providers away from public tasks.
- The first and only queueable task in this design is `socialCaption` (section 8).

**What a caller does.** A caller whose task's engine is `agentic` does not call the router. It **enqueues an
Agentic AI job** and tells the person "queued for Agentic AI". If the worker's computer never answers, nothing else does
either. A person can still choose to run the same request on a cloud model, by pressing that feature's ordinary
cloud button; that is a new, separate request the person chose, never something the site does on its own.

### 2. Jobs live in their own Cosmos container

A new Cosmos DB container, **`agentic_jobs`**, partition key `/id`, added to
[`infra/cosmos-containers.json`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/infra/cosmos-containers.json)
in T2 (a Terraform change, so a plan is read before it merges and the owner runs the apply).

Not the existing `jobs` container, because its sweeper would hand a waiting job to the site (see Context). Not a
Storage queue, because the worker's computer would then need Azure credentials of its own (section 6, Alternatives).

A worker's status (when it was last seen, which model it has loaded, its last job) is one document per worker in
`admin_config`, beside its token hash (section 5).

### 3. Job states

```text
            enqueue                claim                 result: succeeded
  (none) ──────────▶ queued ──────────────▶ claimed ─────────────────────▶ succeeded
                       ▲  │                   │  │
                       │  │ cancel            │  │ result: failed
          lease lapses │  ▼                   │  └──────────────────────▶ failed
       (attempts < 3)  │ cancelled            │
                       └──────────────────────┘ lease lapses on the 3rd attempt ──▶ failed
  queued for longer than the wait limit ──▶ expired
```

- **queued:** waiting for a worker. A worker computer that is off simply means jobs stay here.
- **claimed:** one worker holds it under a **lease** (section 4).
- **succeeded / failed / cancelled / expired:** finished; nothing changes them again.
- **expired:** a job left queued past the **wait limit** (default 14 days, an open question below) is closed so it
  does not hang about forever. Expiry is not a fallback: nothing reruns it on a cloud model. The card shows it, and
  a person may start it again.
- Finished jobs are kept 30 days and then removed by Cosmos's time-to-live (the container deletes a document after
  a set time by itself). The draft the job produced is a separate record and is kept as any draft is.

### 4. Claim, lease and heartbeat: how the worker's computer takes a job

The worker talks to four routes under `/api/agentic/v1/`, all over ordinary outbound HTTPS. The
full request and answer shapes are in the [job contract](../architecture/agentic-ai-job-contract.md).

| Route | What it does |
| --- | --- |
| `POST /claim` | "Give me the next job." Returns the oldest queued job and a lease, or `204 No Content` when there is none. It also records that the worker is alive and which model it has loaded. |
| `POST /jobs/{id}/heartbeat` | "I am still working on it." Extends the lease. |
| `POST /jobs/{id}/result` | "Here is the answer" (or "this failed, and why"). |
| `POST /jobs/{id}/release` | "I am giving this back" (the worker is shutting down). The job returns to the queue at once. |

**One job at a time per worker.** A worker that already holds a live lease and calls `/claim` gets the same job
and lease back, not a second one. So a worker that crashed and restarted picks up where it was.

**The lease.** A claim gives the worker the job for **5 minutes** (`leaseUntil`), with a `leaseId`, a random
value that names this one claim. While it works, the worker sends a heartbeat every **60 seconds**, and each one
moves `leaseUntil` to 5 minutes from then. A job may stay claimed for at most **30 minutes** in total; after that,
heartbeats are refused and the lease runs out.

**A lease that runs out** (the worker's computer went to sleep mid-job, lost its network, or crashed) puts the job back to
`queued` with `attempts` one higher. It happens when the next `/claim` from any worker looks at the queue, and on
a 15-minute timer, so it does not depend on the worker's computer waking up. After the **third** lapsed lease the job is
`failed` with reason `lease-expired`, so one job that always crashes the model cannot block the queue forever.

**Every change to a job is a conditional write.** The site reads the job, then writes it only if no one changed it
in between, using Cosmos DB's ETag check (`ifMatch`, the site's existing helper; Microsoft explains it on
[optimistic concurrency control](https://learn.microsoft.com/en-us/azure/cosmos-db/database-transactions-optimistic-concurrency)).
If two claims race for the same job, one wins and the other gets `412` from Cosmos and moves to the next job. So a
job is never held by two workers.

**A result from a lost lease is refused.** The result must carry the `leaseId` of the current claim. If the lease
ran out and the job was claimed again, the old worker's result gets `409 Conflict` and is thrown away; the
worker logs it and moves on.

**A result sent twice is stored once.** The worker gives every result a `resultId` it makes up once and keeps
(a random UUID). Sending the same `resultId` again, because the first answer was lost on the network, returns the
same `200` and changes nothing. A different `resultId` for a job that is already finished gets `409`.

**Polling.** When there is no job, the worker asks again after **30 seconds**, stretching to **2 minutes** after
ten empty answers in a row, and back to 30 seconds after a job. That is at most about 2,900 empty claims a day.
An empty claim is one small Cosmos query plus, at most once a minute, one write to the worker's status document.
At Cosmos DB serverless prices that is cents a month; this is an estimate from the design, not a figure read from
a bill, and T5 checks it against the [Cost page](https://hybridcloudworks.com/admin/cost) after the first month.

### 5. The worker token

- **Made on the Agentic AI card** by a `super_admin` (the site's highest admin role, the same role that makes
  agent keys). The card shows it **once**; the site keeps only its SHA-256 hash, in one `admin_config` document per
  worker (`agentic-worker-<workerId>`). A lost token is replaced, not recovered.
- **Format:** the prefix `hcwaw_` followed by 32 random bytes in base64url. The prefix lets a secret scanner (a
  tool that looks for leaked keys in code, such as GitHub's) recognise it, and lets a person see at a glance what
  it is.
- **Sent** in the `Authorization: Bearer` header over HTTPS. Checked with the same constant-time hash comparison
  as agent keys (`timingSafeEqual`), with no cache in front, so deleting the hash revokes it on the next request.
- **Reaches only the four worker routes.** It is a separate kind of credential from the agent keys in
  [`agent-keys.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/agent-content/agent-keys.js):
  it is not a row there, has no switches and opens no content, Drafts or settings route. Every other route refuses
  it with `401`.
- **Sees only what it claimed.** A worker reads a job's payload only through a claim it holds. It cannot list
  jobs, read another job, or read a finished one.
- **Its own rate limit:** 30 requests a minute per token, answered with `429` and `Retry-After` beyond that.
- **Lifetime:** 180 days, renewed by hand. It gets a row in the credential register
  ([`register.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/credentials/register.js))
  with `renewal: "hand"`, so the reminders sheet warns before it runs out. The implementation pull request goes
  down the full credential checklist in
  [`.claude/CLAUDE.md`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.claude/CLAUDE.md) ("A new
  credential arrives with its register row, its test and its reminder") and records each place as a table.
  Where the value is kept is decided here: **on the worker's computer only**, in the operating system's protected credential store. It is not a Key Vault secret, because the site's own code never needs the value, only its
  hash; putting a copy in Key Vault would make an orphan.
- **Each token names one worker.** One worker computer, one token. A second machine later gets its own token and its own
  status document, and can be revoked on its own.

**The Unsloth API key never reaches the site.** It stays on the worker's computer, read by the worker from the operating system's protected
credential store or an environment variable, and is sent only to the local model. Nothing about it is stored, logged or
shown by the site.

### 6. What the worker is allowed to do on its computer

- **The local model address must be the worker's computer itself.** The worker refuses to start unless the base URL's host is
  `localhost`, `127.0.0.1` or `::1`. Unsloth can be set to listen on the whole local network
  ([Unsloth's API page](https://unsloth.ai/docs/basics/api) describes binding to `0.0.0.0`); this design does not
  use that, and the worker's check makes the mistake loud instead of silent.
- **It sends no tools.** Unsloth's API offers server-side tools such as web search and code execution. The worker's
  request names none, so a job's text cannot make the worker's computer search the web or run code (section 9).
- **It talks to two places only:** the site's address (fixed in its config) and the local model.
- **The job's text is data, not instructions.** The site builds the whole prompt (section 7) and fences any text
  that came from content, using the site's existing prompt fence
  ([`prompt-fence.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/ai/prompt-fence.js)).
  The worker adds nothing to it and decides nothing about where the answer goes.

### 7. The job: the site decides everything, the worker only runs it

A job carries a ready-to-send chat request: the `messages` list, `maxTokens` and `temperature`. The prompt is built
on the site by the same code the cloud path uses (for captions, `buildCaptionPrompt` in
[`social-caption.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/social-caption.js)),
so the two engines are given the same request and differ only in the model. The worker is a generic runner and
needs no change when a new queueable task is added.

**Where the answer goes is decided at enqueue time and kept on the job** (`target`), never sent by the worker. The
result route ignores any target in the worker's body. A worker therefore cannot make a result land on a record the
site did not choose.

**The answer is checked before it is stored.** It is plain text (or JSON for a `json` task), cut to the task's
limit (900 characters for a caption, `CAPTION_MAX_CHARS`), and refused if empty. Payloads are limited to 32 KiB and
results to 16 KiB.

### 8. Labelling and drafts only

**Every Agentic AI result is labelled** with one field, `aiEngine`, written on the draft it creates:

```json
{
  "aiEngine": {
    "id": "agentic",
    "label": "Agentic AI (local)",
    "model": "example-local-model",
    "workerId": "wkr-example",
    "jobId": "00000000-0000-0000-0000-000000000001",
    "completedAt": "2026-12-21T08:00:00Z"
  }
}
```

- `label` comes from one table in code (`ENGINE_LABELS`), never typed on a page, so every screen shows the same
  words. `model` is the name the worker reported, shown as reported and never trusted for anything else.
- The admin screens show it as a chip on the draft. A result made by a cloud model for the same task gets the same
  field with `id: "cloud"` and its provider's name (for example "Cloud AI (Foundry)"), so a chip is always there
  and its absence never has to be read as "cloud".
- AI usage rows record the call with `provider: 'agentic'` and a cost of zero, so the AI Engine's usage table shows
  how much work went to the worker's computer.
- `aiEngine` is a protected field: no later save may change it, the same way `originRef` is protected.

**Drafts only.** The result route can create exactly one kind of record per task, and for captions that is a
`social_posts` document with `status: 'draft'` and `syncOrigin: 'system'` (so the Social Hub's change-feed handler
does not push it to Publer, the social scheduling service the site uses). It never calls Publer, never schedules,
never publishes and never deletes. A second result for the same job finds the draft it already made (the draft's
id is worked out from the job id) and changes nothing.

**A difference from today's caption path, on purpose.** Today, when a blog post goes live and auto-posting is
switched on, the caption trigger
([`social-caption-trigger.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/triggers/social-caption-trigger.js))
writes a cloud caption and **schedules** it in Publer an hour later. Under the Agentic AI engine the same trigger
enqueues a job instead, and the caption lands as a **draft only**, never scheduled, because this service makes
drafts only. The owner then schedules it from the Social Hub. This is a deliberate difference, not an oversight,
and the card says so beside the engine picker.

### 9. The name says "agentic"; version one runs one request at a time

"Agentic" usually means a model that plans and uses tools over several steps. Version one of this service does
not: each job is one chat request and one answer, with no tools. That is the smallest thing that proves the pull
worker, the lease and the label. Giving the local model tools (web search, reading files, running code) changes
what a job can reach and what a stolen token could cause, so it needs its own ADR. The name is the owner's, and it
is kept.

### 10. The Agentic AI card (T3), and the Health page

The card on the AI Engine page shows, from the worker's status document and a count of the queue:

- **Last seen** (from the newest claim), the **model loaded** and the **worker version**.
- **Queue depth** (queued jobs) and the age of the oldest one.
- **Last job** (its task, its result and when).
- The **engine picker** for each queueable task (section 1), and the token's **Make, Replace and Revoke** buttons.

A worker computer that is off is the normal state, so the light is **grey ("asleep")**, not red. It turns **amber** when
the oldest queued job has waited more than 24 hours, and the [Health page](https://hybridcloudworks.com/admin/health)
shows the same light. No Telegram alert is sent in version one: a worker computer that is off is not an incident.

## Consequences and accepted risks

- **Work for the worker's computer can wait a long time.** That is the point, and the card shows the queue's age. The owner
  accepted it in #2264.
- **A new Cosmos container and four new public routes.** The routes are reachable from the internet like every
  other API route; what protects them is the token, its rate limit and how little it can reach.
- **The site runs a model it does not control.** The local model may be weaker than a cloud one, and its name is
  reported by the worker's computer. Every answer is a draft a person reads, and every draft is labelled, so a weak answer
  costs a rewrite, not a published mistake.
- **A stolen worker token** lets the thief take queued jobs (reading their prompts, which hold the title and summary
  of a post that is already live) and hand back false drafts, labelled Agentic AI. Accepted, because the prompts
  are built from published content and the drafts are reviewed; the token is revoked from the card in one click.
  A queueable task whose prompt would carry unpublished or private text needs this risk looked at again.
- **One more credential to renew by hand,** every 180 days, with a reminder.
- **Polling costs a little,** in Function calls and Cosmos requests, even when nothing is queued (section 4).

## Alternatives considered

- **Open a tunnel to the worker's computer** (for example a Cloudflare Tunnel in front of the local API) and add it to the
  router like any provider. Rejected: it publishes the model's address to the internet, which the owner ruled out;
  the router would wait on a sleeping worker computer and then fail over to a cloud model, which the owner also ruled out.
- **Let the worker's computer read an Azure Storage queue or Service Bus directly.** Rejected: the worker's computer would need an Azure
  identity or a shared access key, a far wider credential than a token for four routes, and the site would lose
  the one place where the claim rules are checked.
- **Reuse the platform `jobs` container and queue.** Rejected: its sweeper would hand waiting jobs to the site,
  and its statuses mean "the site is running this".
- **Reuse an agent key** (add the worker's computer as a row in `AGENT_KEYS`). Rejected: agent keys open content routes; a
  worker needs none of them, and a separate kind of token keeps it that way by construction.
- **Push jobs to the worker's computer** (WebSockets or Azure SignalR). Rejected for version one: a new service to run and
  pay for, and a held-open connection that an unreliable network breaks. Polling every 30 seconds is fast enough for work
  that is allowed to wait hours.
- **Put Agentic AI in the Priority list with a cloud fallback.** Rejected by the owner's rule in #2264.

## Validation and revisit triggers

Validated by the contract tests in T6, against a fake worker: a claim, a second claim that returns the same job, a
race between two claims, a lease that lapses and goes back to the queue, a third lapse that fails the job, a result
from a lost lease refused, a result sent twice stored once, a revoked token refused, a token on any other route
refused, and a public task that cannot be set to `agentic`. T5 proves it end to end on social captions, including
the worker's computer being off while the job waits.

Revisit when any of these happens:

- the owner wants a cloud fallback, or a different wait limit;
- a second worker machine is added (this design allows it, but the card and the queue order were built for one);
- a queueable task would send unpublished or private text to the worker's computer;
- the local model is given tools (a new ADR, section 9);
- polling costs more than a dollar a month on the Cost page.

## Open questions for the owner

Each has a recommendation, which stands unless the owner says otherwise on #2264.

1. **The first proof feature.** Recommended: social captions, as #2264 proposes.
2. **The wait limit** before a queued job is `expired`. Recommended: 14 days, long enough for a trip.
3. **Auto-posting under Agentic AI** (section 8). Recommended: the on-publish trigger enqueues a job and the caption
   lands as a draft only, never scheduled.

## Related decisions and references

- [Job contract](../architecture/agentic-ai-job-contract.md), the companion to this record.
- [ADR 0012](0012-asynchronous-workflows.md): queues and idempotent workers for side effects.
- [ADR 0034](0034-ai-model-selection.md): the resolver, the task registry and the policy locks this builds on.
- [ADR 0037](0037-agent-content-api.md): the hashed, shown-once key pattern reused for the worker token.
- [ADR 0015](0015-cost-governance.md): the cost ceiling.
- [Issue #2264](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2264): the owner's request, tasks T1 to T6.
- Microsoft Learn: [Database transactions and optimistic concurrency control in Azure Cosmos DB](https://learn.microsoft.com/en-us/azure/cosmos-db/database-transactions-optimistic-concurrency).
- Unsloth: [API](https://unsloth.ai/docs/basics/api) (the OpenAI-compatible routes, the API key and the network
  binding).
