/**
 * createContentItem handler — behavior pinned to the Site-Main source
 * (:3047-3140): dedup 409, quality-gate 422 with forceQualityBypass, the
 * runEditorialCritique opt-out, and the exact document shape written.
 */
import { describe, it, expect, vi } from "vitest";
import {
  createContentCreateHandler,
  QUALITY_ENFORCED_STATUSES,
} from "./content-create.js";
import { defaultTaxonomy } from "./taxonomy.js";
import {
  PIECE_ADDRESS_FIELDS,
  PIECE_ADDRESS_REASON,
  SCHEDULE_AND_DELETE_FIELDS,
} from "./content-update-validation.js";
import { AGENT_USER } from "../agent-content/keys.js";
import { CREATE_SERVER_FIELDS } from "./content-create-fields.js";

const context = { log: vi.fn(), error: vi.fn() };

const allowGuard = {
  requireRole: vi.fn(async () => ({
    user: { oid: "oid-1", preferred_username: "editor@hcw.dev" },
    role: "editor",
    error: null,
  })),
};
const denyGuard = {
  requireRole: vi.fn(async () => ({
    user: null,
    role: null,
    error: { status: 403, body: '{"ok":false}' },
  })),
};

const makeRequest = (body) => ({
  method: "POST",
  json: async () => {
    if (body === undefined) throw new SyntaxError("no body");
    return body;
  },
});

function makeStore(over = {}) {
  return {
    queryDocs: vi.fn(async () => []), // dedup stages find nothing by default
    upsertDoc: vi.fn(async (_c, d) => d),
    ...over,
  };
}

const fixed = {
  now: () => new Date("2026-08-06T12:00:00.000Z"),
  uuid: () => "fixed-uuid",
};

/** A framework submission that clears its contract (mirrors the quality tests). */
const paragraph = (n) =>
  Array.from(
    { length: n },
    (_, i) => `Sentence ${i} with concrete hybrid-cloud detail.`,
  ).join(" ");
const readyFramework = {
  type: "framework",
  publishTarget: "framework",
  Title: "Migration Readiness Framework",
  summary: paragraph(6),
  overviewHtml: paragraph(30),
  frameworkConcepts: [
    { label: "Discover", summary: "Inventory the estate." },
    { label: "Assess", summary: "Score each workload." },
    { label: "Mobilize", summary: "Stand up the landing zone." },
  ],
};

describe("createContentItem auth and input", () => {
  it("passes guard denials through and never touches the store", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({
      guard: denyGuard,
      store,
      ...fixed,
    });
    const res = await handler(makeRequest({ data: { Title: "X" } }), context);
    expect(res.status).toBe(403);
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });

  it("treats a missing or malformed body as an empty draft, like the source default", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store,
      ...fixed,
    });
    const res = await handler(makeRequest(undefined), context);
    expect(res.status).toBe(200);
    const doc = store.upsertDoc.mock.calls[0][1];
    expect(doc.type).toBe("blog");
    expect(doc.contentStatus).toBe("draft");
  });
});

describe("createContentItem refuses the address fields (#1993)", () => {
  it.each(PIECE_ADDRESS_FIELDS)(
    "refuses %s with the save's reason, and writes nothing",
    async (field) => {
      for (const value of [
        "https://hybridcloudworks.com/azure/blog/x",
        "",
        null,
      ]) {
        const store = makeStore();
        const handler = createContentCreateHandler({
          guard: allowGuard,
          store,
          ...fixed,
        });
        const res = await handler(
          makeRequest({ data: { Title: "X", [field]: value } }),
          context,
        );
        expect(res.status).toBe(400);
        const { error } = JSON.parse(res.body);
        expect(error).toContain(field);
        expect(error).toContain(PIECE_ADDRESS_REASON);
        expect(store.queryDocs).not.toHaveBeenCalled();
        expect(store.upsertDoc).not.toHaveBeenCalled();
      }
    },
  );

  it("still creates a piece that names no address field", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store,
      ...fixed,
    });
    const res = await handler(makeRequest({ data: { Title: "X" } }), context);
    expect(res.status).toBe(200);
    const doc = store.upsertDoc.mock.calls[0][1];
    for (const field of PIECE_ADDRESS_FIELDS) expect(doc).not.toHaveProperty(field);
  });
});

