/**
 * watch.test.js — Aikido's open findings reach the owner only in the admin
 * portal: a Dashboard item and one Telegram message per new state.
 */
import { describe, expect, it, vi } from "vitest";
import { OTHER_SOURCES as SOURCES } from "../decision-center/sources.js";
import { formatTelegramText } from "../notify.js";
import {
  SECURITY_FINDINGS_HREF,
  SECURITY_FINDINGS_WATCH_DOC_ID,
  WATCH_INTERVAL_MS,
  attentionTitle,
  createSecurityFindingsWatch,
} from "./watch.js";

const ENV = {
  AIKIDO_CLIENT_ID: "AIK_CLIENT_example",
  AIKIDO_CLIENT_SECRET: "not-a-real-aikido-secret-EXAMPLE",
};
const NOW = Date.parse("2026-12-05T12:00:00Z");

/** An admin_config in memory that checks ETags as Cosmos does (412 on a stale one). */
function memoryStore() {
  const docs = new Map();
  let version = 0;
  const put = (doc) => {
    const stored = { ...doc, _etag: `e${(version += 1)}` };
    docs.set(doc.id, stored);
    return stored;
  };
  return {
    docs,
    readDoc: vi.fn(async (_c, id) => docs.get(id) ?? null),
    createDoc: vi.fn(async (_c, doc) => {
      if (docs.has(doc.id)) throw Object.assign(new Error("conflict"), { code: 409 });
      return put(doc);
    }),
    replaceDocIfMatch: vi.fn(async (_c, doc) => {
      if (docs.get(doc.id)?._etag !== doc._etag)
        throw Object.assign(new Error("precondition"), { code: 412 });
      return put(doc);
    }),
  };
}

const issue = (severity, overdue = false) => ({
  severity,
  type: "sast",
  rule: "Example rule",
  affected_file: "src/hidden.js",
  sla_remediate_by: Math.floor(NOW / 1000) + (overdue ? -60 : 86_400),
});

/** Aikido answering a token, the given open issues, and a workspace. */
function aikido(issues) {
  return vi.fn(async (url) => {
    let body = '{"id":1,"name":"Example"}';
    if (url.endsWith("/oauth/token"))
      body = '{"access_token":"tok","expires_in":3600}';
    if (url.includes("/issues/export")) body = JSON.stringify(issues());
    return {
      ok: true,
      status: 200,
      text: async () => body,
      headers: { get: () => null },
    };
  });
}

function setup({
  issues = () => [issue("critical"), issue("low", true)],
  env = ENV,
} = {}) {
  let t = NOW;
  const store = memoryStore();
  const notifier = { notifyTelegram: vi.fn(async () => ({ sent: true })) };
  const fetchImpl = aikido(issues);
  const watch = createSecurityFindingsWatch({
    store,
    notifier,
    env,
    fetchImpl,
    now: () => new Date(t),
    log: { warn: vi.fn() },
  });
  return { store, notifier, fetchImpl, watch, advance: (ms) => (t += ms) };
}

const dashboardSource = SOURCES.find(
  (source) => source.id === "security-findings",
);

