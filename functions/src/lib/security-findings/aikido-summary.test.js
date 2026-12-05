/**
 * aikido-summary.test.js — the Security findings tab's server half.
 *
 * The negative assertions matter most: an issue's fix text, file path,
 * package and commit never leave the module, and neither does the client
 * secret or the access token.
 */
import { describe, expect, it, vi } from "vitest";
import {
  AIKIDO_REGIONS,
  AIKIDO_TOKEN_URL,
  aikidoOrigin,
  createAikidoTokenSource,
} from "./aikido-api.js";
import {
  CACHE_MS,
  SEVERITIES,
  createSecurityFindingsHandlers,
  minimalIssue,
  summarizeIssues,
} from "./aikido-summary.js";

const ID = "AIK_CLIENT_not-a-real-aikido-client-id-EXAMPLE";
const SECRET = "not-a-real-aikido-client-secret-EXAMPLE-VALUE-FOR-TESTS";
const TOKEN = "not-a-real-aikido-access-token-EXAMPLE-VALUE";
const ENV = { AIKIDO_CLIENT_ID: ID, AIKIDO_CLIENT_SECRET: SECRET };
const NOW = Date.parse("2026-12-05T12:00:00Z");

const allow = {
  requireRole: vi.fn(async () => ({ user: { role: "editor" } })),
};
const ctx = () => ({ warn: vi.fn(), error: vi.fn(), invocationId: "test" });
const body = (res) => JSON.parse(res.body);

/** A fictional open issue; the fields the module must drop are filled in so their absence can be checked. */
const issue = (over = {}) => ({
  id: 1,
  status: "open",
  severity: "high",
  type: "open_source",
  rule: "Prototype pollution",
  affected_package: "example-package",
  affected_file: "src/secret-path/example.js",
  how_to_fix: "Upgrade example-package to 9.9.9",
  code_repo_name: "hcw-sample-repo",
  sla_remediate_by: Math.floor(NOW / 1000) + 86_400,
  ...over,
});

const ISSUES = [
  issue(),
  issue({
    id: 2,
    severity: "critical",
    type: "leaked_secret",
    rule: "Example key",
    sla_remediate_by: Math.floor(NOW / 1000) - 60,
  }),
  issue({
    id: 3,
    severity: "low",
    type: "iac",
    rule: "Storage without logging",
    code_repo_name: "",
    container_repo_name: "hcw-sample-image",
  }),
  issue({
    id: 4,
    severity: "unknown-level",
    type: "cloud",
    code_repo_name: "",
  }),
];

/** Fetch that answers by URL: the token endpoint, the export, the workspace. */
function upstream({
  token = {
    status: 200,
    text: JSON.stringify({ access_token: TOKEN, expires_in: 3600 }),
  },
  list,
  workspace,
} = {}) {
  return vi.fn(async (url) => {
    let answer;
    if (url.endsWith("/api/oauth/token")) answer = token;
    else if (url.includes("/issues/export"))
      answer = list ?? { status: 200, text: JSON.stringify(ISSUES) };
    else if (url.endsWith("/workspace"))
      answer = workspace ?? {
        status: 200,
        text: '{"id":1,"name":"Example Workspace"}',
      };
    else throw new Error(`unexpected ${url}`);
    return {
      ok: answer.status < 300,
      status: answer.status,
      text: async () => answer.text,
      headers: {
        get: (name) =>
          name === "retry-after" ? (answer.retryAfter ?? null) : null,
      },
    };
  });
}

const build = (
  fetchImpl,
  { env = ENV, now = () => new Date(NOW), guard = allow } = {},
) => createSecurityFindingsHandlers({ guard, env, fetch: fetchImpl, now });

