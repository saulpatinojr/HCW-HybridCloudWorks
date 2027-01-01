/**
 * Shared authenticated API utility for CMS admin calls.
 * Injects an Entra ID access token (audience = the Functions API) into all
 * requests via MSAL — see lib/entraAuth.js.
 *
 * ===========================================================================
 * WHY entraAuth IS IMPORTED DYNAMICALLY (T-736)
 * ===========================================================================
 * `import { acquireApiToken } from '@/lib/entraAuth'` was a static import, and
 * entraAuth imports `@azure/msal-browser`. Any module that imports anything
 * from this file therefore dragged 236 kB of MSAL into its chunk — including
 * `useGenerateCuratedImages`, which is on the public `/:provider/news` route.
 * So an anonymous visitor downloaded and executed MSAL to look at a news grid.
 *
 * That hook's own header claims its role gate "stops the hook dragging MSAL
 * onto the critical path of a public page". The runtime gate does work; the
 * module graph never followed it, because a static import is resolved before
 * any gate runs.
 *
 * The import moves inside `authedFetch`, which is already `async` and already
 * awaits the token — so no caller signature changes and no call site needs to
 * know. MSAL now loads when the first authenticated request is made, which on
 * a public route is never.
 *
 * Keep it dynamic. A static `import` of entraAuth anywhere in this file's
 * graph silently undoes this, with no test failure and no visible symptom
 * beyond a slower public page — which is exactly how it got here.
 * `msal-not-on-public-routes.test.js` is what actually holds the line.
 */
import { requireFunctionsBase } from '@/lib/functionsBase';
import { noteWrite } from '@/lib/writeEvents';

