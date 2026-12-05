/**
 * The Health page's Security findings tab: Aikido's open issues for the
 * owner's workspace, read server-side and condensed. The sibling of
 * lib/code-quality/qlty-summary.js, and built the same way.
 *
 * WHAT LEAVES THIS MODULE. Counts, severities, issue types, rule names, the
 * names of the repositories, containers, domains and machines findings are in,
 * and the workspace's name. Never an issue's fix text, file path, package,
 * commit or line: the page shows where the findings are and how many, and
 * Aikido is one link away for the rest (see aikido-aggregate.js).
 *
 * HOW IT READS. Sign in with the client credentials (aikido-api.js), then
 * `GET /issues/export?filter_status=open` (scope `issues:read`), which answers
 * every open issue as one JSON array; and `GET /workspace` (scope
 * `basics:read`) for the workspace's name, which is optional: a refusal there
 * (or a timeout) leaves the name blank and the counts still show. At most MAX_ROWS issues are
 * counted (`truncated: 'rows'` says the cap was hit). The answer is cached per
 * process for CACHE_MS, successes only, so a page left open and refreshed does
 * not call Aikido each time.
 *
 * LOGGING is content-free: the route name, an HTTP status and the invocation
 * id. The client secret and the access token are only ever in Authorization
 * headers and are never logged or returned.
 */

import { readKey } from "../ai/router.js";
import {
  aikidoOrigin,
  apiBase,
  createAikidoTokenSource,
} from "./aikido-api.js";
import { minimalIssue, summarizeIssues, text } from "./aikido-aggregate.js";

export {
  SEVERITIES,
  TOP_LIMIT,
  minimalIssue,
  summarizeIssues,
} from "./aikido-aggregate.js";

export const CACHE_MS = 10 * 60 * 1000;
export const MAX_ROWS = 20_000;
const REQUEST_TIMEOUT_MS = 30_000;

const json = (status, body, headers = {}) => ({
  status,
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
});

const ref = (context) => `[invocation ${context?.invocationId ?? "unknown"}]`;

const parseJson = (body) => {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
};

/** One authenticated GET: `{ ok, status, retryAfter, data, unreadable }`. Never throws for a status. */
async function aikidoGet(fetchImpl, url, token, isShape) {
  const response = await fetchImpl(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const data = parseJson(await response.text());
  const unreadable = response.ok && !isShape(data);
  return {
    ok: response.ok && !unreadable,
    status: response.status,
    retryAfter: response.headers?.get?.("retry-after") ?? null,
    data,
    unreadable,
  };
}

/** An Aikido refusal as an HTTP answer. Logs the route, status and invocation only. */
function refused(route, result, context) {
  const status = result?.status ?? 0;
  const unreadable = result?.unreadable === true;
  context.warn?.(
    `${route} Aikido HTTP ${status}${unreadable ? " unreadable body" : ""} ${ref(context)}`,
  );
  const error = unreadable
    ? `Aikido answered ${status} with a body this route cannot read`
    : status
      ? `Aikido answered ${status}`
      : "No answer from Aikido";
  if (status !== 429) return json(502, { ok: false, status, error });
  const seconds = Number.parseInt(String(result?.retryAfter ?? ""), 10);
  const retryAfterSeconds =
    Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 3600) : 60;
  return json(
    429,
    { ok: false, status, retryAfterSeconds, error },
    { "Retry-After": String(retryAfterSeconds) },
  );
}

/**
 * Sign in, read the open issues and the workspace's name, and condense them.
 * `{ value }`, or `{ refusal }` with the answer Aikido gave.
 */
export async function readSummary(
  { fetchImpl, tokenSource, now },
  origin,
  credentials,
) {
  const signedIn = await tokenSource({ origin, ...credentials });
  if (!signedIn.ok) return { refusal: signedIn };
  const base = apiBase(origin);
  const listed = await aikidoGet(
    fetchImpl,
    `${base}/issues/export?format=json&filter_status=open`,
    signedIn.token,
    Array.isArray,
  );
  if (!listed.ok) {
    // A rotated or revoked secret: drop the token so the next read signs in again.
    if (listed.status === 401 || listed.status === 403)
      tokenSource.invalidate();
    return { refusal: listed };
  }
  // Optional: a refusal, a timeout or a network failure here only blanks the name.
  const workspace = await aikidoGet(
    fetchImpl,
    `${base}/workspace`,
    signedIn.token,
    (d) => d && typeof d === "object",
  ).catch(() => ({ ok: false }));
  const at = now().getTime();
  return {
    value: {
      workspace: { name: workspace.ok ? text(workspace.data?.name) : "" },
      dashboardUrl: origin,
      // Aikido's open-issue feed (https://help.aikido.dev/pr-and-release-gating/cli-for-pr-and-release-gating/aikido-ci-api links issues there).
      issuesUrl: `${origin}/queue`,
      ...summarizeIssues(listed.data.slice(0, MAX_ROWS).map(minimalIssue), at),
      truncated: listed.data.length > MAX_ROWS ? "rows" : false,
      fetchedAt: new Date(at).toISOString(),
    },
  };
}

const cachedAnswer = (entry) =>
  json(200, {
    ok: true,
    ...entry.value,
    cachedAt: new Date(entry.at).toISOString(),
  });

/** The "not configured" answer, naming the missing setting; null when both are set. */
function notConfigured(clientId, clientSecret, origin) {
  if (clientId && clientSecret) return null;
  const missing = clientId ? "AIKIDO_CLIENT_SECRET" : "AIKIDO_CLIENT_ID";
  return json(200, {
    ok: false,
    code: "INTEGRATION_NOT_CONFIGURED",
    error: `Aikido is not configured: ${missing} is not set`,
    dashboardUrl: origin,
  });
}

/**
 * @param {object} deps
 * @param {{ requireRole: Function }} deps.guard
 * @param {Record<string,string|undefined>} [deps.env]
 * @param {typeof fetch} [deps.fetch]
 * @param {() => Date} [deps.now]
 */
export function createSecurityFindingsHandlers({
  guard,
  env = process.env,
  fetch: fetchImpl = globalThis.fetch,
  now = () => new Date(),
}) {
  const route = "securityFindingsSummary";
  const reader = {
    fetchImpl,
    now,
    tokenSource: createAikidoTokenSource({
      fetch: fetchImpl,
      nowMs: () => now().getTime(),
    }),
  };
  let cache = null;

  async function fresh(origin, credentials, context) {
    const at = now().getTime();
    if (cache && cache.origin === origin && at - cache.at < CACHE_MS)
      return cachedAnswer(cache);
    try {
      const result = await readSummary(reader, origin, credentials);
      if (result.refusal) return refused(route, result.refusal, context);
      cache = { at, origin, value: result.value };
      return cachedAnswer(cache);
    } catch (error) {
      context.error?.(
        `${route} failed ${text(error?.name, "Error")} ${ref(context)}`,
      );
      return json(500, {
        ok: false,
        error: "The Security findings request failed.",
      });
    }
  }

  return {
    /** EDITOR. `GET cms/security-findings`: the condensed summary, cached. */
    async summary(request, context) {
      const auth = await guard.requireRole(request, "editor");
      if (auth?.error) return auth.error;
      const origin = aikidoOrigin(env);
      const clientId = readKey(env, "AIKIDO_CLIENT_ID");
      const clientSecret = readKey(env, "AIKIDO_CLIENT_SECRET");
      return (
        notConfigured(clientId, clientSecret, origin) ??
        fresh(origin, { clientId, clientSecret }, context)
      );
    },
  };
}
