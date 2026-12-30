/**
 * The check that holds a content write to the list of writable fields
 * (content-field-list.js): what counts as outside the list, what the log
 * line and the audit row may carry, and the two modes, on the helper and on
 * the two routes.
 */
import { describe, expect, it, vi } from "vitest";
import {
  FIELD_LIST_AUDIT_ACTION,
  FIELD_LIST_MODE_SETTING,
  actorKind,
  auditNames,
  checkFieldList,
  fieldListMode,
  fieldsOutsideList,
  logSummary,
  nameDigest,
} from "./content-field-list.js";
import { FORBIDDEN_CONTENT_UPDATE_KEYS } from "./content-update-validation.js";
import { createContentCreateHandler } from "./content-create.js";
import { createContentUpdateHandler } from "./content-update.js";
import { AGENT_USER } from "../agent-content/keys.js";

const PERSON = { oid: "oid-1", preferred_username: "editor@example.com", email: null };
const REPORT = {};
const ENFORCE = { [FIELD_LIST_MODE_SETTING]: "enforce" };
const now = () => new Date("2026-12-30T12:00:00.000Z");

const makeContext = () => ({ log: vi.fn(), warn: vi.fn(), error: vi.fn() });
const auditRows = (store) =>
  store.upsertDoc.mock.calls
    .filter(([container]) => container === "admin_audit_logs")
    .map(([, row]) => row)
    .filter((row) => row.action === FIELD_LIST_AUDIT_ACTION);
const logLines = (context) => context.warn.mock.calls.map(([line]) => String(line));

describe("fieldListMode", () => {
  it("reports unless the setting is exactly the word enforce", () => {
    expect(fieldListMode({})).toBe("report");
    expect(fieldListMode({ [FIELD_LIST_MODE_SETTING]: "" })).toBe("report");
    expect(fieldListMode({ [FIELD_LIST_MODE_SETTING]: "report" })).toBe("report");
    expect(fieldListMode({ [FIELD_LIST_MODE_SETTING]: "enforced" })).toBe("report");
    expect(fieldListMode({ [FIELD_LIST_MODE_SETTING]: "true" })).toBe("report");
    expect(fieldListMode(undefined)).toBe(fieldListMode(process.env));
  });

  it("enforces on the word, whatever its capitals or the spaces round it", () => {
    expect(fieldListMode(ENFORCE)).toBe("enforce");
    expect(fieldListMode({ [FIELD_LIST_MODE_SETTING]: " Enforce " })).toBe("enforce");
  });
});

describe("fieldsOutsideList", () => {
  it("answers nothing for fields on the route's list", () => {
    expect(fieldsOutsideList("update", { title: "x", keyTopics: [], qa: [] })).toEqual([]);
    expect(fieldsOutsideList("create", { url: "x", contentStatus: "draft", Live: false })).toEqual([]);
  });

  it("names a field that is on the other route's list only", () => {
    expect(fieldsOutsideList("update", { sourceUrl: "x", title: "y" })).toEqual(["sourceUrl"]);
    expect(fieldsOutsideList("create", { qa: [], title: "y" })).toEqual(["qa"]);
  });

  it("names each unknown field once, trimmed, in the order sent", () => {
    expect(fieldsOutsideList("update", { zeta: 1, " alpha ": 2, alpha: 3 })).toEqual(["zeta", "alpha"]);
  });

  it("does not count a field a create drops or overwrites", () => {
    expect(fieldsOutsideList("create", { id: "x", deepReview: {}, softDeletedAt: "x" })).toEqual([]);
  });

  it("answers nothing for a body that is not an object", () => {
    for (const sent of [null, undefined, "text", 5, ["title"]]) {
      expect(fieldsOutsideList("update", sent)).toEqual([]);
    }
  });

  it("is not fooled by a field named like an Object member", () => {
    expect(fieldsOutsideList("update", { constructor: 1, toString: 2, __proto__: 3 })).toEqual(
      expect.arrayContaining(["constructor", "toString"]),
    );
  });
});