describe("createContentItem normalization", () => {
  it("normalizes unknown types to blog and news-era targets to blog", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store,
      ...fixed,
    });
    await handler(
      makeRequest({
        data: { type: "Mystery", publishTarget: "published_news", Title: "T" },
      }),
      context,
    );
    const doc = store.upsertDoc.mock.calls[0][1];
    expect(doc.type).toBe("blog");
    expect(doc.publishTarget).toBe("blog");
  });

  it("keeps a supported type and lets the target fall back to it", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store,
      ...fixed,
    });
    await handler(
      makeRequest({ data: { type: "framework", Title: "T" } }),
      context,
    );
    const doc = store.upsertDoc.mock.calls[0][1];
    expect(doc.type).toBe("framework");
    expect(doc.publishTarget).toBe("framework");
  });
});

describe("createContentItem taxonomy (ADR 0033 §4)", () => {
  it("stores an enabled kind and idea origin, and nothing when neither is sent", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store,
      ...fixed,
    });
    await handler(
      makeRequest({
        data: { Title: "T", kind: "Tutorial", ideaOrigin: "audience-question" },
      }),
      context,
    );
    expect(store.upsertDoc.mock.calls[0][1]).toMatchObject({
      kind: "tutorial",
      ideaOrigin: "audience-question",
    });

    await handler(makeRequest({ data: { Title: "U" } }), context);
    const plain = store.upsertDoc.mock.calls[1][1];
    expect(plain).not.toHaveProperty("kind");
    expect(plain).not.toHaveProperty("ideaOrigin");
  });

  it("400s an unknown id, naming the allowed ones, before any dedup read", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store,
      ...fixed,
    });
    const res = await handler(
      makeRequest({ data: { Title: "T", kind: "haiku" } }),
      context,
    );
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body).error).toMatch(
      /kind "haiku" is not a known kind; allowed: article, tutorial/,
    );
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });

  it("refuses a disabled id on a NEW record, reading the saved taxonomy", async () => {
    // The saved document keeps every built-in id (the normaliser insists);
    // one of them is switched off.
    const taxonomy = defaultTaxonomy();
    taxonomy.kinds = taxonomy.kinds.map((k) =>
      k.id === "tutorial" ? { ...k, enabled: false } : k,
    );
    const store = makeStore({ readDoc: vi.fn(async () => taxonomy) });
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store,
      ...fixed,
    });
    const res = await handler(
      makeRequest({ data: { Title: "T", kind: "tutorial" } }),
      context,
    );
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body).error).toMatch(
      /kind "tutorial" is disabled; allowed: article, documentation/,
    );
    expect(store.readDoc).toHaveBeenCalledWith(
      "admin_config",
      "content_taxonomy",
      expect.anything(),
    );
  });
});

describe("createContentItem dedup", () => {
  it("409s with the stage reason and existing id, writing nothing", async () => {
    const store = makeStore({
      queryDocs: vi.fn(async (_c, query) =>
        query.includes('c["sourceUrl"]') ? [{ id: "existing-1" }] : [],
      ),
    });
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store,
      ...fixed,
    });
    const res = await handler(
      makeRequest({ data: { Title: "T", sourceUrl: "https://example.com/a" } }),
      context,
    );
    expect(res.status).toBe(409);
    expect(JSON.parse(res.body)).toEqual({
      success: false,
      error: "Duplicate content detected",
      duplicateReason: "exact_url",
      existingId: "existing-1",
    });
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });
});

