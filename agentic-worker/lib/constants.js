/**
 * The numbers and names the worker shares with the site.
 *
 * Each one is written in the job contract (docs/architecture/agentic-ai-job-contract.md,
 * sections 1 and 6) and in the site's own code (functions/src/lib/agentic/jobs.js and
 * tokens.js). constants.test.js reads the site's files and fails when the two differ, so
 * a change on one side cannot drift away from the other unnoticed.
 */

/** The contract versions this worker can run. A job of any other version is released. */
export const CONTRACT_VERSIONS = Object.freeze([1]);

/** What the worker says it can answer in (the claim's `capabilities`). */
export const CAPABILITIES = Object.freeze(['text', 'json']);

/** The shape a reported `model` or `workerVersion` must have, or the site refuses the claim. */
export const REPORTED_NAME_PATTERN = /^[A-Za-z0-9._:/-]{1,100}$/;

/** A worker token: `hcwaw_` and 43 base64url characters (32 random bytes). */
export const WORKER_TOKEN_PATTERN = /^hcwaw_[A-Za-z0-9_-]{43}$/;

/** The job id shape the site makes (`aj-<task>-<32 hex>`). Anything else is not sent back. */
export const JOB_ID_PATTERN = /^aj-[A-Za-z0-9]{1,40}-[0-9a-f]{32}$/;

/** The lease id shape the site makes. */
export const LEASE_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

/** Wait between empty claims: 30 seconds, then 2 minutes after ten empty answers in a row. */
export const POLL_IDLE_MS = 30_000;
export const POLL_IDLE_MAX_MS = 120_000;
export const IDLE_ANSWERS_BEFORE_SLOWING = 10;

/** The heartbeat interval the contract names; the claim's `heartbeatEveryMs` is used when sane. */
export const HEARTBEAT_EVERY_MS = 60_000;

/** The longest a job may stay claimed, heartbeats included. The model call is cut off before it. */
export const MAX_CLAIMED_MS = 1_800_000;

/** The largest answer the site accepts (UTF-8 bytes). A larger one is reported as output-too-large. */
export const MAX_RESULT_BYTES = 16_384;

/** The error codes a failed result may carry, and nothing else. */
export const WORKER_ERROR_CODES = Object.freeze([
  'model-unreachable',
  'model-error',
  'model-timeout',
  'output-too-large',
  'unsupported-request',
]);

/** The reasons a release may give. */
export const RELEASE_REASONS = Object.freeze(['shutting-down', 'unsupported-contract', 'model-changed']);

/**
 * The site's API base, including the `api` route prefix: the Cloudflare host. The
 * Function App's own azurewebsites.net host refuses callers outside Cloudflare.
 */
export const DEFAULT_SITE_URL = 'https://api-azure.hybridcloudworks.com/api';

/** Names in the Windows Credential Manager (generic credentials of the signed-in user). */
export const TOKEN_TARGET = 'HCW-AgenticAI-WorkerToken';
export const MODEL_KEY_TARGET = 'HCW-AgenticAI-ModelKey';

/** Environment variables that hold the same values (for a computer without the Credential Manager). */
export const TOKEN_ENV = 'HCW_AGENTIC_WORKER_TOKEN';
export const MODEL_KEY_ENV = 'HCW_AGENTIC_MODEL_KEY';

/** The name of the scheduled task that runs the worker at sign-in on Windows. */
export const TASK_NAME = 'HCW Agentic AI worker';