describe("the aggregate", () => {
  it("keeps only severity, type, rule, location and deadline", () => {
    const kept = minimalIssue(issue());
    expect(kept).toEqual({
      severity: "high",
      type: "open_source",
      rule: "Prototype pollution",
      location: { name: "hcw-sample-repo", kind: "code" },
      remediateBy: issue().sla_remediate_by,
    });
  });

  it("counts by severity with exactly four keys, by type, overdue and the top lists", () => {
    const summary = summarizeIssues(ISSUES.map(minimalIssue), NOW);
    expect(Object.keys(summary.bySeverity)).toEqual([...SEVERITIES]);
    expect(summary.bySeverity).toEqual({
      critical: 1,
      high: 1,
      medium: 0,
      low: 1,
    });
    expect(summary.unclassified).toBe(1);
    expect(summary.total).toBe(4);
    expect(summary.byType).toEqual({
      open_source: 1,
      leaked_secret: 1,
      iac: 1,
      cloud: 1,
    });
    expect(summary.overdue).toBe(1);
    expect(summary.topRules[0]).toEqual({
      rule: "Example key",
      type: "leaked_secret",
      severity: "critical",
      count: 1,
    });
    expect(summary.topLocations).toContainEqual({
      name: "hcw-sample-image",
      kind: "container",
      severity: "low",
      count: 1,
    });
    expect(summary.topLocations).toContainEqual({
      name: "Cloud",
      kind: "cloud",
      severity: "unknown-level",
      count: 1,
    });
  });
});

describe("issue types named like object properties", () => {
  it("counts them like any other type", () => {
    const summary = summarizeIssues(
      [issue({ type: "constructor" }), issue({ type: "__proto__" }), issue({ type: "__proto__" })].map(minimalIssue),
      NOW,
    );
    expect(summary.byType.constructor).toBe(1);
    expect(summary.byType["__proto__"]).toBe(2);
    expect(JSON.stringify(summary.byType)).toBe(JSON.stringify(Object.fromEntries([["constructor", 1], ["__proto__", 2]])));
  });
});

describe("aikidoOrigin", () => {
  it("reads the region, and treats anything outside the list as eu", () => {
    expect(aikidoOrigin({})).toBe(AIKIDO_REGIONS.eu);
    expect(aikidoOrigin({ AIKIDO_REGION: "US" })).toBe(
      "https://app.us.aikido.dev",
    );
    expect(aikidoOrigin({ AIKIDO_REGION: "evil.example/" })).toBe(
      AIKIDO_REGIONS.eu,
    );
  });

  it("signs in at Aikido's one token address and reads from the chosen region", async () => {
    const fetchImpl = upstream();
    const res = await build(fetchImpl, {
      env: { ...ENV, AIKIDO_REGION: "us" },
    }).summary({}, ctx());
    expect(res.status).toBe(200);
    const urls = fetchImpl.mock.calls.map(([url]) => url);
    expect(urls[0]).toBe(AIKIDO_TOKEN_URL);
    expect(AIKIDO_TOKEN_URL).toBe("https://app.aikido.dev/api/oauth/token");
    expect(urls.slice(1).every((url) => url.startsWith("https://app.us.aikido.dev/api/public/v1/"))).toBe(true);
  });
});

describe("the top lists' keys", () => {
  it("keep a name with a colon apart from a different pair", () => {
    const at = (type, rule, code_repo_name) =>
      minimalIssue({ severity: "low", type, rule, code_repo_name });
    const summary = summarizeIssues(
      [at("a:b", "c", "x:y"), at("a", "b:c", "x"), at("a", "b:c", "x")],
      NOW,
    );
    expect(summary.topRules.map(({ type, rule, count }) => [type, rule, count])).toEqual([
      ["a", "b:c", 2],
      ["a:b", "c", 1],
    ]);
    expect(summary.topLocations.map(({ name, count }) => [name, count])).toEqual([
      ["x", 2],
      ["x:y", 1],
    ]);
  });
});