describe("createContentItem quality gate", () => {
  it("allows a thin draft — quality is only enforced on elevated statuses", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store,
      ...fixed,
    });
    const res = await handler(
      makeRequest({ data: { Title: "Thin", postContent: "Too short." } }),
      context,
    );
    expect(res.status).toBe(200);
  });

  it("422s an elevated status that fails the gate, echoing the report", async () => {
    const store = makeStore();
    // A publisher: "published" is among the statuses, and only a publisher
    // may create in it (#1888), so the gate is what answers here.
    const publisherGuard = {
      requireRole: vi.fn(async () => ({ user: { oid: "oid-1" }, role: "publisher", error: null })),
    };
    const handler = createContentCreateHandler({
      guard: publisherGuard,
      store,
      ...fixed,
    });
    for (const contentStatus of QUALITY_ENFORCED_STATUSES) {
      store.upsertDoc.mockClear();
      const res = await handler(
        makeRequest({
          data: { Title: "Thin", postContent: "Too short.", contentStatus },
        }),
        context,
      );
      expect(res.status).toBe(422);
      const body = JSON.parse(res.body);
      expect(body.error).toBe("Content quality gate failed");
      expect(body.contentQuality.ready).toBe(false);
      expect(store.upsertDoc).not.toHaveBeenCalled();
    }
  });

  it("honors forceQualityBypass exactly at boolean true", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store,
      ...fixed,
    });
    const data = {
      Title: "Thin",
      postContent: "Too short.",
      contentStatus: "approved",
    };
    expect(
      (await handler(makeRequest({ data, forceQualityBypass: true }), context))
        .status,
    ).toBe(200);
    expect(
      (await handler(makeRequest({ data, forceQualityBypass: "yes" }), context))
        .status,
    ).toBe(422);
  });

  it("refuses a copied web page's controls at an enforced status even with the bypass", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({ guard: allowGuard, store, ...fixed });
    const data = {
      Title: "Example Updates",
      postContent: "Save filters\n\nClear filters\n\nApply filters\n\n0 Updates found",
      contentStatus: "approved",
    };
    const res = await handler(makeRequest({ data, forceQualityBypass: true }), context);
    expect(res.status).toBe(422);
    expect(JSON.parse(res.body).contentQuality.copiedSourceSigns).toEqual(["page-furniture"]);
    expect(store.upsertDoc).not.toHaveBeenCalled();
    // The same text as a draft is stored: a draft is still being worked on.
    const draft = await handler(makeRequest({ data: { ...data, contentStatus: "draft" } }), context);
    expect(draft.status).toBe(200);
  });

  it("creates a genuinely ready submission at an elevated status without a bypass", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store,
      ...fixed,
    });
    const res = await handler(
      makeRequest({ data: { ...readyFramework, contentStatus: "approved" } }),
      context,
    );
    expect(res.status).toBe(200);
    expect(store.upsertDoc.mock.calls[0][1].contentQuality.ready).toBe(true);
  });
});

describe("createContentItem critique wiring", () => {
  it("runs the injected critique by default and skips it on the opt-out", async () => {
    const critiqueDraft = vi.fn(async () => null);
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store: makeStore(),
      critiqueDraft,
      ...fixed,
    });

    await handler(
      makeRequest({ data: { Title: "T", postContent: "Body." } }),
      context,
    );
    expect(critiqueDraft).toHaveBeenCalledWith({
      title: "T",
      postContent: "Body.",
    });

    critiqueDraft.mockClear();
    await handler(
      makeRequest({ data: { Title: "T" }, runEditorialCritique: false }),
      context,
    );
    expect(critiqueDraft).not.toHaveBeenCalled();
  });

  it("folds critique issues into the stored quality report", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store,
      critiqueDraft: async () => ({
        verdict: "revise",
        issues: ["Too generic"],
      }),
      ...fixed,
    });
    await handler(
      makeRequest({ data: { Title: "T", postContent: "Body." } }),
      context,
    );
    const doc = store.upsertDoc.mock.calls[0][1];
    expect(doc.contentQuality.critique.verdict).toBe("revise");
    expect(doc.contentQuality.issues.join(" ")).toContain("Too generic");
  });
});