const DEFAULT_TIMEOUT_MS = 20000;
const FUNCTION_TIMEOUT_MS = {
  'cms/brain/ask': 95000,
  // The Bee view (ADR 0058) reads Bee live. The waiting list may read five pages of
  // conversations and then the held voice notes, each call at most 10 s (lib/bee/client.js);
  // Collect now starts nothing new after 25 s. Neither is retried.
  'cms/brain/bee/waiting': 65000,
  'cms/brain/bee/collect': 65000,
  generateReviewerDigestManual: 30000,
  deleteRejectedContent: 90000,
  // One apply removes a label from up to 200 pieces, one write and one audit row each.
  cleanLegacyStatusLabels: 90000,
  generateArticleDraft: 90000,
  createContentFromRecording: 90000,
  // A cover made while the page waits: a text model plans it (15 s at most,
  // functions/src/lib/cover-style/brief.js COVER_PLAN_BUDGET_MS), then the image
  // model draws it. In a style pack the plan may take 22 s (style-packs/plan.js
  // PACK_PLAN_BUDGET_MS) and the site draws it itself. sync-budgets.test.js in functions holds these above that. Not
  // retried: a second request makes, and bills, a second picture.
  generatePreviewImages: 60000,
  generateReviewHeroImage: 60000,
  'cms/image-prompts/sample': 60000,
  // A batch of articles each fetching its body images (15 s per image, four
  // at a time) — sized with the Function host's 230 s cap, not the default.
  'cms/content/rehost-images': 200000,
  // The Drafts page's Paste or upload card: one file of at most ~272 KB parsed and
  // written once, plus a title lookup and a published-title lookup. Above the
  // default so a slow store answers instead of timing out; not retried, as the
  // title-derived id makes a repeat harmless but an extra audit row.
  'cms/drafts/from-markdown': 45000,
  // The AI button beside Title and Subtitle on Drafts: one model call inside the
  // server's 45 s (cms/drafts-suggest.js SUGGEST_HTTP_BUDGET_MS). Not retried.
  'cms/drafts/suggest': 55000,
  // Lab start counts for the Labs hub Dashboard card: a point read and one
  // query over a small container. Above the default so a slow store answers
  // instead of a client-side timeout; a plain read, not retried.
  'cms/labs/starts': 30000,
  // The read-only check of the older article store (ADR 0064): every old record and the
  // articles like it. The server stops at 60 s (cms/old-articles/progress.js LIMITS) and
  // answers what it has; old-articles.test.js in functions holds this above that. Not retried.
  'cms/old-articles/check': 75000,
  // Deletes up to 25 old records, each read and deleted on its own. Safe to send again, and not retried.
  'cms/old-articles/delete': 45000,
  // The ElevenLabs live check: an account read, one Text to Dialogue request
  // with its own retries, an upload and a second read. Deliberately absent
  // from SAFE_RETRY_FUNCTIONS: a client retry would render, and bill, twice.
  'cms/podcast/elevenlabs/sample': 120000,
  // The AI engine's Test and Playground (ADR 0033). The server caps the Test
  // at 45 s (proxy.js TEST_TIMEOUT_MS) and a Playground call at the
  // provider's own 120 s chat timeout; the client sits above each so the
  // server's named error arrives instead of a client-side "timed out".
  // Before this both ran under the 20 s default and a slow provider's
  // answer was discarded while its spinner kept turning.
  testAiProvider: 50000,
  // Provider lists run together with a 20 s budget each; allow the catalogue write.
  'cms/ai-model-catalog/refresh': 35000,
  aiProxy: 125000,
  // The MCP OAuth callback: the code exchange (8 s cap) and then the same
  // tool sync Sync tools runs (30 s cap, SSE 25 s), in one request. Under
  // the 20 s default a slow sync would read as a failed sign-in.
  'cms/mcp/oauth/complete': 60000,
  // Forge Studio's AI actions: the handler runs under a 90 s budget
  // (forge-studio/assist.js FORGE_ASSIST_HTTP_BUDGET_MS); sync-budgets.test.js in
  // functions pins this value above it.
  'cms/forge/assist': 95000,
  // The Doc vault's list (which first clears expired Trash) and its adds: a
  // paste, or one uploaded file of at most ~272 KB, found by title, archived
  // and written, so more than one store round trip. Above the default so a slow
  // store answers instead of timing out; not retried, as adding the same text
  // again writes nothing new. Routes with an id stay on the default.
  'cms/doc-vault': 45000,
  'cms/doc-vault/upload': 45000,
  // A file stored in the vault as a document of its own: up to 20 MB, sent as
  // about 26.7 MB of base64. Not retried, like an attached file below.
  'cms/doc-vault/files': 120000,
  // Renaming a folder of the owner's own moves its documents, at most 100 a
  // request and none started after 20 s (RENAME_BUDGET_MS in the server's
  // doc-vault/folder-rename.js), so the browser waits 45 s. The page asks
  // again while documents are left; asking again never moves one twice.
  'cms/doc-vault/folders/rename': 45000,
  // The Calendar Alerts list, read by the sign-in pop-up after the portal has
  // drawn (and the page's Add, which shares the route): one document read, and
  // at most five conditional writes. Under the default so a slow store becomes
  // the pop-up's small "could not be loaded" notice, not a wait that outlasts
  // the admin's patience. Edit, snooze and delete use the per-alert route
  // and the default.
  'cms/calendar-alerts': 10000,
  // Speaking → Events to apply to (#1823). Opening the tab or pressing
  // Refresh may make the server read the outside directory: up to seven
  // requests of at most 8 s each, one after another
  // (functions/src/lib/community-days/client.js), though one or two is the
  // usual case. Above the default so a slow directory answers instead of
  // timing out. Not retried: the server keeps its own copy and its own waits.
  'cms/community-days/events': 60000,
  'cms/community-days/refresh': 60000,
  // The Networking page (#1905). Each call the server makes to Cloudflare
  // may take up to 15 s (functions/src/lib/cloudflare/client.js). The status
  // reads the zone and then four reads side by side (about 30 s at worst);
  // a purge reads the zone and then purges. The DNS route lists one page of
  // records (#1907) or adds a record; either is at most two calls (the zone
  // check or lookup, then the page or the change). None of these is
  // retried: a write sent twice would change twice.
  'cms/cloudflare/status': 35000,
  'cms/cloudflare/purge': 35000,
  'cms/cloudflare/dns': 50000,
  // A bulk action on gallery pictures. A permanent delete checks every page and record for
  // each picture first, so it is sent a few at a time (lib/bulkDeleteImages.js). Not retried.
  'cms/images/bulk': 60000,
  // Style packs on Image prompts: a zip of at most 5 MB, sent as about 6.7 MB of base64, checked and
  // drawn once before it is kept. Not retried.
  'cms/style-packs': 60000,
  // The Security findings tab: the server may take 15 s to sign in to Aikido,
  // 30 s to read the open issues and 30 s for the workspace's name (75 s at
  // worst, lib/security-findings/); the client waits a little longer.
  'cms/security-findings': 80000,
  // The Agent vault page (ADR 0057). Each call the server makes to the lab host may take 15 s
  // (functions/src/lib/agent-notes/client.js), one after another: about 60 s at worst for the page
  // and 90 s for a save with its read back. The browser waits a little longer, so the server's own
  // answer arrives. Not retried: a save sent twice would be refused the second time.
  'cms/agent-notes': 65000,
  'cms/agent-notes/note': 95000,
  'cms/agent-notes/switches': 35000,
  // "Activate now" (ADR 0059): Key Vault, then the service's own check (30 s at most for a model),
  // and the same again for the previous key when the new one is refused. Not retried: the server
  // refuses a second run of the same key while the first is going.
  'cms/secrets/activation': 98000,
};
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);
const SAFE_RETRY_FUNCTIONS = new Set([
  'generateReviewerDigestManual',
  'deleteRejectedContent',
  'listContentItems',
  'aiStackReadiness',
]);