describe("what may be recorded", () => {
  it("names in the log only a field written in the code, and digests the rest", () => {
    const summary = logSummary(["sourceUrl", "madeUpByCaller", "someone@example.com"]);
    expect(summary).toEqual({
      total: 3,
      named: ["sourceUrl"],
      otherCount: 2,
      digests: [nameDigest("madeUpByCaller"), nameDigest("someone@example.com")],
    });
  });

  it("makes a digest of eight hex characters that is the same every time", () => {
    expect(nameDigest("madeUpByCaller")).toMatch(/^[0-9a-f]{8}$/);
    expect(nameDigest("madeUpByCaller")).toBe(nameDigest("madeUpByCaller"));
    expect(nameDigest("a")).not.toBe(nameDigest("b"));
  });

  it("keeps a plain word in the audit row and digests anything else", () => {
    const long = "x".repeat(61);
    expect(auditNames(["madeUpByCaller", "Cloud Provider", "someone@example.com", long, "a/b"])).toEqual([
      "madeUpByCaller",
      "Cloud Provider",
      `sha256:${nameDigest("someone@example.com")}`,
      `sha256:${nameDigest(long)}`,
      `sha256:${nameDigest("a/b")}`,
    ]);
  });

  it("caps the names one row carries", () => {
    const many = Array.from({ length: 70 }, (_, index) => `field${index}`);
    expect(auditNames(many)).toHaveLength(40);
    expect(logSummary(many).digests).toHaveLength(40);
    expect(logSummary(many).otherCount).toBe(70);
  });

  it("says a person or an agent key, never which one", () => {
    expect(actorKind(PERSON)).toBe("person");
    expect(actorKind(AGENT_USER)).toBe("agent-key");
    expect(actorKind(null)).toBe("person");
  });
});

describe("checkFieldList", () => {
  const store = () => ({ upsertDoc: vi.fn(async (_container, row) => row) });

  it("records nothing and refuses nothing when every field is on the list", async () => {
    const s = store();
    const context = makeContext();
    const answer = await checkFieldList({ route: "update", sent: { title: "x" }, user: PERSON, store: s, context, env: ENFORCE, now });
    expect(answer).toBeNull();
    expect(s.upsertDoc).not.toHaveBeenCalled();
    expect(context.warn).not.toHaveBeenCalled();
  });

  it("in report mode lets the write go on and records it once in each place", async () => {
    const s = store();
    const context = makeContext();
    const answer = await checkFieldList({
      route: "update",
      sent: { title: "x", sourceUrl: "https://example.com/private", madeUpByCaller: "a secret value" },
      user: AGENT_USER,
      store: s,
      context,
      env: REPORT,
      now,
    });
    expect(answer).toBeNull();
    const [row] = auditRows(s);
    expect(auditRows(s)).toHaveLength(1);
    expect(row.details).toEqual({
      route: "update",
      mode: "report",
      actor: "agent-key",
      count: 2,
      fields: ["sourceUrl", "madeUpByCaller"],
    });
    expect(row.resource).toBeNull();
    expect(row.ttl).toBeGreaterThan(0);
    expect(logLines(context)).toHaveLength(1);
  });

  it("keeps values, ids and caller-chosen names out of the log line", async () => {
    const context = makeContext();
    await checkFieldList({
      route: "create",
      sent: { qa: [], madeUpByCaller: "a secret value", "someone@example.com": 1 },
      user: PERSON,
      store: store(),
      context,
      env: REPORT,
      now,
    });
    const [line] = logLines(context);
    expect(line).toBe(
      `[content-fields] report: create by person named 3 field(s) outside the list; known: qa; other: 2 (digests: ${nameDigest("madeUpByCaller")}, ${nameDigest("someone@example.com")})`,
    );
    for (const secret of ["madeUpByCaller", "a secret value", "someone@example.com", "oid-1", "editor@example.com"]) {
      expect(line).not.toContain(secret);
    }
  });

  it("keeps values out of the audit row", async () => {
    const s = store();
    await checkFieldList({ route: "update", sent: { madeUpByCaller: "a secret value" }, user: PERSON, store: s, context: makeContext(), env: REPORT, now });
    expect(JSON.stringify(auditRows(s)[0].details)).not.toContain("a secret value");
  });

  it("in enforce mode answers 400, names the fields and still records", async () => {
    const s = store();
    const context = makeContext();
    const answer = await checkFieldList({ route: "update", sent: { title: "x", madeUpByCaller: 1 }, user: PERSON, store: s, context, env: ENFORCE, now });
    expect(answer.status).toBe(400);
    expect(JSON.parse(answer.body)).toEqual({
      success: false,
      code: "FIELD_NOT_WRITABLE",
      error: "These fields cannot be written through this route: madeUpByCaller",
      fields: ["madeUpByCaller"],
    });
    expect(auditRows(s)[0].details.mode).toBe("enforce");
    expect(logLines(context)[0]).toContain("[content-fields] enforce: update by person");
  });

  it("does not fail the write when the record cannot be written", async () => {
    const failing = { upsertDoc: vi.fn(async () => { throw Object.assign(new Error("the database said no about doc 42"), { code: 503 }); }) };
    const context = makeContext();
    const answer = await checkFieldList({ route: "update", sent: { madeUpByCaller: 1 }, user: PERSON, store: failing, context, env: REPORT, now });
    expect(answer).toBeNull();
    expect(logLines(context).join("\n")).not.toContain("doc 42");
  });
});