describe("createContentItem document shape", () => {
  it("writes the source field set with a fresh id and ISO timestamps", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store,
      ...fixed,
    });
    const res = await handler(
      makeRequest({
        data: {
          id: "client-supplied", // must never become the document key
          Title: "A Real Title",
          sourceUrl: "https://www.example.com/post?utm_source=x",
          postContent: "Body text.",
        },
      }),
      context,
    );

    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({
      success: true,
      contentId: "fixed-uuid",
    });

    const [container, doc] = store.upsertDoc.mock.calls[0];
    expect(container).toBe("content");
    expect(doc.id).toBe("fixed-uuid");
    expect(doc.storageCollection).toBe("content");
    expect(doc.normalizedUrl).toBe("https://example.com/post");
    expect(doc.normalizedTitle).toBe("a real title");
    expect(doc.createdBy).toBe("editor@hcw.dev");
    expect(doc["Created At"]).toBe("2026-08-06T12:00:00.000Z");
    expect(doc.updatedAt).toBe("2026-08-06T12:00:00.000Z");
    // The readiness report is stored under both names, as the source did.
    expect(doc.imageQuality).toBe(doc.imageReadiness);
    expect(doc.imageLineage).toBeTruthy();
    expect(doc.contentQuality.score).toBeTypeOf("number");
  });

  it("never stores a recording id the caller sent (#2096)", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({ guard: allowGuard, store, ...fixed });
    const res = await handler(
      makeRequest({
        data: {
          Title: "A Real Title",
          postContent: "Body text.",
          sourceRecordingId: "rec-example",
          SourceRecordingId: "rec-example",
          SOURCERECORDINGID: "rec-example",
        },
      }),
      context,
    );
    expect(res.status).toBe(200);
    const [, doc] = store.upsertDoc.mock.calls[0];
    expect(Object.keys(doc).filter((key) => key.toLowerCase() === "sourcerecordingid")).toEqual([]);
  });
});

describe("createContentItem originRef (#1886)", () => {
  const PROGRAM = {
    id: "program-example",
    docType: "program",
    name: "Example Program",
    requirements: [],
  };
  const readDoc = vi.fn(async (container, id) =>
    container === "ambassador" && id === PROGRAM.id ? PROGRAM : null,
  );

  it("stores the checked reference, never the caller's own label", async () => {
    const store = makeStore({ readDoc });
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store,
      ...fixed,
    });
    const res = await handler(
      makeRequest({
        data: { Title: "T", originRef: { page: "ambassador", id: PROGRAM.id } },
      }),
      context,
    );
    expect(res.status).toBe(200);
    expect(store.upsertDoc.mock.calls[0][1].originRef).toEqual({
      page: "ambassador",
      id: PROGRAM.id,
      part: null,
      label: "Example Program",
    });
  });

  it("refuses a reference to a record that does not exist, and writes nothing", async () => {
    const store = makeStore({ readDoc });
    const handler = createContentCreateHandler({
      guard: allowGuard,
      store,
      ...fixed,
    });
    const res = await handler(
      makeRequest({
        data: {
          Title: "T",
          originRef: { page: "ambassador", id: "program-none" },
        },
      }),
      context,
    );
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body).error).toBe(
      "No Ambassador program has that id.",
    );
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });
});