/**
 * Timeouts for routes whose path carries an id, matched by shape. Completing
 * an interview upload commits up to 125 blocks and then reads the whole
 * committed recording back to check its SHA-256 (functions/src/lib/interviews/
 * upload.js), which for 500 MiB is far past the default; sized under the
 * Function host's 230 s cap. Not retried: a second completion answers 409.
 */
const PATTERN_TIMEOUT_MS = [
  // One conversation read live from Bee, and saved on Keep.
  [/^cms\/brain\/bee\/(conversations|voice-notes)\/[^/]+$/, 30000],
  [/^cms\/interviews\/uploads\/[^/]+\/complete$/, 200000],
  // A Cloudflare change makes three calls of up to 15 s each, one after the
  // other: the zone check, the read of the current value (or, for a phase,
  // its version), and the change itself (#1905). Not retried.
  [/^cms\/cloudflare\/settings\/[^/]+$/, 50000],
  [/^cms\/cloudflare\/dns\/[^/]+$/, 50000],
  [/^cms\/cloudflare\/rulesets\/phases\/[^/]+$/, 50000],
  // A Doc vault attached file: up to 20 MB each way (about 26.7 MB as the
  // base64 an upload sends), over a slow uplink. Not retried: an upload sent
  // twice would attach the file twice.
  [/^cms\/doc-vault\/[^/]+\/attachments(\/[^/]+)?$/, 120000],
  // A session's sheet PDF: up to 10 MB each way (about 13.3 MB as the base64
  // an upload sends), over a slow uplink. Not retried.
  [/^cms\/session-catalog\/[^/]+\/sheet$/, 120000],
  // Reading one stored document to suggest values for a form: the server
  // fetches the file, reads it and asks a model, all inside 50 s
  // (SCAN_HTTP_BUDGET_MS in the server's doc-vault/scan.js), so the browser
  // waits 60 s. Not retried: each try is a model call and counts against the
  // day's cap.
  [/^cms\/doc-vault\/[^/]+\/scan$/, 60000],
  // A style pack's sample pictures, up to nine of them drawn while the page waits.
  [/^cms\/style-packs\/[^/]+\/preview$/, 45000],
  // "Write notes with AI" on a stored file: the same shape of work, under the
  // same 50 s on the server (NOTES_HTTP_BUDGET_MS in doc-vault/notes.js).
  [/^cms\/doc-vault\/[^/]+\/notes$/, 60000],
];