describe("GET cms/security-findings", () => {
  it("checks the role first and calls nothing for a refused caller", async () => {
    const fetchImpl = upstream();
    const refused = { status: 403, body: "{}" };
    const res = await build(fetchImpl, {
      guard: { requireRole: vi.fn(async () => ({ error: refused })) },
    }).summary({}, ctx());
    expect(res).toBe(refused);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("says which setting is missing, without calling Aikido", async () => {
    const fetchImpl = upstream();
    const res = await build(fetchImpl, {
      env: { AIKIDO_CLIENT_ID: ID },
    }).summary({}, ctx());
    expect(body(res)).toEqual({
      ok: false,
      code: "INTEGRATION_NOT_CONFIGURED",
      error: "Aikido is not configured: AIKIDO_CLIENT_SECRET is not set",
      dashboardUrl: "https://app.aikido.dev",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("signs in, reads the open issues, and answers counts with nothing an issue said", async () => {
    const fetchImpl = upstream();
    const res = await build(fetchImpl).summary({}, ctx());
    const parsed = body(res);
    expect(res.status).toBe(200);
    expect(parsed).toMatchObject({
      ok: true,
      workspace: { name: "Example Workspace" },
      dashboardUrl: "https://app.aikido.dev",
      issuesUrl: "https://app.aikido.dev/queue",
      total: 4,
      overdue: 1,
      truncated: false,
    });
    const [tokenCall, listCall] = fetchImpl.mock.calls;
    expect(tokenCall[1].method).toBe("POST");
    expect(tokenCall[1].headers.Authorization).toBe(
      `Basic ${Buffer.from(`${ID}:${SECRET}`).toString("base64")}`,
    );
    expect(listCall[0]).toBe(
      "https://app.aikido.dev/api/public/v1/issues/export?format=json&filter_status=open",
    );
    expect(listCall[1].headers.Authorization).toBe(`Bearer ${TOKEN}`);
    for (const leak of [
      SECRET,
      TOKEN,
      "how_to_fix",
      "Upgrade example-package",
      "src/secret-path",
      "example-package",
    ]) {
      expect(res.body, leak).not.toContain(leak);
    }
  });

  it("caches a success, and reuses the token after the cache expires", async () => {
    let t = NOW;
    const fetchImpl = upstream();
    const handlers = build(fetchImpl, { now: () => new Date(t) });
    await handlers.summary({}, ctx());
    await handlers.summary({}, ctx());
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    t += CACHE_MS + 1;
    await handlers.summary({}, ctx());
    const tokenCalls = fetchImpl.mock.calls.filter(([url]) =>
      url.endsWith("/oauth/token"),
    );
    expect(tokenCalls).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledTimes(5);
  });

  it("keeps the counts when the workspace read is refused", async () => {
    const res = await build(
      upstream({ workspace: { status: 403, text: "{}" } }),
    ).summary({}, ctx());
    expect(body(res)).toMatchObject({
      ok: true,
      workspace: { name: "" },
      total: 4,
    });
  });

  it("keeps the counts when the workspace read times out or fails on the network", async () => {
    const base = upstream();
    const fetchImpl = vi.fn(async (url, init) => {
      if (url.endsWith("/workspace"))
        throw new DOMException("timed out", "TimeoutError");
      return base(url, init);
    });
    const res = await build(fetchImpl).summary({}, ctx());
    expect(res.status).toBe(200);
    expect(body(res)).toMatchObject({
      ok: true,
      workspace: { name: "" },
      total: 4,
    });
  });

  it("signs in again after Aikido refuses the held token", async () => {
    let refuse = true;
    const base = upstream();
    const fetchImpl = vi.fn(async (url, init) => {
      if (url.includes("/issues/export") && refuse) {
        refuse = false;
        return {
          ok: false,
          status: 401,
          text: async () => "{}",
          headers: { get: () => null },
        };
      }
      return base(url, init);
    });
    const handlers = build(fetchImpl);
    expect((await handlers.summary({}, ctx())).status).toBe(502);
    expect((await handlers.summary({}, ctx())).status).toBe(200);
    expect(
      fetchImpl.mock.calls.filter(([url]) => url.endsWith("/oauth/token")),
    ).toHaveLength(2);
  });

  it("answers a refused sign-in as 502, logging the status only", async () => {
    const context = ctx();
    const res = await build(
      upstream({
        token: {
          status: 401,
          text: `{"error":"invalid_client","echo":"${SECRET}"}`,
        },
      }),
    ).summary({}, context);
    expect(res.status).toBe(502);
    expect(body(res)).toEqual({
      ok: false,
      status: 401,
      error: "Aikido answered 401",
    });
    expect(context.warn.mock.calls.flat().join(" ")).not.toContain(SECRET);
  });

  it("never counts an unreadable export as zero, and does not cache it", async () => {
    const fetchImpl = upstream({
      list: { status: 200, text: '{"not":"an array"}' },
    });
    const handlers = build(fetchImpl);
    const res = await handlers.summary({}, ctx());
    expect(res.status).toBe(502);
    expect(body(res).error).toMatch(/cannot read/);
    await handlers.summary({}, ctx());
    expect(
      fetchImpl.mock.calls.filter(([url]) => url.includes("/issues/export")),
    ).toHaveLength(2);
  });

  it("passes Aikido rate limiting on with a bounded Retry-After", async () => {
    const res = await build(
      upstream({ list: { status: 429, text: "{}", retryAfter: "99999" } }),
    ).summary({}, ctx());
    expect(res.status).toBe(429);
    expect(res.headers["Retry-After"]).toBe("3600");
    expect(body(res).retryAfterSeconds).toBe(3600);
  });

  it("answers a network failure as 500 without its text", async () => {
    const context = ctx();
    const fetchImpl = vi.fn(async () => {
      throw new TypeError(`fetch failed for ${SECRET}`);
    });
    const res = await build(fetchImpl).summary({}, context);
    expect(res.status).toBe(500);
    expect(res.body).not.toContain(SECRET);
    expect(context.error.mock.calls.flat().join(" ")).not.toContain(SECRET);
  });

  it("passes Aikido's wait on when the sign-in itself is rate limited", async () => {
    const res = await build(
      upstream({ token: { status: 429, text: "{}", retryAfter: "120" } }),
    ).summary({}, ctx());
    expect(res.status).toBe(429);
    expect(res.headers["Retry-After"]).toBe("120");
    expect(body(res)).toMatchObject({ retryAfterSeconds: 120 });
  });

  it("counts every row with no cap, so a critical finding late in a large export is never cut off", async () => {
    const many = Array.from({ length: 25_000 }, (_, i) => ({
      id: i,
      severity: "low",
      type: "sast",
      rule: "r",
    }));
    many.push({ id: 25_000, severity: "critical", type: "sast", rule: "r" });
    const res = await build(
      upstream({ list: { status: 200, text: JSON.stringify(many) } }),
    ).summary({}, ctx());
    expect(body(res)).toMatchObject({
      total: 25_001,
      bySeverity: { critical: 1, low: 25_000 },
      truncated: false,
    });
  });
});

describe("the token source", () => {
  it("signs in again when the client secret changes, so a rotation takes effect at once", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => '{"access_token":"t","expires_in":3600}',
    }));
    const token = createAikidoTokenSource({ fetch: fetchImpl, nowMs: () => NOW });
    const args = { origin: AIKIDO_REGIONS.eu, clientId: ID, clientSecret: SECRET };
    await token(args);
    await token(args);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await token({ ...args, clientSecret: `${SECRET}-rotated` });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("refuses an answer without a token and caches nothing", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => "{}",
    }));
    const token = createAikidoTokenSource({
      fetch: fetchImpl,
      nowMs: () => NOW,
    });
    const args = {
      origin: AIKIDO_REGIONS.eu,
      clientId: ID,
      clientSecret: SECRET,
    };
    expect(await token(args)).toEqual({
      ok: false,
      status: 200,
      unreadable: true,
      retryAfter: null,
    });
    await token(args);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