describe("the security findings watch", () => {
  it("reads nothing and writes nothing without the key", async () => {
    const { watch, fetchImpl, store } = setup({ env: {} });
    expect(await watch.checkIfDue()).toEqual({
      checked: false,
      reason: "not configured",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(store.createDoc).not.toHaveBeenCalled();
  });

  it("stores counts only, and tells Telegram once with a link into the admin portal", async () => {
    const { watch, store, notifier } = setup();
    const outcome = await watch.checkIfDue();
    expect(outcome).toMatchObject({
      checked: true,
      ok: true,
      attention: true,
      told: true,
    });
    const record = store.docs.get(SECURITY_FINDINGS_WATCH_DOC_ID);
    expect(record).toMatchObject({
      total: 2,
      overdue: 1,
      bySeverity: { critical: 1, high: 0, medium: 0, low: 1 },
    });
    expect(JSON.stringify(record)).not.toMatch(/Example rule|hidden\.js/);
    const [[sent]] = notifier.notifyTelegram.mock.calls;
    expect(sent).toMatchObject({
      severity: "critical",
      source: "security_findings",
    });
    expect(sent.title).toBe(
      "Aikido: 1 critical security finding open, 1 past the fix date",
    );
    expect(sent.message).toContain(
      `https://hybridcloudworks.com${SECURITY_FINDINGS_HREF}`,
    );
    expect(sent.message).not.toMatch(/Example rule|hidden\.js/);
  });

  it("waits its interval, and does not tell the same state twice", async () => {
    const { watch, notifier, fetchImpl, advance } = setup();
    await watch.checkIfDue();
    expect(await watch.checkIfDue()).toEqual({
      checked: false,
      reason: "not due",
    });
    advance(WATCH_INTERVAL_MS);
    expect(await watch.checkIfDue()).toMatchObject({
      checked: true,
      told: false,
    });
    expect(notifier.notifyTelegram).toHaveBeenCalledTimes(1);
    expect(
      fetchImpl.mock.calls.filter(([url]) => url.includes("/issues/export")),
    ).toHaveLength(2);
  });

  it("clears when nothing needs attention, so a return is told again", async () => {
    let open = [issue("high")];
    const { watch, notifier, store, advance } = setup({ issues: () => open });
    await watch.checkIfDue();
    open = [issue("low")];
    advance(WATCH_INTERVAL_MS);
    expect(await watch.checkIfDue()).toMatchObject({ attention: false });
    expect(
      store.docs.get(SECURITY_FINDINGS_WATCH_DOC_ID).notifiedSignature,
    ).toBeNull();
    open = [issue("high")];
    advance(WATCH_INTERVAL_MS);
    await watch.checkIfDue();
    expect(notifier.notifyTelegram).toHaveBeenCalledTimes(2);
  });

  it("keeps the last counts when a read fails, and never throws", async () => {
    const { watch, store, fetchImpl, advance } = setup();
    await watch.checkIfDue();
    fetchImpl.mockImplementation(async () => ({
      ok: false,
      status: 503,
      text: async () => "{}",
      headers: { get: () => null },
    }));
    advance(WATCH_INTERVAL_MS);
    expect(await watch.checkIfDue()).toMatchObject({
      checked: true,
      ok: false,
    });
    expect(store.docs.get(SECURITY_FINDINGS_WATCH_DOC_ID)).toMatchObject({
      ok: false,
      status: 503,
      total: 2,
    });
    store.readDoc.mockRejectedValueOnce(new Error("store down"));
    advance(WATCH_INTERVAL_MS);
    expect(await watch.checkIfDue()).toEqual({
      checked: false,
      reason: "failed",
    });
  });

  it("stores a network failure as an attempt, so the next read still waits its interval", async () => {
    const { watch, store, fetchImpl, advance } = setup();
    fetchImpl.mockRejectedValue(new TypeError("network"));
    expect(await watch.checkIfDue()).toMatchObject({ checked: true, ok: false });
    expect(store.docs.get(SECURITY_FINDINGS_WATCH_DOC_ID)).toMatchObject({
      ok: false,
      status: 0,
      lastAttemptAt: new Date(NOW).toISOString(),
    });
    advance(5 * 60 * 1000);
    expect(await watch.checkIfDue()).toEqual({ checked: false, reason: "not due" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("claims a new state before telling it, so a run that loses the write sends nothing", async () => {
    const { watch, store, notifier } = setup();
    store.createDoc.mockImplementationOnce(async () => {
      throw Object.assign(new Error("conflict"), { code: 409 });
    });
    expect(await watch.checkIfDue()).toMatchObject({ told: false, written: false });
    expect(notifier.notifyTelegram).not.toHaveBeenCalled();
  });

  it("sends an unconfirmed claim again on the next run, so a failed send is never lost", async () => {
    const { watch, store, notifier, advance } = setup();
    notifier.notifyTelegram.mockResolvedValueOnce({ sent: false });
    expect(await watch.checkIfDue()).toMatchObject({ told: false, written: true });
    expect(store.docs.get(SECURITY_FINDINGS_WATCH_DOC_ID)).toMatchObject({
      notifiedSignature: "1|0|1",
      notifySent: false,
    });
    advance(WATCH_INTERVAL_MS);
    expect(await watch.checkIfDue()).toMatchObject({ told: true });
    expect(notifier.notifyTelegram).toHaveBeenCalledTimes(2);
    expect(store.docs.get(SECURITY_FINDINGS_WATCH_DOC_ID)).toMatchObject({
      notifiedSignature: "1|0|1",
      notifySent: true,
    });
    advance(WATCH_INTERVAL_MS);
    expect(await watch.checkIfDue()).toMatchObject({ told: false });
    expect(notifier.notifyTelegram).toHaveBeenCalledTimes(2);
  });

  it("lets no second run send while a claim is in flight: the claim's write also stamps the attempt", async () => {
    const { watch, notifier } = setup();
    let finish;
    notifier.notifyTelegram.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    const first = watch.checkIfDue();
    await vi.waitFor(() => expect(notifier.notifyTelegram).toHaveBeenCalledTimes(1));
    expect(await watch.checkIfDue()).toEqual({ checked: false, reason: "not due" });
    finish({ sent: true });
    expect(await first).toMatchObject({ told: true });
    expect(notifier.notifyTelegram).toHaveBeenCalledTimes(1);
  });

  it("does not fail the run when the confirming write fails; the next run repeats the message once", async () => {
    const { watch, store, notifier, advance } = setup();
    store.replaceDocIfMatch.mockRejectedValueOnce(new Error("store down"));
    expect(await watch.checkIfDue()).toMatchObject({ checked: true, told: true });
    expect(store.docs.get(SECURITY_FINDINGS_WATCH_DOC_ID).notifySent).toBe(false);
    advance(WATCH_INTERVAL_MS);
    await watch.checkIfDue();
    expect(notifier.notifyTelegram).toHaveBeenCalledTimes(2);
  });

  it("is reported by its own name on Telegram, not its internal key", () => {
    expect(
      formatTelegramText({ title: "t", message: "m", severity: "warning", source: "security_findings" }),
    ).toMatch(/Reported by the security findings watch\.$/);
  });
});

describe("the word checkAgentHealth records", () => {
  it("is attention, not due, clear, unread or failed", async () => {
    let open = [issue("high")];
    const { watch, store, fetchImpl, advance } = setup({ issues: () => open });
    expect(await watch.status()).toBe("attention");
    expect(await watch.status()).toBe("not due");
    open = [issue("low")];
    advance(WATCH_INTERVAL_MS);
    expect(await watch.status()).toBe("clear");
    fetchImpl.mockImplementation(async () => ({ ok: false, status: 500, text: async () => "{}", headers: { get: () => null } }));
    advance(WATCH_INTERVAL_MS);
    expect(await watch.status()).toBe("unread");
    store.readDoc.mockRejectedValueOnce(new Error("store down"));
    advance(WATCH_INTERVAL_MS);
    expect(await watch.status()).toBe("failed");
  });
});

describe("the Dashboard item", () => {
  it("is one editor item opening the Security findings tab while attention is needed", async () => {
    const { watch, store } = setup();
    await watch.checkIfDue();
    expect(dashboardSource).toMatchObject({
      role: "editor",
      category: "governance",
    });
    const { items } = await dashboardSource.collect({ store });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: "security_findings",
      href: SECURITY_FINDINGS_HREF,
      priority: "high",
      title: attentionTitle(store.docs.get(SECURITY_FINDINGS_WATCH_DOC_ID)),
    });
  });

  it("is empty before the first read and when nothing needs attention", async () => {
    const { store } = setup();
    expect((await dashboardSource.collect({ store })).items).toEqual([]);
    const quiet = setup({ issues: () => [issue("medium")] });
    await quiet.watch.checkIfDue();
    expect(
      (await dashboardSource.collect({ store: quiet.store })).items,
    ).toEqual([]);
  });
});