export function timeoutForFunction(fnName) {
  // The route alone decides: `cms/cloudflare/dns?zone=…&page=2` waits as
  // long as `cms/cloudflare/dns` (#1907). This also gives the Doc vault's
  // trash list (`cms/doc-vault?view=trash`) the `cms/doc-vault` wait, 45 s,
  // where it had the 20 s default before.
  const [route] = String(fnName).split('?');
  if (FUNCTION_TIMEOUT_MS[route]) return FUNCTION_TIMEOUT_MS[route];
  const matched = PATTERN_TIMEOUT_MS.find(([pattern]) => pattern.test(route));
  return matched ? matched[1] : DEFAULT_TIMEOUT_MS;
}

/**
 * Build the full endpoint URL for an Azure Functions route.
 * @param {string} fnName - Route name (e.g. 'submitContentUrls', 'cms/content')
 * @returns {string} Full URL
 */
export function getEndpoint(fnName) {
  return `${requireFunctionsBase(fnName)}/${fnName}`;
}

/**
 * Fetch with a function-aware timeout via AbortController.
 * @param {string} url
 * @param {RequestInit} options
 * @param {number} timeoutMs
 * @param {string} fnName
 * @returns {Promise<Response>}
 */
async function fetchWithTimeout(url, options, timeoutMs, fnName) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(
        `${fnName} timed out after ${Math.round(timeoutMs / 1000)}s (${url}). This may indicate slow backend processing or a temporary network issue.`
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Pull the RFC 6750 parameters out of a `WWW-Authenticate` header.
 *
 * The API says why it refused a request (#517), and the reason is the
 * difference between "sign in again" and "someone has to fix a setting".
 * Exported so it can be tested without a network.
 *
 * Returns `{}` for a missing, non-Bearer or unparseable header — a caller that
 * learns nothing should behave as it did before the header existed, not throw.
 *
 * @param {string|null|undefined} header
 * @returns {{error?: string, error_description?: string, realm?: string, claims?: string}}
 */
export function parseWwwAuthenticate(header) {
  const value = typeof header === 'string' ? header.trim() : '';
  if (!/^Bearer\b/i.test(value)) return {};

  const params = {};
  // Quoted values only, escaped characters included — the RFC 7235
  // quoted-string, which is what Entra and this API both emit.
  //
  // THIS IS ONE HALF OF A PAIR. `quoteString` in the API's require-role.js
  // escapes `\` and `"` on the way out; this unescapes them on the way in, and
  // the two must agree or a description arrives mangled. An earlier version of
  // each stripped instead, and stripping is lossy in a way that looks like
  // success.
  //
  // A token68 or unquoted parameter yields nothing rather than a half-guess:
  // a parser that drops half a value is worse than one that drops all of it,
  // because half a value still reads as complete.
  const pattern = /([a-z_]+)="((?:[^"\\]|\\.)*)"/gi;
  let match = pattern.exec(value);
  while (match !== null) {
    params[match[1].toLowerCase()] = match[2].replace(/\\(.)/g, '$1');
    match = pattern.exec(value);
  }
  return params;
}

/**
 * How long a rate-limited route asks the caller to wait, and the route's
 * machine-readable reason, when the refusal body gave them (the Mailing List
 * routes answer a Resend 429 with `retryAfterSeconds`, #504). Read from the
 * body because a cross-origin `Retry-After` header is not exposed to the page.
 */
