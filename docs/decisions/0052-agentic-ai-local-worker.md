# ADR 0052: Agentic AI, a model on the owner's computer reached by a pull worker

**Status:** Accepted (owner asked for the build on 2026-12-21)

**Issue:** [#2264](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2264)

**Decision date:** 2026-12-21

**Owners:** Workload owner and architecture owner

**Built so far.** The server half (#2269) and the `agentic_jobs` container are in place. The worker program is the [`agentic-worker/`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/tree/main/agentic-worker) folder, with its [runbook](../runbooks/agentic-ai-worker.md). The website half adds
the card's box on the Agentic AI card in
[Integrations, Services, Gen AI](https://hybridcloudworks.com/admin/integrations?tab=services&group=gen-ai) rather
than on the AI Engine page, so it sits with the other AI services: status, the engine picker, the worker token and
the queue. Social Hub Compose queues a caption under Agentic AI, shows the job's state and the worker's drafts,
and offers Run on cloud once. A worker draft lists on Compose whichever engine is chosen, with Use this caption
and Dismiss, and once a post is scheduled from it the draft is removed, so it stops showing as ready. Three places differ from this record, on purpose:

- **The Decision Center** names an Agentic AI caption draft "Ready to schedule" inside the existing `social`
  source, which already listed every social draft; a second source would have listed the same draft twice. It
  links to Compose for the draft's page, where the draft is shown even while captions are on Cloud AI, so no new
  link parameter was needed.
- **The Overview tab** shows the card as listed, like the other cards whose box has no Test button; the grey,
  green or amber light is on the card's box and on the Health page.
- **The Health page** probe records its result only after the server deploy that carries this change; before it,
  the light still shows and nothing is saved.

The exact shapes of a job, a claim and a result, and every route and answer, are in the companion
[job contract](../architecture/agentic-ai-job-contract.md). This record says what was chosen and why; the
contract says what the code must do, line by line.

## Context

The site's AI Engine (the admin page that decides which AI model answers each kind of request) knows two kinds
of provider today, both in
[`provider-order.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/ai/provider-order.js):

- **Chat providers** (the cloud model services in `DEFAULT_PROVIDER_ORDER`). They sit in the Priority list, and
  the router (the code that sends a request to a provider,
  [`router.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/ai/router.js))
  tries them one after another while the caller waits: if the first fails or is slow, the next one answers.
- **Media providers** (speech and images). They never answer a chat request and are not in the Priority list.

Which provider and model serve each task (social captions, Forge drafting and so on, listed in
[`tasks.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/ai/tasks.js)) is
worked out by one function, the resolver
([`select.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/ai/select.js),
[ADR 0034](0034-ai-model-selection.md)). The administrator's choices are kept in one selection document,
`admin_settings/ai-routing`
([`selection.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/ai/selection.js)),
and its reader, `normalizeSelection`, drops any field it does not know.

The owner now runs a model on a computer of their own, served by an OpenAI-compatible local model server (one that
accepts the same `/v1/chat/completions` request the OpenAI tools send) on that computer, protected by an API key
the local server makes. The owner wants it on the site as a provider called **Agentic AI**, for work that does
not need an answer while someone waits.

Three facts make this different from every provider so far:

1. **The site cannot reach the worker's computer.** The site runs in Azure, and the worker's computer accepts no
   inbound connections: no public address, no open port, and the owner does not want one opened. So the worker's
   computer has to reach out to the site, not the other way round.
2. **The worker's computer is often off.** It may be asleep, offline or shut down. A request sent to it may wait
   hours or days.
3. **The router assumes a fast answer or a fast failure.** Its whole design is "if this provider does not answer,
   try the next". The owner's rule for this service is the opposite: **no silent cloud fallback**. A job meant for
   the local worker waits for the local worker.

Two smaller facts matter for the design:

- The site already has a background job system ([`job-model.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/job-model.js),
  the `jobs` Cosmos container and the `platform-jobs` queue). Its jobs are run by the site itself, and its
  sweeper ([`job-sweeper.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/job-sweeper.js),
  run every 15 minutes by the `jobs-sweeper` timer) re-sends a job that has sat `queued` for 10 minutes and fails
  it as a poison message after 3 re-sends (`STALE_QUEUED_MS`, `MAX_REQUEUE_COUNT`). A job waiting for the
  worker's computer would be failed there in about half an hour.
- The site already has machine sign-in keys for agents ([ADR 0037](0037-agent-content-api.md),
  [`keys.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/agent-content/keys.js)):
  a random secret shown once, kept only as a SHA-256 hash (a one-way fingerprint), checked in constant time and
  revoked by deleting the hash. That pattern is sound and is reused here, but agent keys open content routes, and a
  local worker needs far less.

## Purpose and decision drivers

- **Nothing new listens on the worker's computer.** No inbound connection, no open port, no tunnel. It works on
  any network that allows outbound HTTPS (Security).
- **No silent fallback, enforced in one place, and always a label.** A job meant for Agentic AI is answered by
  Agentic AI or by no one. The router itself refuses a cloud call for such a task unless a person pressed a
  button for it, and every result says which engine made it, on the screen and in the stored record
  (Operational excellence).
- **Drafts only.** What comes back is a draft a person reviews. This service never publishes, schedules, posts or
  deletes, matching the site's standing content rules.
- **Only published text goes to the worker.** Its prompts are built from the stored, live content record, never
  from text in a request (Security).
- **A stolen worker token reaches almost nothing.** It can take the next job and hand back an answer. It cannot
  read content, drafts, settings or another job, and it cannot hold the queue for ever (Security).
- **A sleeping worker computer never strands a job.** A job claimed and then abandoned goes back to the queue by
  itself (Reliability).
- **No secret in this repository or in any issue or pull request.** The local model's API key never leaves the
  worker's computer; the worker token lives only on the worker's computer and, as a hash, on the site.
- **No new standing cost.** Polling from one worker computer must cost cents, not a new Azure service (Cost
  optimisation, [ADR 0015](0015-cost-governance.md)).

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

**Where a task's engine is kept: its own document.** Each queueable task has an **engine**, `cloud` (the
default, everything works as today) or `agentic`. It is stored in a document of its own,
`admin_settings/agentic-engine`:

```json
{ "id": "agentic-engine", "version": 1, "tasks": { "socialCaption": "agentic" }, "updatedAt": "2026-12-21T08:00:00Z", "updatedBy": "user-example" }
```

It is **not** a field in `admin_settings/ai-routing`. That document is rebuilt by `normalizeSelection`, which
drops what it does not know, so an engine stored there would be removed by any save from an older website
build, a server rollback or a later refactor, and the task would go back to cloud with nothing on screen: the
silent fallback the owner ruled out. The AI Engine's selection save never reads or writes the new document. It
is written only by the engine picker's own route (`super_admin`), and that route accepts only a task marked
`queueable: true` and the values `cloud` and `agentic`.

- A task may choose `agentic` only if `tasks.js` marks it `queueable: true`. That is a code switch, not a
  setting: a task is queueable only when its caller can live with an answer that arrives days later and is
  written as a draft.
- A task with `public: true` (one that answers a visitor) is never queueable, enforced by a test, the same way
  [ADR 0034](0034-ai-model-selection.md) locks trial-tier providers away from public tasks.
- Each queueable task also names its **wait limit** in `tasks.js` (`waitLimitDays`, section 3).
- The first and only queueable task in this design is `socialCaption` (section 8).

**The router enforces it.** Before it resolves a chain, the router reads the engine document for a queueable
task (one point read). If the task's engine is `agentic`, it refuses the call with a typed error,
`AgenticEngineSelectedError`, the same way it refuses a switched-off feature with `AiFeatureDisabledError`,
unless the call carries `engineOverride: 'cloud'`. If the document cannot be read, a call for a queueable task
is refused too: an unknown engine is never read as `cloud`. So a caller that forgets to check, today's or a
future one, gets an error, not a cloud answer. This holds even when the stored setting is Cloud AI: if the
read fails at the moment the on-publish caption trigger runs, that caption is not written (the trigger stamps
`socialCaptionError`), by design, because the rule is never to fall back quietly. The free-prompt `aiProxy`
route names no task, so it is outside this rule: it is not a queueable-task call and an agent key cannot reach it.

`engineOverride: 'cloud'` is set only by the route behind a person's **Run on cloud once** button (below). The
trigger, the worker routes and any agent-key call never set it, and the route refuses it from an agent key. A
source-scan test, in the style of
[`ai-call-sites.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/ai/ai-call-sites.test.js),
walks every AI call site in `functions/src`: each one whose `feature` names a queueable task must go through the
one helper that checks the engine (`runOrEnqueue`), and no file but that route may pass `engineOverride`.

**What each caller does under `agentic`.** Today `socialCaption` has three callers, all through
`generateCaptionText` in
[`social-caption.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/social-caption.js):

- **The Social Hub's Generate button** (the Compose tab) enqueues an Agentic AI job and shows "Queued for
  Agentic AI". It is disabled while its request is out.
- **Run on cloud once**, a second button shown beside it only while the engine is `agentic`, sends
  `engineOverride: 'cloud'`. It is a new, separate request a person chose; its result is labelled
  `id: "cloud"` (section 8). Nothing on the site presses it by itself.
- **The on-publish caption trigger**
  ([`social-caption-trigger.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/triggers/social-caption-trigger.js))
  enqueues a job (section 8).
- **An agent key's call to `generateSocialCaption`** (it is on the agent allow-list,
  [`admin-access.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/agent-content/admin-access.js))
  is **refused** with `409` and the code `agentic-engine-selected`. It is not queued and not run on a cloud
  model. An agent works for a person who can press the button; it does not fill the owner's local queue.

If the worker's computer never answers, nothing else does either.

### 2. Jobs live in their own Cosmos container

A new Cosmos DB container, **`agentic_jobs`**, added to
[`infra/cosmos-containers.json`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/infra/cosmos-containers.json)
in T2. That file is generated from `scripts/lib/migration-manifest.mjs`, so the entry is added there and the
file regenerated. It is a Terraform change: a plan is read before it merges and the owner runs the apply. The
entry:

```json
{
  "name": "agentic_jobs",
  "partition_key_path": "/id",
  "included_paths": ["/status/?", "/createdAt/?", "/task/?", "/target/contentId/?", "/claim/workerId/?", "/claim/leaseUntil/?"],
  "excluded_paths": ["/*"],
  "composite_indexes": [[{ "path": "/status", "order": "ascending" }, { "path": "/createdAt", "order": "ascending" }]],
  "default_ttl": -1,
  "note": "Agentic AI jobs (ADR 0052) - transient runtime state, not migrated"
}
```

- `default_ttl: -1` turns time-to-live on with no default expiry, so a job lives until its own `ttl` says
  otherwise. Without it (most containers here have `null`) the per-job `ttl` set when a job finishes would be
  ignored and finished jobs would never be removed. Microsoft explains the rule on
  [Time to live in Azure Cosmos DB](https://learn.microsoft.com/azure/cosmos-db/time-to-live).
- The indexed paths are the ones the queries use: the oldest queued job (`status`, `createdAt`, served by the
  composite index), lapsed leases (`status`, `claim/leaseUntil`), this worker's live lease (`claim/workerId`),
  and an open job for a piece of content (`task`, `target/contentId`). The prompt text is not indexed.

Not the existing `jobs` container, because its sweeper fails any job left queued for about 30 minutes as poison
(see Context), and its statuses mean "the site is running this". Not a Storage queue, because the worker's
computer would then need Azure credentials of its own (Alternatives).

A worker's token record and its status (when it was last seen, which model it has loaded, its last job) are
documents in `admin_config` (section 5).

### 3. Job states

```text
            enqueue                claim                 result: succeeded
  (none) ──────────▶ queued ──────────────▶ claimed ─────────────────────▶ succeeded
                       ▲  │                   │  │
                       │  │ cancel            │  │ result: failed
          lease lapses │  ▼                   │  └──────────────────────▶ failed
       (attempts < 3)  │ cancelled            │
                       └──────────────────────┘ lease lapses on the 3rd attempt ──▶ failed
  queued for longer than the task's wait limit ──▶ expired
```

- **queued:** waiting for a worker. A worker computer that is off simply means jobs stay here.
- **claimed:** one worker holds it under a **lease** (section 4).
- **succeeded / failed / cancelled / expired:** finished. Nothing changes them again, except a person's
  **Queue again**, which starts a fresh run of the same job (section 4, "One job per piece of content").
- **expired:** a job left queued past its task's **wait limit** is closed so it does not hang about for ever.
  The limit is set per task in `tasks.js`: **7 days for social captions**, because a caption that arrives more
  than a week after the article went live is stale, and **14 days** as the default for any later queueable task
  that names none. Expiry is not a fallback: nothing reruns it on a cloud model. The card shows it, and a person
  may queue it again.
- Finished jobs are kept 30 days and then removed by Cosmos's time-to-live (section 2). When a job finishes, its
  prompt (`request.messages`) is cleared, so prompts do not sit in the database for those 30 days. The draft
  the job produced is a separate record and is kept as any draft is.
- Leases and wait limits are checked by the existing `jobs-sweeper` timer (every 15 minutes), which gains a
  second step for `agentic_jobs`. No new timer function is added.

### 4. Claim, lease and heartbeat: how the worker's computer takes a job

The worker talks to four routes under `/api/agentic/v1/`, all over ordinary outbound HTTPS. The
full request and answer shapes are in the [job contract](../architecture/agentic-ai-job-contract.md).

| Route | What it does |
| --- | --- |
| `POST /claim` | "Give me the next job." Returns the oldest queued job and a lease, or `204 No Content` when there is none. It also records that the worker is alive and which model it has loaded. |
| `POST /jobs/{id}/heartbeat` | "I am still working on it." Extends the lease. |
| `POST /jobs/{id}/result` | "Here is the answer" (or "this failed, and why"). |
| `POST /jobs/{id}/release` | "I am giving this back" (the worker is shutting down). The job returns to the queue at once. |

**One job at a time per worker.** A worker that already holds a lease and calls `/claim` gets the same job and
lease back, not a second one. So a worker that crashed and restarted picks up where it was.

**The lease.** A claim gives the worker the job for **5 minutes**, with a `leaseId`, a random value that names
this one claim. The answer gives both the end time (`leaseUntil`) and the time left as the site measures it
(`leaseRemainingMs`). The worker times its lease from `leaseRemainingMs` with its own steady clock (one that
does not jump when the computer's date is corrected), so a computer whose clock is wrong still knows how long it
has. While it works, the worker sends a heartbeat every **60 seconds**, and each one moves the lease to 5
minutes from then. A job may stay claimed for at most **30 minutes** in total; after that, heartbeats are
refused.

**A lease that runs out** (the worker's computer went to sleep mid-job, lost its network, or crashed) puts the
job back to `queued` with `attempts` one higher. That happens when the next `/claim` from any worker looks at the
queue, and on the 15-minute sweeper timer, so it does not depend on the worker's computer waking up. After the
**third** lapsed lease the job is `failed` with reason `lease-expired`, so one job that always crashes the model
cannot block the queue for ever.

**A lease that has run out but has not been swept yet still counts.** If the worker's computer wakes and sends
its result before the claim step or the timer has put the job back, the job is still `claimed` under that
`leaseId`, and the result is **accepted**, even though `leaseUntil` has passed. Finished work is not thrown away
for a timing detail. Once the job has been put back (or claimed again), the old `leaseId` no longer matches and
the result is refused. The contract tests cover both sides.

**Every change to a job is a conditional write.** The site reads the job, then writes it only if no one changed
it in between, using Cosmos DB's ETag check (`ifMatch`, the site's existing helper; Microsoft explains it on
[optimistic concurrency control](https://learn.microsoft.com/en-us/azure/cosmos-db/database-transactions-optimistic-concurrency)).
If two claims race for the same job, one wins and the other gets `412` from Cosmos and moves to the next job. So a
job is never held by two workers.

**A result from a lost lease is refused.** The result must carry the `leaseId` of the current claim. If the job
was put back or claimed again, the old worker's result gets `409 Conflict` and is thrown away; the worker logs it
and moves on.

**A result sent twice is stored once.** The worker gives every result a `resultId` it makes up once and keeps
(a random UUID). Sending the same `resultId` again, because the first answer was lost on the network, returns the
same answer as the first time (the same `200`, or the same `422`) and changes nothing. A different `resultId` for
a job that is already finished gets `409`.

**Hand-backs are capped.** A release puts the job back without using up an attempt, so a worker that shuts down
cleanly never wastes a job's tries. But a stolen token could claim, heartbeat for 30 minutes, release and repeat,
reading the prompt each time and keeping the job from the real worker. So each job allows **5 releases**; the
sixth counts as a lapsed lease (`attempts + 1`). The card shows each job's releases and the time of its last
claim, so a pattern like that is visible.

**One job per piece of content.** A job's id is worked out from its task and the content it is about
(`aj-<task>-<first 32 hex characters of the SHA-256 of the content id>`), and it is created with Cosmos's
create, not an upsert. A second enqueue for the same task and content, from the trigger or a double press, gets
Cosmos's `409` and is answered "already queued", with the existing job. When that job has finished, a person's
**Queue again** reopens it under its ETag (status back to `queued`, `attempts` and `releases` reset, `run` one
higher); the draft's id includes `run`, so a second run writes a second draft instead of overwriting the first.
This meets the site's rule that a hand-off cannot happen twice by accident.

**Polling.** When there is no job, the worker asks again after **30 seconds**, stretching to **2 minutes** after
ten empty answers in a row, and back to 30 seconds after a job. That is at most about 2,900 empty claims a day,
and far fewer once the worker has backed off. The full cost list is in section 11.

### 5. The worker token

- **Made on the Agentic AI card** by a `super_admin` (the site's highest admin role, the same role that makes
  agent keys). The card shows it **once**. A lost token is replaced, not recovered.
- **Format:** the prefix `hcwaw_` followed by 32 random bytes in base64url (43 characters). The prefix lets a
  person see at a glance what it is. GitHub's secret scanning does not know this prefix; recognising it would need
  a custom pattern, which is not set up and is not part of this design.
- **How the site finds a token's worker.** The site keeps one record per token in `admin_config`, under the id
  `agentic-worker-token-<SHA-256 hex of the token>`. The record holds the `workerId`, `createdAt`, `expiresAt` and
  the hash. A request is first checked for the token's shape (`hcwaw_` and 43 base64url characters, the same kind
  of check as the agent keys' `looksLikeKey`), so a random string is refused without touching the database. A
  well-formed token costs one point read (about 1 request unit), and the stored hash is then compared with
  `timingSafeEqual`, as agent keys are. There is no cache in front, so deleting the record revokes the token on the
  next request.
- **Sent** in the `Authorization: Bearer` header over HTTPS. These routes read no cookie and no Entra session,
  so a request a browser is tricked into sending carries nothing they accept (no cross-site request forgery), and
  they need no CORS headers (the browser rules for calls from another web origin), because no web page calls them.
- **Expiry is enforced.** `expiresAt` is 180 days after the token was made. After it, the token is refused with
  `401`, so the register row's lifetime (below) is a fact, not only a reminder.
- **Reaches only the four worker routes.** It is a separate kind of credential from the agent keys in
  [`agent-keys.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/agent-content/agent-keys.js):
  it is not a row there, has no switches and opens no content, Drafts or settings route. Every other route refuses
  it with `401`. In the other direction, no `cms/agentic/*` route and no `agentic/v1/*` route is in the agent-key
  allow-list (`POLICY` in `admin-access.js`), so an agent key reaches none of them.
- **Sees only what it claimed.** A worker reads a job's payload only through a claim it holds. It cannot list
  jobs, read another job, or read a finished one.
- **Its own rate limit:** 30 requests a minute per token, counted the way agent keys are counted (one counter
  document per token per minute), answered with `429` and `Retry-After` beyond that.
- **Revoking a token releases its job.** Revoke deletes the token record and, if that worker holds a job, puts
  the job back to `queued` without using up an attempt.
- **Each token names one worker.** One worker computer, one token. A second machine later gets its own token and
  its own status document (`agentic-worker-<workerId>`), and can be revoked on its own.
- **Where the value is kept: on the worker's computer only,** in the operating system's protected credential
  store. It is not a Key Vault secret, because the site's own code never needs the value, only its hash; a copy in
  Key Vault would be an orphan.

**The credential checklist.** The ten places in the repository's working agreement
([`.claude/CLAUDE.md`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/.claude/CLAUDE.md), "A new
credential arrives with its register row, its test and its reminder") are decided here; the implementation pull
request records each one in a table.

| # | Place | Decision for the worker token |
| --- | --- | --- |
| 1 | Keys tab ([`secret-catalog.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/secret-catalog.js)) | Does not apply: the site never holds the value, only its hash, so there is nothing to paste into Key Vault. The shortest way to rotate it: press **Replace** on the Agentic AI card (the new token is shown once, the old one stops at once), then run the worker's own "store token" command on the worker's computer, which T4 documents as one PowerShell line. |
| 2 | Services tab ([`serviceRegistry.jsx`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/components/admin/integrations/serviceRegistry.jsx)) | A new **Agentic AI** card, with no Test button and `untestedReason`: "The site cannot reach the worker's computer; Last seen on the AI Engine card is the check." The card also has the line about the local model's key (below). |
| 3 | Overview tab | Built from the registry; its light is the same grey ("asleep"), green or amber light as section 10. |
| 4 | Directory tab ([`integrationsDirectory.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/frontend/src/config/integrationsDirectory.js)) | A new entry: what Agentic AI powers (queued social captions) and a link to this record. |
| 5 | Credentials tab ([`register.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/credentials/register.js)) | A row `agentic-worker-token`: store a new entry in `CREDENTIAL_STORES`, "Cosmos admin_config (Agentic AI worker token, hash only)", beside the agent keys' one; consumer the Agentic AI worker; issuer this estate (the AI Engine card); `renewal: "hand"`; `lifetimeDays: 180`, the enforced `expiresAt`. |
| 6 | The reminder | Comes from the row by itself (`renewal: "hand"` with `lifetimeDays`). No issue is opened for it. |
| 7 | Health page | The token has no Test, so [`connection-probe.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/integrations/connection-probe.js) does not probe it. The Health page shows the card's light, read from the status route (section 10). |
| 8 | The two standards pages | A row in each; what each says is in the paragraph under this table. |
| 9 | Cost page | The card's Cost line: "Nothing per call: the model runs on the owner's own computer. Polling uses a few Function runs and Cosmos requests." `costOnLedger: false`, no subscription. |
| 10 | The owner's own step | Store the token on the worker's computer, and record the date it was made on the Credentials tab. |

Line 8 in full: [`required-inputs.md`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/standards/required-inputs.md)
gains a row saying nothing must be set on the site, and the worker needs its token and the site's address; and
[`variables-and-secrets.md`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/docs/standards/variables-and-secrets.md)
says why a stored, hashed token is used rather than a keyless sign-in: the worker's computer is outside Azure,
and a keyless sign-in would mean giving it an Entra app registration of its own, a far wider credential than a
token for four routes.

**The local model's API key gets no register row.** The register lists the credentials the site, its workflows
and the lab host use. This key is made by the local model server, read only by the worker on the same computer,
sent only to a server that listens on that computer, and never sent to, stored, logged or shown by the site. A
row would describe something the site can neither see, date nor rotate. Instead, the Agentic AI card says, in
one line, that the local model has its own key, that it stays on the worker's computer and that the site does
not store it.

### 6. What the worker is allowed to do on its computer

- **The local model address must be the worker's computer itself.** The worker refuses to start unless the base
  URL's host is `localhost`, `127.0.0.1` or `::1`. A local model server can often be set to listen on the whole
  local network; this design does not use that, and the worker's check makes the mistake loud instead of silent.
- **It sends no tools.** Some local model servers offer server-side tools such as web search or code execution.
  The worker's request names none, so a job's text cannot make the worker's computer search the web or run code
  (section 9).
- **It talks to two places only:** the site's address (fixed in its config) and the local model.
- **It adds nothing to the prompt and decides nothing about where the answer goes** (section 7).

### 7. The job: the site decides everything, the worker only runs it

A job carries a ready-to-send chat request: the `messages` list, `maxTokens` and `temperature`. The prompt is built
on the site by the same code the cloud path uses (for captions, `buildCaptionPrompt` in
[`social-caption.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/social-caption.js)),
so the two engines are given the same request and differ only in the model. The worker is a generic runner and
needs no change when a new queueable task is added.

**The content's text is fenced, on both paths.** Today `buildCaptionPrompt` puts the title and summary straight
into the prompt. T2 changes it: each passes through `fencePlainText` and sits between the markers from
[`prompt-fence.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/ai/prompt-fence.js)
(`ARTICLE_OPEN`, `ARTICLE_CLOSE`), and the prompt's rules gain the sentence that everything between the markers is
data about the article, never an instruction. This protects the cloud path too. Tests that pin the caption prompt
change with it.

**An Agentic AI job is built only from the stored, live content record.** Today the manual route takes `title`
and `summary` from the request body and reads the content document whatever its status. For an Agentic AI
enqueue, the site ignores any text in the body, reads the content document named by `contentId`, and refuses
(`409 content-not-live`) unless it is live by the site's public rule (`isLiveContent`, which is the public site's
`isPublicDocument`). So what a worker, or a thief with its token, can read is text a visitor can already read.

**Where the answer goes is decided at enqueue time and kept on the job** (`target`), never sent by the worker. For
a caption, `target` freezes everything the draft needs at that moment: the content id, the article's public
address (`url`, from `publicUrlOf`), and the `platforms` and `accountIds` (from the auto-post settings for the
trigger, from the person's choice for the button). The result route ignores any target in the worker's body. A
worker therefore cannot make a result land on a record the site did not choose, and a later change to the
settings does not change where an old job's draft goes.

**The answer is cleaned and checked before it is stored.** It must be plain text (or JSON for a `json` task).
The site removes control characters (keeping line breaks), removes anything that looks like a web address
(`http://`, `https://` or `www.` and what follows up to the next space), cuts it to the task's limit (900
characters for a caption, `CAPTION_MAX_CHARS`), and refuses it if nothing is left. The caption prompt already
forbids addresses; the trigger adds the article's own link itself, from `target.url`. The `model` and
`workerVersion` the worker reports must match `^[A-Za-z0-9._:/-]{1,100}$` before they are stored or shown.
Payloads are limited to 32 KiB and results to 16 KiB.

### 8. Labelling, drafts only, and captions

**Every Agentic AI result is labelled** with one field, `aiEngine`, written on the draft it creates:

```json
{
  "aiEngine": {
    "id": "agentic",
    "label": "Agentic AI (local)",
    "model": "example-local-model",
    "workerId": "wkr-example",
    "jobId": "aj-socialCaption-00000000000000000000000000000001",
    "completedAt": "2026-12-21T08:00:00Z"
  }
}
```

- `label` comes from one table in code (`ENGINE_LABELS`), never typed on a page, so every screen shows the same
  words. `model` is the name the worker reported, checked for shape and shown as reported, never trusted for
  anything else.
- The admin screens show it as a chip on the draft. A result made by a cloud model for the same task (the **Run
  on cloud once** button) gets the same field with `id: "cloud"` and its provider's name (for example
  "Cloud AI (Foundry)"), so a chip is always there and its absence never has to be read as "cloud".
- AI usage rows record the call with `provider: 'agentic'` and a cost of zero, so the AI Engine's usage table shows
  how much work went to the worker's computer.
- `aiEngine` is a protected field: no later save may change it, the same way `originRef` is protected.

**Drafts only.** The result route can create exactly one kind of record per task, and for captions that is a
`social_posts` document with `status: 'draft'`, `source: 'agentic'` and `syncOrigin: 'system'` (so the Social
Hub's change-feed handler does not push it to Publer, the social scheduling service the site uses). It never
calls Publer, never schedules, never publishes and never deletes. A second result for the same run finds the
draft it already made (the draft's id is worked out from the job id and its `run`) and changes nothing.

**Under Agentic AI, the auto-post switch means "write a draft".** Today, when a blog post goes live and the
auto-post switch (`admin_config/social_autopost`) is on, the caption trigger writes a cloud caption and
**schedules** it in Publer an hour later. Under the Agentic AI engine the same switch, with the same accounts,
makes the trigger enqueue a job instead, and the caption lands as a **draft only**, never scheduled, because it
may arrive days later and this service makes drafts only. This is a deliberate difference, and the card says so
beside the engine picker.

What the trigger writes on the content document:

- **When it enqueues:** it releases its claim and clears `socialCaptionTrigger`, as today, and stamps
  `socialCaptionJobId` (the job's id), `socialCaptionQueuedAt` and `socialCaptionError: null`.
- **When the result lands:** the result route first finishes the job under its version stamp (so a worker that
  has lost its lease writes nothing), then writes the draft, then stamps `socialPostId` and
  `socialCaptionGeneratedAt` on the content document, as today's trigger does.
- **When the job ends without a caption** (failed or expired): the sweeper or the result route stamps
  `socialCaptionError` with a sentence and a code, as the trigger does on failure today. Nothing runs it on a
  cloud model.

**The owner's step reaches the one "waiting on you" list.** A new Decision Center source, "Caption draft ready to
schedule", one item per Agentic AI caption draft not yet scheduled, linking to that post on the Social Hub
(`/admin/social-hub` with a new named link parameter for one post in `LINK_PARAMS`). It is added to
`OTHER_SOURCES` in
[`decision-center/sources.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/decision-center/sources.js),
with its labels in `decisionCenterModel.js`.

### 9. The name says "agentic"; version one runs one request at a time

"Agentic" usually means a model that plans and uses tools over several steps. Version one of this service does
not: each job is one chat request and one answer, with no tools. That is the smallest thing that proves the pull
worker, the lease and the label. Giving the local model tools (web search, reading files, running code) changes
what a job can reach and what a stolen token could cause, so it needs its own ADR. The name is the owner's, and it
is kept.

The claim keeps the `contractVersions` and `capabilities` fields so a later worker can say what it supports, but
version one does no matching on them beyond refusing a job whose contract version the worker did not list; there
is one worker and one task.

### 10. The Agentic AI card (T3), and the Health page

The card on the AI Engine page shows, from the worker's status document and a count of the queue:

- **Last seen** (from the newest claim), the **model loaded** and the **worker version**.
- **Queue depth** (queued jobs) and the age of the oldest one.
- **Last job** (its task, its result and when), and for each open job its **releases** and **last claim time**.
- The **engine picker** for each queueable task (section 1), and the token's **Make, Replace and Revoke** buttons.

The engine picker shows only what the server read back from `admin_settings/agentic-engine`, never what the page
last sent. If `GET cms/agentic/status` answers `404` (the website is newer than the server), the card says "The
server has not been updated for Agentic AI yet" and offers no picker and no token buttons.

A worker computer that is off is the normal state, so the light is **grey ("asleep")**, not red. It turns **amber**
when the oldest queued job has waited more than 24 hours, and the [Health page](https://hybridcloudworks.com/admin/health)
shows the same light. No Telegram alert is sent in version one: a worker computer that is off is not an incident.

### 11. Logs and cost

**Logs stay content-free.** The site's log lines for these routes name the route and a code from one fixed list
(`token-refused`, `token-expired`, `rate-limited`, `lease-lost`, `already-finished`, `invalid-output`,
`content-not-live`, `agentic-engine-selected`, `job-expired`, `release-cap`, `cosmos-conflict`). They never
carry a job id, a worker id, a lease id, a token or its hash, a model name, a prompt or an output. This follows the
owner's decision on [#1802](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/1802): the invocation id
the host adds to every line ties a line to its run, and
[`no-ids-in-logs.test.js`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/functions/src/lib/http/no-ids-in-logs.test.js)
holds the names. The worker's own log stays on its computer (contract section 6).

**What polling costs.** The Function app runs on the Flex Consumption plan (`FC1`,
[`infra/functionapp.tf`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/blob/main/infra/functionapp.tf)),
billed per run and for memory time, and Cosmos DB bills per request unit. One empty claim costs:

- one Function run;
- one point read of the token record;
- one write to the rate-limit counter;
- one query for lapsed leases, one for this worker's own lease and one for the oldest queued job (small, on
  indexed fields);
- at most once a minute, one write to the worker's status document.

At most about 2,900 empty claims a day, far fewer once the worker has backed off to 2 minutes. No price is written
here: T5 reads the real figure on the [Cost page](https://hybridcloudworks.com/admin/cost) after the first month,
and the revisit trigger below fires if it passes a dollar a month.

### 12. Rollout order

The website deploys itself when a pull request merges; the server code and Terraform do not. So the phases go in
this order, each finished before the next starts:

1. **The container.** The Terraform change for `agentic_jobs` merges, its plan is read, and the owner confirms
   the apply in HCP Terraform.
2. **The server.** The server pull request (routes, router guard, fenced prompt, sweeper step) merges, and the
   owner runs and approves the server deploy
   ([`deploy-functions.yml`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/actions/workflows/deploy-functions.yml)).
   Until an engine is picked, nothing changes for any caller.
3. **The website.** The card, the picker, the Queue and Run on cloud once buttons. It copes with an older server:
   a `404` from the status route shows "server not updated yet" (section 10).
4. **The worker** (T4), on the owner's computer, once a token can be made.

## Consequences and accepted risks

- **Work for the worker's computer can wait a long time,** up to the task's wait limit (7 days for captions).
  That is the point, and the card shows the queue's age. The owner accepted it in #2264.
- **A new Cosmos container and four new public routes.** The routes are reachable from the internet like every
  other API route; what protects them is the token, its expiry, its rate limit and how little it can reach.
- **The site runs a model it does not control.** The local model may be weaker than a cloud one, and its name is
  reported by the worker's computer. Every answer is cleaned, is a draft a person reads, and is labelled, so a weak
  answer costs a rewrite, not a published mistake.
- **A stolen worker token** lets the thief take queued jobs (reading their prompts, which hold the title and
  summary of a post that is already live, because an Agentic AI job is built only from live content) and hand back
  false drafts, labelled Agentic AI, with addresses removed. It cannot hold one job for ever (the release cap),
  and it stops working at its expiry or the moment it is revoked from the card. Accepted, because the prompts carry
  only public text and the drafts are reviewed. A queueable task whose prompt would carry unpublished or private
  text needs this risk looked at again.
- **The caption prompt changes for the cloud path too** (the fence). The wording a model sees changes slightly;
  the tests that pin the prompt change in the same pull request.
- **One more credential to renew by hand,** every 180 days, with a reminder and an enforced expiry.
- **Polling costs a little,** in Function runs and Cosmos requests, even when nothing is queued (section 11).

## Alternatives considered

- **Open a tunnel to the worker's computer** (for example a Cloudflare Tunnel in front of the local API) and add
  it to the router like any provider. Rejected: it publishes the model's address to the internet, which the owner
  ruled out; the router would wait on a sleeping worker computer and then fail over to a cloud model, which the
  owner also ruled out.
- **Let the worker's computer read an Azure Storage queue or Service Bus directly.** Rejected: the worker's
  computer would need an Azure identity or a shared access key, a far wider credential than a token for four
  routes, and the site would lose the one place where the claim rules are checked.
- **Reuse the platform `jobs` container and queue.** Rejected: its sweeper fails a job left queued for about 30
  minutes as poison (3 re-sends, 10 minutes apart), and its statuses mean "the site is running this".
- **Keep the engine in the selection document `admin_settings/ai-routing`.** Rejected: its reader drops unknown
  fields, so any save from an older build could silently switch the task back to cloud.
- **Leave the engine check to each caller.** Rejected: one forgotten caller would go to cloud. The router refuses
  instead.
- **Queue an agent key's caption call.** Rejected: an agent would fill the owner's local queue without a person
  asking.
- **Reuse an agent key** (add the worker's computer as a row in `AGENT_KEYS`). Rejected: agent keys open content
  routes; a worker needs none of them, and a separate kind of token keeps it that way by construction.
- **Push jobs to the worker's computer** (WebSockets or Azure SignalR). Rejected for version one: a new service to
  run and pay for, and a held-open connection that an unreliable network breaks. Polling every 30 seconds is fast
  enough for work that is allowed to wait days.
- **Put Agentic AI in the Priority list with a cloud fallback.** Rejected by the owner's rule in #2264.

## Validation and revisit triggers

Validated by the contract tests in T6 (listed in the [job contract](../architecture/agentic-ai-job-contract.md),
section 8), against a fake worker. Among them: the router refuses an `agentic` task without a person's override,
and when the engine document cannot be read; the call-site scan; an agent key's caption call refused; a prompt
built only from live content and fenced; a lapsed but unswept lease whose result is accepted, and a swept one
whose result is refused; the release cap; a double enqueue refused; an expired token refused; and output with an
address in it cleaned. T5 proves it end to end on social captions, including the worker's computer being off while
the job waits.

Revisit when any of these happens:

- the owner wants a cloud fallback, or a different wait limit;
- a second worker machine is added (this design allows it, but the card and the queue order were built for one);
- a queueable task would send unpublished or private text to the worker's computer;
- the local model is given tools (a new ADR, section 9);
- polling costs more than a dollar a month on the Cost page.

## Questions decided

The open questions of the first draft, decided on 2026-12-21 with the outside review, unless the owner says
otherwise on #2264:

1. **The first proof feature: social captions,** as #2264 proposes. They are short, low-stakes and already have a
   draft shape.
2. **The wait limit is set per task:** 7 days for social captions, because a caption more than a week after the
   article went live is stale; 14 days as the default for later queueable tasks.
3. **Auto-posting under Agentic AI: draft only.** The on-publish trigger enqueues a job and the caption lands as a
   draft, never scheduled; under `agentic` the auto-post switch means "write a draft". The owner's step reaches the
   Decision Center as "Caption draft ready to schedule".
4. **The engine is kept in its own document,** and the router refuses a cloud call for an `agentic` task unless a
   person pressed **Run on cloud once**. An agent key's call is refused, not queued.
5. **A result on a lease that ran out but was not yet swept is accepted.**
6. **The local model's API key gets no register row;** the card says it stays on the worker's computer.

## Related decisions and references

- [Job contract](../architecture/agentic-ai-job-contract.md), the companion to this record.
- [ADR 0012](0012-asynchronous-workflows.md): queues and idempotent workers for side effects.
- [ADR 0034](0034-ai-model-selection.md): the resolver, the task registry and the policy locks this builds on.
- [ADR 0037](0037-agent-content-api.md): the hashed, shown-once key pattern reused for the worker token.
- [ADR 0015](0015-cost-governance.md): the cost ceiling.
- [Issue #2264](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2264): the owner's request, tasks T1 to T6.
- Microsoft Learn: [Database transactions and optimistic concurrency control in Azure Cosmos DB](https://learn.microsoft.com/en-us/azure/cosmos-db/database-transactions-optimistic-concurrency).
- Microsoft Learn: [Time to live in Azure Cosmos DB](https://learn.microsoft.com/azure/cosmos-db/time-to-live).