// ── The two routes ──────────────────────────────────────────────────────────

const guardAs = (user = PERSON, role = "editor") => ({
  requireRole: vi.fn(async () => ({ user, role, error: null })),
});
const makeRequest = (body) => ({
  method: "POST",
  headers: { get: (key) => (key === "user-agent" ? "vitest" : null) },
  json: async () => body,
});
const updateStore = () => ({
  readDoc: vi.fn(async () => ({ id: "c1", Title: "Existing", contentStatus: "inspected" })),
  patchDoc: vi.fn(async () => ({})),
  upsertDoc: vi.fn(async (_container, row) => row),
  queryDocs: vi.fn(async () => []),
});
const createStore = () => ({
  queryDocs: vi.fn(async () => []),
  upsertDoc: vi.fn(async (_container, row) => row),
  readDoc: vi.fn(async () => null),
});
const NEW_PIECE = {
  title: "A new piece about a made-up subject",
  sourceUrl: "https://example.com/a-new-piece",
  contentStatus: "draft",
};

describe("updateContentItem and the list", () => {
  const save = (store, updates, { env = REPORT, user = PERSON, context = makeContext() } = {}) =>
    createContentUpdateHandler({ guard: guardAs(user), store, now, env })(
      makeRequest({ contentId: "c1", updates }),
      context,
    );

  it("in report mode saves a field outside the list exactly as before, and records it", async () => {
    const store = updateStore();
    const context = makeContext();
    const response = await save(store, { title: "New", madeUpByCaller: "kept" }, { context });
    expect(response.status).toBe(200);
    const [, , patch] = store.patchDoc.mock.calls[0];
    expect(patch.madeUpByCaller).toBe("kept");
    expect(patch.title).toBe("New");
    expect(auditRows(store)).toHaveLength(1);
    expect(auditRows(store)[0].details).toMatchObject({ route: "update", mode: "report", actor: "person", count: 1 });
    expect(logLines(context).some((line) => line.startsWith("[content-fields] report: update"))).toBe(true);
  });

  it("records an agent key's write as an agent key's, and does not refuse it", async () => {
    const store = updateStore();
    const response = await save(store, { madeUpByCaller: "kept" }, { user: AGENT_USER });
    expect(response.status).toBe(200);
    expect(auditRows(store)[0].details.actor).toBe("agent-key");
  });

  it("records nothing for a save of listed fields", async () => {
    const store = updateStore();
    const context = makeContext();
    const response = await save(store, { title: "New", keyTopics: ["one"] }, { context });
    expect(response.status).toBe(200);
    expect(auditRows(store)).toHaveLength(0);
    expect(logLines(context).filter((line) => line.includes("[content-fields]"))).toEqual([]);
  });

  it("with the default settings does what report mode does", async () => {
    const store = updateStore();
    const response = await createContentUpdateHandler({ guard: guardAs(), store, now })(
      makeRequest({ contentId: "c1", updates: { madeUpByCaller: "kept" } }),
      makeContext(),
    );
    expect(response.status).toBe(200);
    expect(store.patchDoc).toHaveBeenCalledTimes(1);
  });

  it("in enforce mode refuses the save before it reads or writes the document", async () => {
    const store = updateStore();
    const response = await save(store, { title: "New", madeUpByCaller: "x" }, { env: ENFORCE });
    expect(response.status).toBe(400);
    expect(JSON.parse(response.body).fields).toEqual(["madeUpByCaller"]);
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it("in enforce mode still saves listed fields", async () => {
    const store = updateStore();
    const response = await save(store, { title: "New" }, { env: ENFORCE });
    expect(response.status).toBe(200);
    expect(store.patchDoc).toHaveBeenCalledTimes(1);
  });

  // The block-list is untouched: every protected name is refused in both
  // modes with the sentence it was refused with before, and is never
  // recorded as "outside the list" (the save stopped before the list).
  it.each([REPORT, ENFORCE])("still refuses every protected name with its own sentence (%o)", async (env) => {
    for (const name of FORBIDDEN_CONTENT_UPDATE_KEYS) {
      const store = updateStore();
      const response = await save(store, { [name]: "x" }, { env });
      expect(response.status, name).toBe(400);
      expect(JSON.parse(response.body).error, name).toContain(
        `updates cannot modify protected field: ${name}`,
      );
      expect(store.patchDoc, name).not.toHaveBeenCalled();
      expect(auditRows(store), name).toHaveLength(0);
    }
  });

  it("still refuses a dotted name and the recording id in other capitals", async () => {
    for (const name of ["originRef.label", "SourceRecordingId"]) {
      const store = updateStore();
      const response = await save(store, { [name]: "x" });
      expect(response.status, name).toBe(400);
      expect(auditRows(store), name).toHaveLength(0);
    }
  });
});

describe("createContentItem and the list", () => {
  const create = (store, data, { env = REPORT, user = PERSON, context = makeContext(), role = "editor" } = {}) =>
    createContentCreateHandler({ guard: guardAs(user, role), store, now, uuid: () => "new-id", env })(
      makeRequest({ data, runEditorialCritique: false }),
      context,
    );
  const stored = (store) =>
    store.upsertDoc.mock.calls.find(([container]) => container === "content")?.[1];

  it("in report mode creates the piece with a field outside the list, and records it", async () => {
    const store = createStore();
    const context = makeContext();
    const response = await create(store, { ...NEW_PIECE, madeUpByCaller: "kept" }, { context });
    expect(response.status).toBe(200);
    expect(stored(store).madeUpByCaller).toBe("kept");
    expect(auditRows(store)).toHaveLength(1);
    expect(auditRows(store)[0].details).toMatchObject({ route: "create", mode: "report", actor: "person", fields: ["madeUpByCaller"] });
    expect(logLines(context).some((line) => line.startsWith("[content-fields] report: create"))).toBe(true);
  });

  it("records an agent key's create as an agent key's, and does not refuse it", async () => {
    const store = createStore();
    const response = await create(store, { ...NEW_PIECE, madeUpByCaller: "kept" }, { user: AGENT_USER });
    expect(response.status).toBe(200);
    expect(auditRows(store)[0].details.actor).toBe("agent-key");
  });

  it("records nothing for a create of listed fields", async () => {
    const store = createStore();
    const response = await create(store, NEW_PIECE);
    expect(response.status).toBe(200);
    expect(auditRows(store)).toHaveLength(0);
  });

  it("does not count the fields a create drops, and still drops them", async () => {
    const store = createStore();
    const response = await create(store, { ...NEW_PIECE, deepReview: { verdict: "x" }, softDeletedAt: "2026-01-01" });
    expect(response.status).toBe(200);
    expect(stored(store).deepReview).toBeUndefined();
    expect(stored(store).softDeletedAt).toBeUndefined();
    expect(auditRows(store)).toHaveLength(0);
  });

  it("records a protected name a create still stores as sent", async () => {
    const store = createStore();
    const response = await create(store, { ...NEW_PIECE, reviewedBy: "someone" });
    expect(response.status).toBe(200);
    expect(auditRows(store)[0].details.fields).toEqual(["reviewedBy"]);
  });

  it("still refuses an address field before the list is read", async () => {
    const store = createStore();
    const response = await create(store, { ...NEW_PIECE, publishedUrl: "https://example.com/x", madeUpByCaller: 1 });
    expect(response.status).toBe(400);
    expect(JSON.parse(response.body).error).toContain("a new piece cannot set protected field: publishedUrl");
    expect(auditRows(store)).toHaveLength(0);
  });

  it("still asks for the publisher role before the list is read", async () => {
    const store = createStore();
    const response = await create(store, { ...NEW_PIECE, Live: true, madeUpByCaller: 1 });
    expect(response.status).toBe(403);
    expect(auditRows(store)).toHaveLength(0);
  });

  it("in enforce mode refuses the create and writes no piece", async () => {
    const store = createStore();
    const response = await create(store, { ...NEW_PIECE, madeUpByCaller: "x" }, { env: ENFORCE });
    expect(response.status).toBe(400);
    expect(JSON.parse(response.body).code).toBe("FIELD_NOT_WRITABLE");
    expect(stored(store)).toBeUndefined();
  });

  it("in enforce mode still creates a piece of listed fields", async () => {
    const store = createStore();
    const response = await create(store, NEW_PIECE, { env: ENFORCE });
    expect(response.status).toBe(200);
    expect(stored(store).id).toBe("new-id");
  });
});