function attachRefusalHints(error, errData) {
  if (Number.isFinite(errData?.retryAfterSeconds) && errData.retryAfterSeconds > 0) {
    error.retryAfterSeconds = errData.retryAfterSeconds;
  }
  if (typeof errData?.code === 'string') error.code = errData.code;
  // Which application a program has already (APPLICATION_EXISTS), so the page opens it.
  if (typeof errData?.applicationId === 'string') error.applicationId = errData.applicationId;
  // Which piece a create found already there ("Duplicate content detected"),
  // so the page can offer to open it and not make a second one.
  if (typeof errData?.existingId === 'string') error.existingId = errData.existingId;
  // The entries a pass could belong to (CHOOSE_CERTIFICATION, the Cert tracker), so the dialog can ask which.
  if (Array.isArray(errData?.certifications)) error.certifications = errData.certifications;
  // Why a chosen newsletter template cannot be used (TEMPLATE_UNUSABLE): the
  // refusal's sentence points at this field instead of repeating it (#2049).
  if (typeof errData?.templateProblem?.message === 'string') {
    error.templateProblem = { message: errData.templateProblem.message };
  }
}

/** A correlation id in a shape that cannot carry a sentence: an invocation id, a UUID, a traceparent. */
const CORRELATION_SHAPE = /^[A-Za-z0-9._:-]{1,128}$/;

/**
 * The reference a failure answer carries (#945). Since the API stopped
 * returning a provider's or the store's own words, a failed call names
 * itself with a safe sentence and `correlationId`, the id of the server's
 * content-free log line. Shown beside the sentence, it is what the owner
 * looks up; anything not shaped like an id is ignored.
 *
 * @param {unknown} errData - the parsed error body
 * @returns {string | null}
 */
function correlationOf(errData) {
  const id = errData?.correlationId;
  return typeof id === 'string' && CORRELATION_SHAPE.test(id) ? id : null;
}

/**
 * Authenticated fetch wrapper.
 * Automatically injects an Entra Bearer token from MSAL's cache, which MSAL
 * renews on its own once the cached token has expired.
 * Retries once on transient 429/5xx failures with a 2-second backoff.
 *
 * @param {string} fnName - Azure Functions route name
 * @param {object} options - fetch options (method, body, etc.), plus:
 *   `token`: a bearer token the caller has ALREADY acquired. When given, no
 *   acquisition happens here — the Admin Diagnostics page needs the token it
 *   decodes and the token it sends to be one acquisition, and a
 *   caller-supplied Authorization header alone did not achieve that (the
 *   acquisition still ran). Nothing else should need this; every other
 *   caller wants the acquisition.
 *   `freshToken`: acquire with a forced refresh, for a caller that wants a
 *   token newer than the cache holds. getCurrentAdminStatus used to force one
 *   on every call so a just-granted App Role showed at once — and every
 *   mounted instance of useAdminAuth paid a round trip to Entra for it
 *   (AP-F12, #936). The hook asks for it on an explicit re-check only; a page
 *   load takes the cached token, renewed by MSAL when it has actually expired.
 * @returns {Promise<Response>}
 */
export async function authedFetch(
  fnName,
  { token: presetToken, freshToken = false, ...options } = {}
) {
  let token = presetToken;
  if (!token) {
    // Throws 'Not authenticated. Please sign in.' with no active account —
    // same contract as the Firebase version.
    const { acquireApiToken } = await import('@/lib/entraAuth');
    token = await acquireApiToken({ forceRefresh: Boolean(freshToken) });
  }
  const url = getEndpoint(fnName);

  // Caller headers first, Authorization LAST, and any Authorization the caller
  // supplied is dropped on the way in. The previous order let a caller's
  // header silently replace the token this function had just acquired; the
  // only sanctioned way to change what is sent is the `token` option above.
  const callerHeaders = Object.fromEntries(
    Object.entries(options.headers || {}).filter(([name]) => name.toLowerCase() !== 'authorization')
  );
  const headers = {
    'Content-Type': 'application/json',
    ...callerHeaders,
    Authorization: `Bearer ${token}`,
  };

  const timeoutMs = timeoutForFunction(fnName);
  const shouldRetry = SAFE_RETRY_FUNCTIONS.has(fnName);
  const attemptFetch = () => fetchWithTimeout(url, { ...options, headers }, timeoutMs, fnName);

  let res;
  try {
    res = await attemptFetch();
  } catch (err) {
    if (!shouldRetry) throw err;
    await new Promise((resolve) => setTimeout(resolve, 1200));
    res = await attemptFetch();
  }

  if (shouldRetry && !res.ok && RETRYABLE_STATUSES.has(res.status)) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    res = await attemptFetch();
  }

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw callError(fnName, res, errData);
  }

  return res;
}

