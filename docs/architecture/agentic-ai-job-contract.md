# Agentic AI job contract

**Status:** Accepted, with [ADR 0052](../decisions/0052-agentic-ai-local-worker.md). The site's side is built
([#2269](https://github.com/saulpatinojr/HCW-HybridCloudWorks/pull/2269)), and the worker's side is the
[`agentic-worker/`](https://github.com/saulpatinojr/HCW-HybridCloudWorks/tree/main/agentic-worker) folder
([runbook](../runbooks/agentic-ai-worker.md)).
Issue: [#2264](https://github.com/saulpatinojr/HCW-HybridCloudWorks/issues/2264).

This page is the exact agreement between the site and the **worker**, the small program on the owner's computer
that takes jobs from the site, runs them on the local model and hands the answers back. ADR 0052 says why it works
this way; this page says what each request and answer must look like, so the site (T2), the worker (T4) and the
contract tests (T6) can be written and checked against one text.

Words used on this page:

- A **job** is one request for the local model, and where its answer should go.
- A **claim** is the worker saying "I will do this one".
- A **lease** is the time the worker holds a claimed job before it goes back to the queue. A **heartbeat** extends
  it.
- A **release** is the worker handing a job back before it is done.
- **Idempotent** means doing it twice has the same effect as doing it once.

All examples use made-up values. Ids that look like `00000000-0000-0000-0000-000000000001` are placeholders.

## 1. Constants

| Name | Value | Meaning |
| --- | --- | --- |
| `LEASE_MS` | 300 000 (5 minutes) | How long a claim or a heartbeat holds a job. |
| `HEARTBEAT_EVERY_MS` | 60 000 (1 minute) | How often the worker sends a heartbeat while it works. |
| `MAX_CLAIMED_MS` | 1 800 000 (30 minutes) | The longest a job may stay claimed, heartbeats included. |
| `MAX_ATTEMPTS` | 3 | Lapsed leases allowed before the job fails. |
| `MAX_RELEASES` | 5 | Releases allowed per run of a job; the next one counts as a lapsed lease. |
| `waitLimitDays` (per task, `tasks.js`) | 7 for `socialCaption` | How long a job may stay queued before it is `expired`. |
| `DEFAULT_WAIT_LIMIT_DAYS` | 14 | The wait limit of a queueable task that names none. |
| `KEEP_FINISHED_DAYS` | 30 | Time-to-live of a finished job document. |
| `POLL_IDLE_MS` | 30 000, rising to 120 000 | Worker's wait between empty claims (section 6). |
| `MAX_PAYLOAD_BYTES` | 32 768 | Largest `request` a job may carry (JSON bytes). |
| `MAX_RESULT_BYTES` | 16 384 | Largest `output` a worker may send (UTF-8 bytes). |
| `RATE_LIMIT_PER_MIN` | 30 | Requests per minute per worker token. |
| `TOKEN_LIFETIME_DAYS` | 180 | Worker token lifetime, enforced by `expiresAt`; renewed by hand. |
| `REPORTED_NAME_PATTERN` | `^[A-Za-z0-9._:/-]{1,100}$` | The shape a reported `model` or `workerVersion` must have. |

## 2. The job document

Stored in the Cosmos DB container `agentic_jobs`, partition key `/id`, time-to-live on with no default
(`default_ttl: -1`). The container's exact entry, with its indexes, is in ADR 0052, section 2.

```json
{
  "id": "aj-socialCaption-00000000000000000000000000000001",
  "contractVersion": 1,
  "task": "socialCaption",
  "status": "queued",
  "run": 1,
  "createdAt": "2026-12-21T08:00:00Z",
  "createdBy": "user-example",
  "request": {
    "messages": [
      { "role": "user", "content": "Write a short social-media caption announcing this article. ..." }
    ],
    "maxTokens": 400,
    "temperature": 0.7,
    "responseFormat": "text"
  },
  "target": {
    "kind": "social_posts",
    "contentId": "content-example",
    "url": "https://example.com/blog/example-post",
    "platforms": ["linkedin"],
    "accountIds": ["account-example"]
  },
  "attempts": 0,
  "releases": 0,
  "claim": null,
  "lastClaimedAt": null,
  "result": null,
  "finishedAt": null,
  "ttl": -1
}
```

| Field | Set by | Rules |
| --- | --- | --- |
| `id` | site, at enqueue | `aj-<task>-<first 32 hex characters of the SHA-256 of target.contentId>`. Created with Cosmos's create, never an upsert, so a second enqueue for the same task and content gets `409` from Cosmos (section 7). |
| `contractVersion` | site | `1` for this page. A worker that does not list the version releases the job (section 4.4). |
| `task` | site | A key of `tasks.js` marked `queueable: true`. Never a `public: true` task. |
| `status` | site | `queued`, `claimed`, `succeeded`, `failed`, `cancelled` or `expired`. |
| `run` | site | `1` at first; one higher each time a person presses **Queue again** on a finished job. Part of the draft's id. |
| `createdBy` | site | The admin's user id, or `system` for a trigger. Never sent to the worker. |
| `request` | site | The whole chat request, built on the site from the stored, live content record, with its text fenced (section 7). `responseFormat` is `text` or `json`. `messages` is set to `[]` when the job finishes. |
| `target` | site | Where the answer goes, frozen at enqueue: for a caption, the content id, its public `url`, `platforms` and `accountIds`. **Never sent to the worker, never read from the worker.** |
| `attempts` | site | Lapsed leases so far in this run. |
| `releases` | site | Releases so far in this run. |
| `claim` | site | `null`, or `{ workerId, leaseId, claimedAt, leaseUntil }` while claimed. |
| `lastClaimedAt` | site | When the job was last claimed; shown on the card. |
| `result` | site | `null`, or what was stored when the job finished (section 4.3). |
| `ttl` | site | `-1` (keep) until finished, then `KEEP_FINISHED_DAYS` in seconds. |

**Every change to a job document is a conditional write** on its `_etag` (`ifMatch`). A `412` from Cosmos means
someone else changed it first: re-read and decide again, never overwrite.

## 3. Who may do what, and how a token is checked

| Caller | Credential | May |
| --- | --- | --- |
| Worker | Worker token, `Authorization: Bearer hcwaw_...` | The four routes in section 4, and nothing else. |
| Admin (`editor` or above) | Entra sign-in | Enqueue a job for a queueable task; list jobs; cancel a queued job; queue a finished job again; press **Run on cloud once**. |
| Admin (`super_admin`) | Entra sign-in | Make, replace and revoke a worker token; set a task's engine. |
| Agent key | Agent key | Nothing on these routes. No `cms/agentic/*` or `agentic/v1/*` route is in the agent-key allow-list (`POLICY` in `admin-access.js`). Its `generateSocialCaption` call is refused while the engine is `agentic` (section 7). |

**How the site checks a worker token, in order:**

1. The header must hold `hcwaw_` followed by exactly 43 base64url characters. Anything else is `401` without a
   database read.
2. Work out the token's SHA-256 hex and point-read `agentic-worker-token-<hex>` in `admin_config`. No record is
   `401`.
3. Compare the stored hash with `timingSafeEqual`. A mismatch is `401`.
4. If `expiresAt` has passed, `401`.
5. Count the request against `RATE_LIMIT_PER_MIN` for this token (one counter document per token per minute, as
   agent keys are counted). Over the limit is `429` with `Retry-After`.

The token record is `{ id, configScope, workerId, hash, createdAt, expiresAt, createdBy }`. The worker's status
document is separate, `agentic-worker-<workerId>`.

A worker token on any other route gets `401`. An admin sign-in on a worker route gets `401`. A revoked, expired or
unknown token gets `401` with no hint which. The worker routes read no cookie and no Entra session, and send no
CORS headers.

## 4. Worker routes

All under `/api/agentic/v1/`, JSON in and out, HTTPS only. Every answer may also be `401` (token), `429` (rate
limit, with `Retry-After` in seconds) or `5xx` (the site; the worker waits and retries with back-off).

### 4.1 `POST /claim`

The worker asks for the next job, and says what it is running.

Request:

```json
{
  "workerVersion": "0.1.0",
  "model": "example-local-model",
  "capabilities": ["text", "json"],
  "contractVersions": [1]
}
```

`workerVersion` and `model` must match `REPORTED_NAME_PATTERN`, or the claim is `400`.

Answers:

- **`200 OK`**, a job is now held by this worker:

  ```json
  {
    "job": {
      "id": "aj-socialCaption-00000000000000000000000000000001",
      "contractVersion": 1,
      "task": "socialCaption",
      "request": { "messages": [], "maxTokens": 400, "temperature": 0.7, "responseFormat": "text" }
    },
    "lease": { "leaseId": "lease-example", "leaseUntil": "2026-12-21T08:05:00Z", "leaseRemainingMs": 300000 },
    "heartbeatEveryMs": 60000
  }
  ```

  `target`, `createdBy`, `attempts` and `releases` are not sent. `leaseRemainingMs` is measured by the site; the
  worker times the lease from it with its own steady clock and does not compare `leaseUntil` with its own date.
- **`204 No Content`**: nothing to do. Ask again later (section 6).

What the site does:

1. Records that the worker is alive: `lastSeenAt`, `model`, `workerVersion` on its `admin_config` status
   document, written **at most once a minute** unless `model` or `workerVersion` changed.
2. Returns any job whose `leaseUntil` has passed to `queued` (`attempts + 1`, `claim: null`), or to `failed` with
   `result.error.code: "lease-expired"` once `attempts` reaches `MAX_ATTEMPTS`. The `jobs-sweeper` timer does the
   same every 15 minutes, and also expires any job queued past its task's wait limit.
3. If this worker already holds a claimed job, returns **that job and its lease again**, unchanged. One job at a
   time per worker.
4. Otherwise takes the oldest `queued` job whose `contractVersion` is in `contractVersions`, and writes
   `status: "claimed"`, a new `claim` and `lastClaimedAt` with `ifMatch`. On `412` it tries the next job; after a
   few in one call it answers `204`.

### 4.2 `POST /jobs/{id}/heartbeat`

Request: `{ "leaseId": "lease-example" }`

- **`200 OK`** `{ "leaseUntil": "2026-12-21T08:06:00Z", "leaseRemainingMs": 300000 }`: the job is still
  `claimed` under this `leaseId`, so the lease now ends `LEASE_MS` from now, but never later than
  `claimedAt + MAX_CLAIMED_MS`. This holds even if `leaseUntil` had passed and nothing had put the job back yet.
- **`409 Conflict`** `{ "error": "lease-lost" }`: the job is not claimed under this `leaseId` (it was put back,
  claimed again, cancelled, or the worker's token was revoked), or `MAX_CLAIMED_MS` has passed. The worker
  **stops working on it**, sends no result and claims again.
- **`404 Not Found`**: no such job, or the job is not this worker's. Same handling as `409`.

### 4.3 `POST /jobs/{id}/result`

Request when the model answered:

```json
{
  "leaseId": "lease-example",
  "resultId": "00000000-0000-0000-0000-000000000002",
  "status": "succeeded",
  "output": "The caption text the local model wrote.",
  "model": "example-local-model",
  "usage": { "inputTokens": 512, "outputTokens": 64, "durationMs": 4200 }
}
```

Request when it did not:

```json
{
  "leaseId": "lease-example",
  "resultId": "00000000-0000-0000-0000-000000000003",
  "status": "failed",
  "error": { "code": "model-unreachable" }
}
```

`error.code` is one of `model-unreachable`, `model-error`, `model-timeout`, `output-too-large`,
`unsupported-request`. No free text: a worker's error message could carry the worker's computer's paths or the
model's output, and the site's log lines are content-free.

`resultId` is a UUID the worker makes **once per attempt** and keeps until it gets a final answer, so a retry
after a lost answer sends the same one.

Answers, in the order the site checks:

| Situation | Answer | Effect |
| --- | --- | --- |
| Job already finished with this same `resultId` | The same status and body as the first time (`200`, or `422` if the first was refused) | Writes the draft and the content stamp again only where a failure left them out; never a second draft. |
| Job already finished with another `resultId` | `409 Conflict` `{ "error": "already-finished" }` | None. |
| Job not `claimed` under this `leaseId` | `409 Conflict` `{ "error": "lease-lost" }` | None; the result is thrown away. |
| Job `claimed` under this `leaseId`, `leaseUntil` passed but not yet put back | Checked as below, as if the lease were live | Finished work is accepted. |
| `model` not matching `REPORTED_NAME_PATTERN` | `422` `{ "error": "invalid-output" }` | Job becomes `failed` with that code. |
| `output` empty after cleaning, over `MAX_RESULT_BYTES`, or not valid JSON for a `json` task | `422` `{ "error": "invalid-output" }` | Job becomes `failed` with that code. |
| Accepted `succeeded` | `200 OK` `{ "status": "succeeded", "draft": { "kind": "social_posts", "id": "..." } }` | The job is `succeeded` first, then the draft is written (section 5). |
| Accepted `failed` | `200 OK` `{ "status": "failed" }` | Job becomes `failed`; no draft. |

**Cleaning, before the checks above.** Control characters and characters a reader cannot see (zero-width
characters, direction overrides, the soft hyphen) are removed (line breaks and tabs are kept); anything
that looks like a web address (`http://`, `https://` or `www.`, up to the next space) is removed; then the text is
cut to the task's limit (`CAPTION_MAX_CHARS`, 900, for a caption).

The job's finish and the draft are two writes, in that order. The job is finished first, with a conditional
write on the version it was read at, so a worker whose lease lapsed in the meantime gets `409 lease-lost` and
nothing else is written. The draft's id is worked out from the job id and its `run`, so it is recorded in the job
before the draft exists; if the site fails between the two writes, the worker's retry with the same `resultId`
is answered as a replay and writes the missing draft (and the content stamp, with the same values), without a
second draft. Any target or record id in the worker's body is ignored.

What is stored in the job's `result`: `resultId`, the answer's status code, `status`, `model`, `usage`,
`error.code`, and on success the draft's kind and id. The output text itself is stored on the draft, not kept
twice. `request.messages` is cleared in the same write.

### 4.4 `POST /jobs/{id}/release`

Request: `{ "leaseId": "lease-example", "reason": "shutting-down" }`

`reason` is one of `shutting-down`, `unsupported-contract`, `model-changed`.

- **`200 OK`** `{ "status": "queued" }`: the job is `queued` again at once, `claim: null`, `releases + 1`. A
  release does **not** add to `attempts`, so a worker computer that is shut down cleanly never uses up a job's
  tries. The `MAX_RELEASES + 1`th release in one run instead counts as a lapsed lease (`attempts + 1`, and
  `failed` with `lease-expired` if that reaches `MAX_ATTEMPTS`); the answer is then `200 OK`
  `{ "status": "queued" }` or `{ "status": "failed" }`.
- **`409 Conflict`** `{ "error": "lease-lost" }`: nothing to release.

Revoking a worker's token does the same as a release for any job that worker holds, without adding to
`releases` or `attempts`.

## 5. What a successful job writes

For `task: "socialCaption"` and `target.kind: "social_posts"`:

- One `social_posts` document, id worked out from the job id and `run`, with `status: "draft"`,
  `source: "agentic"`, `syncOrigin: "system"`, `syncStatus: "draft"`, `scheduledAt: null`, `publerJobId: null`,
  the cleaned caption, and from the frozen `target`: `contentId`, `url`, `platforms` and `accountIds`. And the
  label:

  ```json
  {
    "aiEngine": {
      "id": "agentic",
      "label": "Agentic AI (local)",
      "model": "example-local-model",
      "workerId": "wkr-example",
      "jobId": "aj-socialCaption-00000000000000000000000000000001",
      "completedAt": "2026-12-21T08:00:42Z"
    }
  }
  ```

- On the content document (`target.contentId`), a conditional patch: `socialPostId` (the draft's id) and
  `socialCaptionGeneratedAt`.
- One AI usage row with `provider: "agentic"`, `feature: "socialCaption"`, the token counts and a cost of `0`.
- Nothing is sent to Publer, scheduled, published or deleted.

The Decision Center's "Caption draft ready to schedule" source then lists the draft until it is scheduled
(ADR 0052, section 8).

A new queueable task adds one row to the table of writers (`target.kind` to the function that writes its draft)
and one contract test; the worker does not change.

## 6. The worker's loop

The worker (T4) does exactly this:

1. On start, read its config: the site's address, the local model's base URL and the model name. **Refuse to start
   unless the base URL's host is `localhost`, `127.0.0.1` or `::1`.** Read the worker token and the local model's
   API key from the operating system's protected credential store (or an environment variable); never from a file
   in a repository.
2. `POST /claim`. On `204`, wait `POLL_IDLE_MS` (30 seconds; after ten `204`s in a row, 2 minutes; back to 30
   seconds after a job) and go to 2.
3. On `200`, note `leaseRemainingMs` against the worker's own steady clock, and start a heartbeat every
   `heartbeatEveryMs`. If a heartbeat gets `409` or `404`, stop the model call and go to 2.
4. Send `job.request` to the local model as one `/v1/chat/completions` request, with **no tools**, and the
   `maxTokens`, `temperature` and `responseFormat` given.
5. Make a `resultId`, send `POST /jobs/{id}/result`. On a network error or `5xx`, retry with the **same**
   `resultId`, backing off. Keep retrying while the time left on the lease (by the steady clock, from the last
   `leaseRemainingMs`) is above zero, and then for one more attempt, because a lease that ran out but was not put
   back is still accepted. On `200`, `409` or `422`, stop the heartbeat and go to 2. A heartbeat and a try of the
   result are never on their way at the same time: each waits until the other has been answered. The site finishes
   the job before it answers the result, so a heartbeat that crossed a result would be answered `409` for a job the
   worker's own result had just finished. For the same reason, once a try of the result has been sent, a heartbeat
   answered `409` stops the heartbeat but not the tries: the result's own answer says whether the lease was lost
   (`409`) or the job was finished by this result (the stored answer again).
6. On shutdown, `POST /jobs/{id}/release` for a job in hand.

It writes a local log file of what it did (answers and timings; never the prompt, the output, the token or the API
key). That file stays on the worker's computer.

## 7. Admin routes and callers

Shapes are settled in T2; listed here so the full surface is on one page.

| Route | Role | Does |
| --- | --- | --- |
| `POST /api/cms/agentic/jobs` | editor | Enqueue a job for a queueable task whose engine is `agentic`. Takes `contentId` (and for captions the chosen `accountIds`); ignores any title or summary in the body; reads the content document and refuses `409 content-not-live` unless it is live (`isLiveContent`). Builds `request` and `target` on the site. A second enqueue for the same task and content answers `409 already-queued` with the existing job. The button is disabled while the request is out. |
| `POST /api/cms/agentic/jobs/{id}/requeue` | editor | **Queue again** for a finished job: reopens it under its ETag (`run + 1`, `attempts` and `releases` reset, the prompt rebuilt from the live content). |
| `GET /api/cms/agentic/jobs` | editor | List jobs with their status, releases and last claim time (no prompts). |
| `POST /api/cms/agentic/jobs/{id}/cancel` | editor | Cancel a `queued` job. A `claimed` job cannot be cancelled in version 1. |
| `GET /api/cms/agentic/status` | editor | The card: last seen, model, version, queue depth, oldest age, last job, and the engine per task as stored. A website that gets `404` here shows "server not updated yet". |
| `PUT /api/cms/agentic/engine` | super_admin | Write `admin_settings/agentic-engine`. Accepts only queueable tasks and `cloud` or `agentic`. |
| `POST`, `DELETE /api/cms/agentic/workers/{workerId}/token` | super_admin | Make or replace (shown once), or revoke a worker token. Revoke releases that worker's job. |

**The existing callers of `socialCaption` while its engine is `agentic`:**

- The **Generate** button calls the enqueue route above.
- **Run on cloud once** calls `generateSocialCaption` with `engineOverride: "cloud"`. Only a person's sign-in may
  send it; an agent key's request with it is refused. The draft it fills is labelled `aiEngine.id: "cloud"`.
- The **on-publish trigger** enqueues with `createdBy: "system"`, `target` frozen from `admin_config/social_autopost`
  and the content's public address, and stamps `socialCaptionJobId`, `socialCaptionQueuedAt` and
  `socialCaptionError: null` on the content document as it releases its claim.
- An **agent key's** `generateSocialCaption` call is refused with `409 agentic-engine-selected`.
- Any other call the router receives for the task without `engineOverride: "cloud"` is refused with
  `AgenticEngineSelectedError`, and so is any call when the engine document cannot be read.

**Site log lines** name the route and one code from the fixed list in ADR 0052, section 11, and nothing else: no
job, worker or lease id, no token or hash, no model name, no prompt or output.

## 8. Contract tests (T6)

Each line is one test, run against a fake worker unless it says otherwise:

1. Claim on an empty queue answers `204` and updates `lastSeenAt` (at most once a minute).
2. Claim takes the oldest queued job and answers with a lease and `leaseRemainingMs`; `target`, `createdBy`,
   `attempts` and `releases` are not in the answer.
3. A second claim by the same worker returns the same job and lease.
4. Two claims racing for one job: one gets it, the other gets the next job or `204`.
5. A lease that lapses and is swept returns the job to `queued` with `attempts` one higher.
6. The third lapse fails the job with `lease-expired`.
7. A heartbeat after `MAX_CLAIMED_MS` answers `409`.
8. A result after `leaseUntil` but before the job was put back is accepted and writes one draft.
9. A result after the job was put back (or claimed again) answers `409 lease-lost` and writes nothing.
10. The same result sent twice writes one draft and answers the same `200` both times; a `resultId` whose first
    answer was `422` gets `422` again.
11. A different `resultId` for a finished job answers `409`.
12. A result whose body names a target is written to the job's own frozen target, with its `url`, `platforms` and
    `accountIds`.
13. Output with control characters and a web address is stored without them; output that is empty after cleaning
    fails the job with `invalid-output` and writes no draft.
14. A `model` that does not match `REPORTED_NAME_PATTERN` is refused, on claim and on result.
15. A release returns the job to `queued` without adding to `attempts`; the sixth release in one run adds one.
16. A finished job's `request.messages` is empty.
17. A revoked token, an expired token, an unknown token, a badly shaped token and a missing token each answer
    `401`; the badly shaped one makes no database read.
18. Revoking a token releases that worker's job without adding to `attempts`.
19. A worker token on a content route answers `401`; an agent key on every `cms/agentic/*` and `agentic/v1/*`
    route is refused.
20. A `public: true` task cannot be given the `agentic` engine, and a task not marked `queueable` cannot either.
21. A caption job queued past 7 days becomes `expired` (a task with no `waitLimitDays` past 14), and nothing runs
    it on a cloud model.
22. The written draft carries `aiEngine` with the `ENGINE_LABELS` label, and a later save cannot change it.
23. With the engine `agentic`, the router refuses a `socialCaption` call without `engineOverride: "cloud"`, and
    refuses it when the engine document cannot be read (router unit test).
24. A source scan finds every AI call site whose feature names a queueable task going through `runOrEnqueue`, and
    `engineOverride` passed only by the Run on cloud once route.
25. An agent key's `generateSocialCaption` call under `agentic` answers `409 agentic-engine-selected` and queues
    nothing.
26. Enqueue ignores a title and summary in the body, builds the prompt from the stored content with both fenced
    (`fencePlainText` between `ARTICLE_OPEN` and `ARTICLE_CLOSE`), and refuses content that is not live.
27. A second enqueue for the same task and content answers `409 already-queued`; the trigger firing twice makes
    one job.
28. A save of the AI Engine's selection document leaves `admin_settings/agentic-engine` unchanged.
29. Under `agentic`, the trigger enqueues and writes a draft only, never a scheduled post, and stamps
    `socialCaptionJobId` on the content.