describe("createContentItem: public content is a publisher's to create (#1888)", () => {
  const guardAs = (role) => ({
    requireRole: vi.fn(async () => ({ user: { oid: "u1" }, role, error: null })),
  });
  const cases = [
    { contentStatus: "published" },
    { contentStatus: "Published_Blog" },
    { contentStatus: "archived" },
    { Status: "Live" },
    { Live: true },
  ];

  it.each(cases)("refuses an editor's create with %o, and writes nothing", async (fields) => {
    const store = makeStore();
    const handler = createContentCreateHandler({ guard: guardAs("editor"), store, ...fixed });
    const res = await handler(makeRequest({ data: { Title: "T", ...fields } }), context);
    expect(res.status).toBe(403);
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });

  it("lets a publisher create published content (the quality gate still applies)", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({ guard: guardAs("publisher"), store, ...fixed });
    const res = await handler(
      makeRequest({ data: { ...readyFramework, contentStatus: "published" } }),
      context,
    );
    expect(res.status).not.toBe(403);
  });

  it("still lets an editor create a draft or an inspected item", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({ guard: guardAs("editor"), store, ...fixed });
    const res = await handler(makeRequest({ data: { Title: "T", contentStatus: "draft" } }), context);
    expect(res.status).toBe(200);
  });
});

describe("createContentItem and the Deep review (ADR 0051)", () => {
  it("never stores a Deep review sent with a create, so no sign-off can be planted", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({ guard: allowGuard, store, ...fixed });
    const res = await handler(
      makeRequest({
        data: { Title: "T", deepReview: { status: "complete", verdict: "SIGN_OFF" }, draftWriter: { noteIds: ["n1"] }, articleAudio: { live: {} }, listenAudio: { url: "x" } },
      }),
      context,
    );
    expect(res.status).toBe(200);
    expect(store.upsertDoc.mock.calls[0][1]).not.toHaveProperty("deepReview");
    // Nor a writer record: its job trusts the note ids in it.
    expect(store.upsertDoc.mock.calls[0][1]).not.toHaveProperty("draftWriter");
    // Nor audio this article never had (ADR 0056).
    expect(store.upsertDoc.mock.calls[0][1]).not.toHaveProperty("articleAudio");
    expect(store.upsertDoc.mock.calls[0][1]).not.toHaveProperty("listenAudio");
  });
});

describe("createContentItem and the schedule and soft-delete fields", () => {
  const guardFor = (user, role) => ({
    requireRole: vi.fn(async () => ({ user, role, error: null })),
  });
  const PERSON = { oid: "oid-1", preferred_username: "editor@hcw.dev" };

  it.each(
    [
      ["an editor", guardFor(PERSON, "editor")],
      ["a publisher", guardFor(PERSON, "publisher")],
      ["an agent key", guardFor(AGENT_USER, "editor")],
    ].flatMap(([who, guard]) => SCHEDULE_AND_DELETE_FIELDS.map((field) => [field, who, guard])),
  )("creates the piece without %s when %s sends it", async (field, _who, guard) => {
    const store = makeStore();
    const handler = createContentCreateHandler({ guard, store, ...fixed });
    const res = await handler(
      makeRequest({
        data: { Title: "T", contentStatus: "approved", [field]: "2020-01-01T00:00:00.000Z" },
        forceQualityBypass: true,
      }),
      context,
    );
    expect(res.status).toBe(200);
    // The answer names the field it left out, so a caller cannot take the 200 for "scheduled".
    expect(JSON.parse(res.body).ignoredFields).toEqual([field]);
    const doc = store.upsertDoc.mock.calls[0][1];
    expect(doc).toMatchObject({ Title: "T", contentStatus: "approved" });
    for (const name of SCHEDULE_AND_DELETE_FIELDS) expect(doc).not.toHaveProperty(name);
  });

  it("drops all four at once and keeps the rest of the piece as sent", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({ guard: guardFor(AGENT_USER, "editor"), store, ...fixed });
    const res = await handler(
      makeRequest({
        data: {
          Title: "T",
          summary: "Kept",
          publishedDate: "2026-08-06",
          ...Object.fromEntries(SCHEDULE_AND_DELETE_FIELDS.map((field) => [field, null])),
        },
      }),
      context,
    );
    expect(res.status).toBe(200);
    // Sent as null (a copied document carries them so): dropped, and not worth a note.
    expect(JSON.parse(res.body)).not.toHaveProperty("ignoredFields");
    const doc = store.upsertDoc.mock.calls[0][1];
    expect(doc).toMatchObject({ Title: "T", publishedDate: "2026-08-06", contentStatus: "draft" });
    for (const name of SCHEDULE_AND_DELETE_FIELDS) expect(doc).not.toHaveProperty(name);
  });
});