/**
 * The Error a failed call throws: the API's sentence, the cause it put
 * beside it, any details and the correlation reference, with the status, the
 * function name, the refusal hints and the parsed challenge as properties.
 *
 * @param {string} fnName - the route that was called
 * @param {Response} res - the failed response
 * @param {object} errData - the parsed body, `{}` when it was not JSON
 * @returns {Error}
 */
function callError(fnName, res, errData) {
  const detailText = errData?.details ? ` Details: ${JSON.stringify(errData.details)}` : '';
  // `message` is where the API puts the actual cause. Several handlers
  // answer `{ error: 'Failed to generate caption', message: <why> }`, and
  // this used to throw only `error` — so the Social hub toast read "Failed
  // to generate caption" and nothing else while the sentence that named the
  // real problem was discarded one line away. The same shape that cost
  // #358 two days on Publer, reproduced inside this client (#498).
  const cause =
    typeof errData?.message === 'string' &&
    errData.message.trim() &&
    errData.message !== errData.error
      ? ` — ${errData.message.trim()}`
      : '';
  // The reference last, so a toast that shows `err.message` gives the owner
  // the id that finds the server's log line (#945).
  const reference = correlationOf(errData);
  const error = new Error(
    (errData.error || `${fnName} failed with HTTP ${res.status}. Try again or check the logs.`) +
      cause +
      detailText +
      (reference ? ` (reference ${reference})` : '')
  );
  if (reference) error.correlationId = reference;
  // The status code, kept on the error rather than flattened into prose.
  // Without it every failure looks the same to a caller, and useAdminAuth
  // could not tell "the server says you are not an admin" from "the server
  // rejected the token" — which is how an expired session rendered as
  // Access Denied with an offer to re-provision the owner (#503). Callers
  // that only show `err.message` are unaffected; a thrown Error with extra
  // own-properties behaves exactly as before.
  error.status = res.status;
  error.fnName = fnName;
  attachRefusalHints(error, errData);
  // The reason, when the API gave one (#517). `error.status` told a caller
  // that the request failed; this tells them what would fix it — and the
  // distinction matters most on a 401, where `invalid_token` means sign in
  // again and `insufficient_scope` means signing in again changes nothing.
  // Readable cross-origin only because cors.js names it in
  // Access-Control-Expose-Headers.
  error.wwwAuthenticate = parseWwwAuthenticate(res.headers?.get?.('www-authenticate'));
  return error;
}

/**
 * POST JSON to an authenticated Azure Functions route.
 * @param {string} fnName - Azure Functions route name
 * @param {object} body - JSON payload
 * @returns {Promise<object>} Parsed JSON response
 */
