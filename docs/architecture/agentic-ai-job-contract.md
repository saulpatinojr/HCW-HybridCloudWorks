# Agentic AI job contract

**Status:** Proposed, with [ADR 0052](../decisions/0052-agentic-ai-local-worker.md). Nothing here is built yet.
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
- **Idempotent** means doing it twice has the same effect as doing it once.

All examples use made-up values. Ids that look like `00000000-0000-0000-0000-000000000001` are placeholders.

## 1. Constants

| Name | Value | Meaning |
| --- | --- | --- |
| `LEASE_MS` | 300 000 (5 minutes) | How long a claim or a heartbeat holds a job. |
| `HEARTBEAT_EVERY_MS` | 60 000 (1 minute) | How often the worker sends a heartbeat while it works. |
| `MAX_CLAIMED_MS` | 1 800 000 (30 minutes) | The longest a job may stay claimed, heartbeats included. |
| `MAX_ATTEMPTS` | 3 | Lapsed leases allowed before the job fails. |
| `WAIT_LIMIT_DAYS` | 14 | How long a job may stay queued before it is `expired` (open question in ADR 0052). |
| `KEEP_FINISHED_DAYS` | 30 | Time-to-live of a finished job document. |
| `POLL_IDLE_MS` | 30 000, rising to 120 000 | Worker's wait between empty claims (section 6). |
| `MAX_PAYLOAD_BYTES` | 32 768 | Largest `request` a job may carry (JSON bytes). |
| `MAX_RESULT_BYTES` | 16 384 | Largest `output` a worker may send (UTF-8 bytes). |
| `RATE_LIMIT_PER_MIN` | 30 | Requests per minute per worker token. |
| `TOKEN_LIFETIME_DAYS` | 180 | Worker token lifetime; renewed by hand. |

## 2. The job document

Stored in the Cosmos DB container `agentic_jobs`, partition key `/id`.

```json
{
  "id": "00000000-0000-0000-0000-000000000001",
  "contractVersion": 1,
  "task": "socialCaption",
  "status": "queued",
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
  "target": { "kind": "social_posts", "contentId": "content-example" },
  "attempts": 0,
  "claim": null,
  "result": null,
  "finishedAt": null,
  "ttl": -1
}
```

| Field | Set by | Rules |
| --- | --- | --- |
| `id` | site, at enqueue | A random UUID. |
| `contractVersion` | site | `1` for this page. A worker that does not know the version releases the job (section 4.4). |
| `task` | site | A key of `tasks.js` marked `queueable: true`. Never a `public: true` task. |
| `status` | site | `queued`, `claimed`, `succeeded`, `failed`, `cancelled` or `expired`. |
| `createdBy` | site | The admin's user id, or `system` for a trigger. Never sent to the worker. |
| `request` | site | The whole chat request, built on the site; text from content is fenced as data. `responseFormat` is `text` or `json`. |
| `target` | site | Where the answer goes. **Never sent to the worker, never read from the worker.** |
| `attempts` | site | Lapsed leases so far. |
| `claim` | site | `null`, or `{ workerId, leaseId, claimedAt, leaseUntil }` while claimed. |
| `result` | site | `null`, or what was stored when the job finished (section 4.3). |
| `ttl` | site | `-1` (keep) until finished, then `KEEP_FINISHED_DAYS` in seconds. |

**Every change to a job document is a conditional write** on its `_etag` (`ifMatch`). A `412` from Cosmos means
someone else changed it first: re-read and decide again, never overwrite.

## 3. Who may do what

| Caller | Credential | May |
| --- | --- | --- |
| Worker | Worker token, `Authorization: Bearer hcwaw_...` | The four routes in section 4, and nothing else. |
| Admin (`editor` or above) | Entra sign-in | Enqueue a job for a queueable task; list jobs; cancel a queued job. |
| Admin (`super_admin`) | Entra sign-in | Make, replace and revoke a worker token; set a task's engine. |

A worker token on any other route gets `401`. An admin sign-in on a worker route gets `401`. A revoked or unknown
token gets `401` with no hint which.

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

Answers:

- **`200 OK`**, a job is now held by this worker:

  ```json
  {
    "job": {
      "id": "00000000-0000-0000-0000-000000000001",
      "contractVersion": 1,
      "task": "socialCaption",
      "request": { "messages": [], "maxTokens": 400, "temperature": 0.7, "responseFormat": "text" }
    },
    "lease": { "leaseId": "lease-example", "leaseUntil": "2026-12-21T08:05:00Z" },
    "heartbeatEveryMs": 60000
  }
  ```

  `target`, `createdBy` and `attempts` are not sent.
- **`204 No Content`**: nothing to do. Ask again later (section 6).

What the site does:

1. Records that the worker is alive: `lastSeenAt`, `model`, `workerVersion` on its `admin_config` status
   document, written **at most once a minute** unless `model` or `workerVersion` changed.
2. Returns any job whose `leaseUntil` has passed to `queued` (`attempts + 1`, `claim: null`), or to `failed` with
   `result.error.code: "lease-expired"` once `attempts` reaches `MAX_ATTEMPTS`.
3. If this worker already holds a job with a live lease, returns **that job and lease again**, unchanged. One job
   at a time per worker.
4. Otherwise takes the oldest `queued` job whose `contractVersion` is in `contractVersions` and whose task's needs
   are in `capabilities`, and writes `status: "claimed"` and a new `claim` with `ifMatch`. On `412` it tries the
   next job; after five `412`s in one call it answers `204`.

### 4.2 `POST /jobs/{id}/heartbeat`

Request: `{ "leaseId": "lease-example" }`

- **`200 OK`** `{ "leaseUntil": "2026-12-21T08:06:00Z" }`: the lease now ends `LEASE_MS` from now, but never later
  than `claimedAt + MAX_CLAIMED_MS`.
- **`409 Conflict`** `{ "error": "lease-lost" }`: the job is not claimed under this `leaseId` (it lapsed, was
  cancelled, or `MAX_CLAIMED_MS` has passed). The worker **stops working on it**, sends no result and claims
  again.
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
`unsupported-request`. No free text: a worker's error message could carry the worker's computer's paths or the model's
output, and the site's log lines are content-free.

`resultId` is a UUID the worker makes **once per attempt** and keeps until it gets a final answer, so a retry
after a lost answer sends the same one.

Answers, in the order the site checks:

| Situation | Answer | Effect |
| --- | --- | --- |
| Job already finished with this same `resultId` | `200 OK`, the same body as the first time | None. Idempotent. |
| Job already finished with another `resultId` | `409 Conflict` `{ "error": "already-finished" }` | None. |
| Job not claimed under this `leaseId` | `409 Conflict` `{ "error": "lease-lost" }` | None; the result is thrown away. |
| `output` empty, over `MAX_RESULT_BYTES`, or not valid JSON for a `json` task | `422` `{ "error": "invalid-output" }` | Job becomes `failed` with that code. |
| Accepted `succeeded` | `200 OK` `{ "status": "succeeded", "draft": { "kind": "social_posts", "id": "..." } }` | The draft is written (section 5), then the job is `succeeded`. |
| Accepted `failed` | `200 OK` `{ "status": "failed" }` | Job becomes `failed`; no draft. |

The draft and the job's finish are two writes. The draft's id is worked out from the job id, so if the site fails
between them, the worker's retry with the same `resultId` finds the draft already there and finishes the job,
without a second draft. Any target or record id in the worker's body is ignored.

What is stored in the job's `result`: `resultId`, `status`, `model`, `usage`, `error.code`, and on success the
draft's kind and id. The output text itself is stored on the draft, not kept twice.

### 4.4 `POST /jobs/{id}/release`

Request: `{ "leaseId": "lease-example", "reason": "shutting-down" }`

`reason` is one of `shutting-down`, `unsupported-contract`, `model-changed`.

- **`200 OK`**: the job is `queued` again at once, `claim: null`. A release does **not** add to `attempts`, so a
  worker computer that is shut down cleanly never uses up a job's tries.
- **`409 Conflict`** `{ "error": "lease-lost" }`: nothing to release.

## 5. What a successful job writes

For `task: "socialCaption"` and `target.kind: "social_posts"`:

- One `social_posts` document, id worked out from the job id, with `status: "draft"`, `syncOrigin: "system"`, the
  caption text, the content it is about from `target.contentId`, and the label:

  ```json
  {
    "aiEngine": {
      "id": "agentic",
      "label": "Agentic AI (local)",
      "model": "example-local-model",
      "workerId": "wkr-example",
      "jobId": "00000000-0000-0000-0000-000000000001",
      "completedAt": "2026-12-21T08:00:42Z"
    }
  }
  ```

- One AI usage row with `provider: "agentic"`, `feature: "socialCaption"`, the token counts and a cost of `0`.
- Nothing is sent to Publer, scheduled, published or deleted.

A new queueable task adds one row to the table of writers (`target.kind` → the function that writes its draft)
and one contract test; the worker does not change.

## 6. The worker's loop

The worker (T4) does exactly this:

1. On start, read its config: the site's address, the local model's base URL and the model name. **Refuse to start
   unless the base URL's host is `localhost`, `127.0.0.1` or `::1`.** Read the worker token and the Unsloth API key
   from the operating system's protected credential store (or an environment variable); never from a file in a repository.
2. `POST /claim`. On `204`, wait `POLL_IDLE_MS` (30 seconds; after ten `204`s in a row, 2 minutes; back to 30
   seconds after a job) and go to 2.
3. On `200`, start a heartbeat every `heartbeatEveryMs`. If a heartbeat gets `409` or `404`, stop the model call
   and go to 2.
4. Send `job.request` to the local model as one `/v1/chat/completions` request, with **no tools**, and the
   `maxTokens`, `temperature` and `responseFormat` given.
5. Make a `resultId`, send `POST /jobs/{id}/result`. On a network error or `5xx`, retry with the **same**
   `resultId`, backing off, for as long as the lease could still be live. On `200`, `409` or `422`, stop the
   heartbeat and go to 2.
6. On shutdown, `POST /jobs/{id}/release` for a job in hand.

It writes a local log file of what it did (job ids, answers, timings, never the prompt, the output, the token or
the API key).

## 7. Admin routes (summary)

Shapes are settled in T2; listed here so the full surface is on one page.

| Route | Role | Does |
| --- | --- | --- |
| `POST /api/cms/agentic/jobs` | editor | Enqueue a job for a queueable task whose engine is `agentic`. Builds `request` and `target` on the site. |
| `GET /api/cms/agentic/jobs` | editor | List jobs with their status (no prompts). |
| `POST /api/cms/agentic/jobs/{id}/cancel` | editor | Cancel a `queued` job. A `claimed` job cannot be cancelled in version 1. |
| `GET /api/cms/agentic/status` | editor | The card: last seen, model, version, queue depth, oldest age, last job. |
| `POST`, `DELETE /api/cms/agentic/workers/{workerId}/token` | super_admin | Make or replace (shown once), or revoke a worker token. |

## 8. Contract tests (T6)

Each line is one test, run against a fake worker:

1. Claim on an empty queue answers `204` and updates `lastSeenAt` (at most once a minute).
2. Claim takes the oldest queued job and answers with a lease; `target` and `createdBy` are not in the answer.
3. A second claim by the same worker returns the same job and lease.
4. Two claims racing for one job: one gets it, the other gets the next job or `204`.
5. A lease that lapses returns the job to `queued` with `attempts` one higher.
6. The third lapse fails the job with `lease-expired`.
7. A heartbeat after `MAX_CLAIMED_MS` answers `409`.
8. A result with a lost `leaseId` answers `409` and writes nothing.
9. The same result sent twice writes one draft and answers the same `200` both times.
10. A different `resultId` for a finished job answers `409`.
11. A result whose body names a target is written to the job's own target.
12. Invalid output fails the job with `invalid-output` and writes no draft.
13. A release returns the job to `queued` without adding to `attempts`.
14. A revoked token, an unknown token and a missing token each answer `401`.
15. A worker token on a content route answers `401`.
16. A `public: true` task cannot be given the `agentic` engine, and a task not marked `queueable` cannot either.
17. A job queued past `WAIT_LIMIT_DAYS` becomes `expired`, and nothing runs it on a cloud model.
18. The written draft carries `aiEngine` with the `ENGINE_LABELS` label, and a later save cannot change it.