describe("createContentItem and the fields the server sets itself", () => {
  const guardFor = (user, role) => ({
    requireRole: vi.fn(async () => ({ user, role, error: null })),
  });
  const PERSON = { oid: "oid-1", preferred_username: "editor@hcw.dev" };
  /** A value of a kind the field would hold; `true` for the retired flag, which is kept as false. */
  const valueFor = (field) => (field === "approvedForNews" ? true : "sent-by-the-caller");

  it.each(
    [
      ["an editor", guardFor(PERSON, "editor")],
      ["a publisher", guardFor(PERSON, "publisher")],
      ["an agent key", guardFor(AGENT_USER, "editor")],
    ].flatMap(([who, guard]) => CREATE_SERVER_FIELDS.map((field) => [field, who, guard])),
  )("creates the piece without %s when %s sends it, and names it in ignoredFields", async (field, _who, guard) => {
    const store = makeStore();
    const handler = createContentCreateHandler({ guard, store, ...fixed });
    const res = await handler(
      makeRequest({ data: { Title: "T", summary: "Kept", [field]: valueFor(field) } }),
      context,
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).ignoredFields).toEqual([field]);
    const doc = store.upsertDoc.mock.calls[0][1];
    expect(doc).toMatchObject({ Title: "T", summary: "Kept", contentStatus: "draft" });
    expect(doc).not.toHaveProperty(field);
  });

  it("drops every one of them at once and stores the rest of the piece as sent", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({ guard: guardFor(PERSON, "editor"), store, ...fixed });
    const res = await handler(
      makeRequest({
        data: {
          Title: "T",
          summary: "Kept",
          keyTopics: ["a"],
          ...Object.fromEntries(CREATE_SERVER_FIELDS.map((field) => [field, valueFor(field)])),
        },
      }),
      context,
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).ignoredFields).toEqual(CREATE_SERVER_FIELDS);
    const doc = store.upsertDoc.mock.calls[0][1];
    expect(doc).toMatchObject({ Title: "T", summary: "Kept", keyTopics: ["a"] });
    for (const field of CREATE_SERVER_FIELDS) expect(doc, field).not.toHaveProperty(field);
  });

  it("still stores the fields a create handles itself", async () => {
    const store = makeStore();
    const handler = createContentCreateHandler({ guard: guardFor(PERSON, "publisher"), store, ...fixed });
    const res = await handler(
      makeRequest({
        data: {
          Title: "T",
          type: "framework",
          contentStatus: "draft",
          Status: "Draft",
          Live: false,
          publishedAt: "2026-07-01T00:00:00.000Z",
          "Published At": "2026-07-01T00:00:00.000Z",
          publishedDate: "2026-07-01",
          createdBy: "someone-else",
          updatedAt: "2020-01-01T00:00:00.000Z",
          approvedForNews: false,
        },
      }),
      context,
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).not.toHaveProperty("ignoredFields");
    expect(store.upsertDoc.mock.calls[0][1]).toMatchObject({
      type: "framework",
      contentStatus: "draft",
      Status: "Draft",
      Live: false,
      publishedAt: "2026-07-01T00:00:00.000Z",
      "Published At": "2026-07-01T00:00:00.000Z",
      publishedDate: "2026-07-01",
      approvedForNews: false,
      // Overwritten with the server's own values, not the ones sent.
      createdBy: "editor@hcw.dev",
      updatedAt: "2026-08-06T12:00:00.000Z",
      "Created At": "2026-08-06T12:00:00.000Z",
    });
  });
});