export async function postJSON(fnName, body) {
  const res = await authedFetch(fnName, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  noteWrite(fnName);
  return res.json();
}

/** How long one raw-bytes PUT may take: a 4 MiB block over a slow uplink. */
export const PUT_BYTES_TIMEOUT_MS = 60000;

/**
 * PUT a raw body (not JSON) to an authenticated route: one block of an
 * interview recording (ADR 0040, D1 and D7), `PUT
 * cms/interviews/uploads/{uploadId}/blocks/{index}`.
 *
 * Differences from `authedFetch`, each on purpose:
 *   - `Content-Type: application/octet-stream`, because the body is bytes the
 *     server reads with `request.arrayBuffer()`. The route never trusts this
 *     type; the session the upload opened carries the audio type.
 *   - `Content-Length` is not set here. A page cannot set it (the browser
 *     treats it as a forbidden header and drops it); the browser writes the
 *     exact length of an ArrayBuffer or Blob body itself, and the route
 *     requires it and checks it against the block's expected size.
 *   - One attempt and a 60-second timeout. The caller
 *     (lib/interviewUpload.js) decides what is retried, because a block is
 *     idempotent and a refusal such as `INTERVIEW_DELETED` must not be.
 *   - Authorization is the token acquired here and nothing a caller passes.
 *
 * Throws the same Error `authedFetch` does on a non-2xx answer (status,
 * code, correlation id), and resolves to the parsed JSON answer, or `{}` when
 * the answer has no JSON body.
 *
 * @param {string} fnName - route path after the API base
 * @param {ArrayBuffer | Blob | Uint8Array} body
 * @param {{ headers?: Record<string, string>, signal?: AbortSignal }} [options]
 * @returns {Promise<object>}
 */
export async function putBytes(fnName, body, { headers, signal } = {}) {
  const stoppedError = () =>
    Object.assign(new Error('The upload was stopped.'), { code: 'ABORTED' });
  // An abort that happened before this call fires no event later, so it is
  // checked here and again just before the request, as well as listened for.
  if (signal?.aborted) throw stoppedError();
  const { acquireApiToken } = await import('@/lib/entraAuth');
  const token = await acquireApiToken({ forceRefresh: false });
  const url = getEndpoint(fnName);
  const callerHeaders = Object.fromEntries(
    Object.entries(headers || {}).filter(
      ([name]) => !['authorization', 'content-type', 'content-length'].includes(name.toLowerCase())
    )
  );
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PUT_BYTES_TIMEOUT_MS);
  const stop = () => controller.abort();
  signal?.addEventListener?.('abort', stop, { once: true });
  if (signal?.aborted) controller.abort();
  let res;
  try {
    res = await fetch(url, {
      method: 'PUT',
      body,
      headers: {
        ...callerHeaders,
        'Content-Type': 'application/octet-stream',
        Authorization: `Bearer ${token}`,
      },
      signal: controller.signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      if (signal?.aborted) throw stoppedError();
      throw new Error(
        `${fnName} timed out after ${Math.round(PUT_BYTES_TIMEOUT_MS / 1000)}s. Check the connection and try again.`
      );
    }
    throw err;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener?.('abort', stop);
  }
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw callError(fnName, res, errData);
  }
  return res.json().catch(() => ({}));
}

/**
 * GET an authenticated REST route (e.g. 'cms/certifications').
 * @param {string} fnName - route path after the API base
 * @returns {Promise<object>} Parsed JSON response
 */
export async function getJSON(fnName, options = {}) {
  // `options` reaches authedFetch unchanged, so `token` (a pre-acquired
  // bearer token — see authedFetch) works here too.
  const res = await authedFetch(fnName, { ...options, method: 'GET' });
  return res.json();
}

/**
 * GET /api/cms/content with its filters as the list route reads them
 * (functions/src/lib/cms-content.js buildListQuery): `search` matches titles
 * and summaries (#1178), and `status`, `live`, `type`, `kind`, `ideaOrigin`,
 * `sort` and `limit` as there. Empty values are left off the query. Resolves
 * to the items, in the admin snapshot projection.
 * @param {Record<string, string|number|boolean|undefined>} [params]
 * @returns {Promise<object[]>}
 */
export async function listContentItems(params = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  }
  const qs = query.toString();
  const res = await getJSON(qs ? `cms/content?${qs}` : 'cms/content');
  return res.items || [];
}

/**
 * Send JSON to an authenticated REST route with an explicit method
 * (PATCH/PUT/DELETE). Omit body for body-less requests.
 * @param {string} fnName - route path after the API base
 * @param {string} method - HTTP method
 * @param {object} [body] - JSON payload
 * @param {{ headers?: Record<string, string> }} [options] - extra request
 *   headers, such as the If-Match a Platform settings save sends (#946). A
 *   cross-origin header must also be in the API's CORS allowlist
 *   (functions/src/lib/auth/cors.js); Authorization is never taken from here.
 * @returns {Promise<object>} Parsed JSON response
 */
export async function sendJSON(fnName, method, body, { headers } = {}) {
  const res = await authedFetch(fnName, {
    method,
    ...(headers ? { headers } : {}),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  noteWrite(fnName);
  return res.json();
}
