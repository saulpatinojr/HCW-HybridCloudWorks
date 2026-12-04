import { AGENT_USER, KEY_RECORD_ID } from "./agent-content/keys.js";
import { describe, it, expect, vi } from "vitest";
import {
  createCmsContentHandlers,
  ADMIN_CONTENT_SNAPSHOT_FIELDS,
  LIST_DEFAULT_LIMIT,
  LIST_MAX_LIMIT,
  LIST_SEARCH_MAX_CHARS,
  LIST_SEARCH_MIN_CHARS,
  LIST_SORT_FIELDS,
  VERSIONS_LIST_LIMIT,
} from "./cms-content.js";
import {
  SQL_NOT_SOFT_DELETED,
  SQL_PUBLIC_CLAUSE,
  SQL_PUBLIC_DOCUMENT,
} from "./public-read-rules.js";

const context = { log: vi.fn(), error: vi.fn() };

const allowGuard = {
  requireRole: vi.fn(async () => ({
    user: { oid: "u1" },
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

const makeRequest = ({
  method = "GET",
  query = {},
  params = {},
  body,
} = {}) => ({
  method,
  query: { get: (k) => query[k] ?? null },
  params,
  json: async () => {
    if (body === undefined) throw new SyntaxError("no body");
    return body;
  },
});

function makeStore(over = {}) {
  return {
    queryDocs: vi.fn(async () => [{ id: "a" }, { id: "b" }]),
    readDoc: vi.fn(async () => ({ id: "a", Title: "T" })),
    upsertDoc: vi.fn(async (_c, d) => d),
    deleteDoc: vi.fn(async () => {}),
    ...over,
  };
}

describe("cms content list", () => {
  it("passes guard denials through untouched on every handler", async () => {
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: denyGuard, store });
    for (const call of [
      h.list(makeRequest(), context),
      h.get(makeRequest({ query: { contentId: "a" } }), context),
      h.remove(makeRequest({ method: "DELETE", params: { id: "a" } }), context),
    ]) {
      expect((await call).status).toBe(403);
    }
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect(store.deleteDoc).not.toHaveBeenCalled();
  });

  it("projects the admin snapshot fields, never SELECT *", async () => {
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: allowGuard, store });
    await h.list(makeRequest(), context);
    const [container, query] = store.queryDocs.mock.calls[0];
    expect(container).toBe("content");
    expect(query).not.toContain("SELECT *");
    expect(query).toContain("c.id");
    // spot-check the awkward real field names survive quoting
    for (const f of [
      "CD Url",
      "Cover Image",
      "Published At",
      "contentStatus",
    ]) {
      expect(query).toContain(`c["${f}"]`);
    }
  });

  it("defaults the limit and clamps it at the source maximum", async () => {
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: allowGuard, store });

    await h.list(makeRequest(), context);
    expect(store.queryDocs.mock.calls[0][2]).toContainEqual({
      name: "@limit",
      value: LIST_DEFAULT_LIMIT,
    });

    await h.list(makeRequest({ query: { limit: "5000" } }), context);
    expect(store.queryDocs.mock.calls[1][2]).toContainEqual({
      name: "@limit",
      value: LIST_MAX_LIMIT,
    });

    // `?limit=abc` produced `TOP NaN`, a 500 carrying raw Cosmos error text;
    // `?limit=0` and negatives produced `TOP 0`, a silently empty list
    // (T-310).
    for (const bad of ["abc", "0", "-5", "", "NaN"]) {
      store.queryDocs.mockClear();
      await h.list(makeRequest({ query: { limit: bad } }), context);
      const limit = store.queryDocs.mock.calls[0][2].find(
        (p) => p.name === "@limit",
      ).value;
      expect(Number.isInteger(limit)).toBe(true);
      expect(limit).toBeGreaterThanOrEqual(1);
      expect(limit).toBeLessThanOrEqual(LIST_MAX_LIMIT);
    }
  });

  it("filters by contentStatus only when asked, via parameter not interpolation", async () => {
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: allowGuard, store });

    await h.list(makeRequest(), context);
    expect(store.queryDocs.mock.calls[0][1]).not.toContain("WHERE");

    await h.list(makeRequest({ query: { status: "x' OR 1=1" } }), context);
    const [, query, params] = store.queryDocs.mock.calls[1];
    expect(query).toContain("c.contentStatus = @status");
    expect(query).not.toContain("OR 1=1");
    expect(params).toContainEqual({ name: "@status", value: "x' OR 1=1" });
  });

  it("supports multi-status and live filters for the workflow pages", async () => {
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: allowGuard, store });

    await h.list(
      makeRequest({ query: { status: "editing,approved_blog" } }),
      context,
    );
    const [, multiQuery, multiParams] = store.queryDocs.mock.calls[0];
    expect(multiQuery).toContain("ARRAY_CONTAINS(@statuses, c.contentStatus)");
    expect(multiParams).toContainEqual({
      name: "@statuses",
      value: ["editing", "approved_blog"],
    });

    await h.list(makeRequest({ query: { live: "true" } }), context);
    expect(store.queryDocs.mock.calls[1][1]).toContain("c.Live = true");

    // Workflow-page fields ride in the projection.
    for (const f of ["scheduledPublishDate", "softDeletedAt", "blogEditedAt"]) {
      expect(store.queryDocs.mock.calls[0][1]).toContain(`c["${f}"]`);
    }
  });
});

describe("cms content list taxonomy filters and ordering (ADR 0033)", () => {
  it("projects kind and ideaOrigin so every list can show the chips", async () => {
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: allowGuard, store });
    await h.list(makeRequest(), context);
    expect(store.queryDocs.mock.calls[0][1]).toContain('c["kind"]');
    expect(store.queryDocs.mock.calls[0][1]).toContain('c["ideaOrigin"]');
  });

  it("?kind= matches the stored kind OR the kind an unclassified record derives from its type", async () => {
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: allowGuard, store });
    await h.list(makeRequest({ query: { kind: "Reference-Guide" } }), context);
    const [, query, params] = store.queryDocs.mock.calls[0];
    expect(query).toContain("c.kind = @kind");
    expect(query).toContain("ARRAY_CONTAINS(@kindTypes, LOWER(c.type))");
    expect(params).toContainEqual({ name: "@kind", value: "reference-guide" });
    expect(params).toContainEqual({
      name: "@kindTypes",
      value: ["framework", "architecture"],
    });

    // A kind nothing derives to filters on the stored field alone.
    store.queryDocs.mockClear();
    await h.list(makeRequest({ query: { kind: "newsletter" } }), context);
    expect(store.queryDocs.mock.calls[0][1]).toMatch(/WHERE c\.kind = @kind$/);
  });

  it("?ideaOrigin= matches the stored origin OR the one an unclassified record derives from its source", async () => {
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: allowGuard, store });
    await h.list(
      makeRequest({ query: { ideaOrigin: "imported-source" } }),
      context,
    );
    const [, query, params] = store.queryDocs.mock.calls[0];
    expect(query).toContain("c.ideaOrigin = @ideaOrigin");
    expect(query).toContain("ARRAY_CONTAINS(@originSources, c.source)");
    expect(query).not.toContain("@knownSources");
    expect(params).toContainEqual({
      name: "@originSources",
      value: ["firecrawl", "manual_url", "forge-url"],
    });

    // `manual` is also what an unknown or absent source derives to.
    store.queryDocs.mockClear();
    await h.list(makeRequest({ query: { ideaOrigin: "manual" } }), context);
    const [, manualQuery, manualParams] = store.queryDocs.mock.calls[0];
    expect(manualQuery).toContain(
      "NOT ARRAY_CONTAINS(@knownSources, c.source)",
    );
    expect(manualParams).toContainEqual({
      name: "@originSources",
      value: ["drafts", "repo"],
    });
  });

  it("orders only when asked, by one of the named timestamps, newest first", async () => {
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: allowGuard, store });

    await h.list(makeRequest({ query: { live: "true" } }), context);
    expect(store.queryDocs.mock.calls[0][1]).not.toContain("ORDER BY");

    await h.list(
      makeRequest({ query: { live: "true", sort: "publishedAt" } }),
      context,
    );
    expect(store.queryDocs.mock.calls[1][1]).toMatch(
      /WHERE c\.Live = true ORDER BY c\["publishedAt"\] DESC$/,
    );

    const bad = await h.list(
      makeRequest({ query: { sort: "c.id; DROP" } }),
      context,
    );
    expect(bad.status).toBe(400);
    expect(JSON.parse(bad.body).error).toContain(LIST_SORT_FIELDS.join(", "));
    expect(store.queryDocs).toHaveBeenCalledTimes(2);
  });

  it("?search= filters on title and summary under both casings, case-insensitively from the index (AP-F6, #930)", async () => {
    // A record whose summary lives only in `Summary` (the second casing the
    // module header names) was unreachable by search: the clause read
    // `summary` alone. The clause now names both, and this row is the one
    // the old clause could not have matched.
    const rows = [
      {
        id: "s",
        Title: "Arc on the edge",
        Summary: "Kubernetes at a branch office",
      },
    ];
    const store = makeStore({ queryDocs: vi.fn(async () => rows) });
    const h = createCmsContentHandlers({ guard: allowGuard, store });

    const res = await h.list(
      makeRequest({ query: { search: " Kubernetes " } }),
      context,
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).items).toEqual(rows);
    const [, query, params] = store.queryDocs.mock.calls[0];
    expect(query).toContain(
      '(CONTAINS(c.title, @search, true) OR CONTAINS(c["Title"], @search, true) OR CONTAINS(c.summary, @search, true) OR CONTAINS(c["Summary"], @search, true))',
    );
    // LOWER(field) is not index-served: with it every search loaded the
    // whole container. CONTAINS's case-insensitive argument replaces it, so
    // the parameter is the trimmed term as typed, not lowercased.
    expect(query).not.toMatch(/LOWER\(c\.(title|summary)\)/);
    expect(query).not.toMatch(/LOWER\(c\["(Title|Summary)"\]\)/);
    expect(params).toContainEqual({ name: "@search", value: "Kubernetes" });

    // `q` is the same parameter, and the clause ANDs with the filters.
    store.queryDocs.mockClear();
    await h.list(makeRequest({ query: { q: "arc", live: "true" } }), context);
    const [, liveQuery, liveParams] = store.queryDocs.mock.calls[0];
    expect(liveQuery).toMatch(
      /WHERE c\.Live = true AND \(CONTAINS\(c\.title, @search, true\) OR /,
    );
    expect(liveParams).toContainEqual({ name: "@search", value: "arc" });
  });

  it("400s a search term outside LIST_SEARCH_MIN_CHARS..LIST_SEARCH_MAX_CHARS, as sort does (AP-F6, #930)", async () => {
    // The values a page mirrors before it sends the term; moving one here
    // means moving it there.
    expect([LIST_SEARCH_MIN_CHARS, LIST_SEARCH_MAX_CHARS]).toEqual([2, 100]);
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: allowGuard, store });

    for (const search of ["k", " k ", "x".repeat(LIST_SEARCH_MAX_CHARS + 1)]) {
      const res = await h.list(makeRequest({ query: { search } }), context);
      expect(res.status).toBe(400);
      expect(JSON.parse(res.body)).toEqual({
        error: `search must be ${LIST_SEARCH_MIN_CHARS} to ${LIST_SEARCH_MAX_CHARS} characters`,
      });
    }
    expect(
      (await h.list(makeRequest({ query: { q: "k" } }), context)).status,
    ).toBe(400);
    expect(store.queryDocs).not.toHaveBeenCalled();

    // Both edges are inside the bounds, and a blank term is no search at
    // all rather than a short one.
    for (const query of [
      { search: "x".repeat(LIST_SEARCH_MIN_CHARS) },
      { q: "x".repeat(LIST_SEARCH_MAX_CHARS) },
    ]) {
      expect((await h.list(makeRequest({ query }), context)).status).toBe(200);
      expect(store.queryDocs.mock.calls.at(-1)[1]).toContain("@search");
    }
    expect(
      (await h.list(makeRequest({ query: { search: "   " } }), context)).status,
    ).toBe(200);
    expect(store.queryDocs.mock.calls.at(-1)[1]).not.toContain("@search");
  });
});

describe("content versions (ADR 0033 §1: written on every save, read by nothing until now)", () => {
  it("lists the versions of one record newest first, without the body, editor-guarded", async () => {
    const rows = [
      {
        id: "v2",
        contentId: "c1",
        versionCreatedAt: "2026-10-02",
        draftChars: 12,
      },
    ];
    const store = makeStore({ queryDocs: vi.fn(async () => rows) });
    const h = createCmsContentHandlers({ guard: allowGuard, store });
    const res = await h.listVersions(
      makeRequest({ params: { id: "c1" } }),
      context,
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({
      success: true,
      contentId: "c1",
      versions: rows,
      limit: VERSIONS_LIST_LIMIT,
    });
    const [container, query, params] = store.queryDocs.mock.calls[0];
    expect(container).toBe("content_versions");
    expect(query).not.toContain("c.draft,");
    expect(query).toContain("LENGTH(c.draft) AS draftChars");
    expect(query).toContain(
      "WHERE c.contentId = @contentId ORDER BY c.versionCreatedAt DESC",
    );
    expect(params).toEqual([{ name: "@contentId", value: "c1" }]);

    expect((await h.listVersions(makeRequest(), context)).status).toBe(400);
    const denied = createCmsContentHandlers({ guard: denyGuard, store });
    expect(
      (
        await denied.listVersions(
          makeRequest({ params: { id: "c1" } }),
          context,
        )
      ).status,
    ).toBe(403);
  });

  it("reads one version under its content partition and 404s a version of another record", async () => {
    const store = makeStore({
      readDoc: vi.fn(async (_c, id) =>
        id === "v1" ? { id: "v1", contentId: "c1", draft: "Body" } : null,
      ),
    });
    const h = createCmsContentHandlers({ guard: allowGuard, store });
    const res = await h.getVersion(
      makeRequest({ params: { id: "c1", versionId: "v1" } }),
      context,
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).version.draft).toBe("Body");
    expect(store.readDoc).toHaveBeenCalledWith("content_versions", "v1", "c1");

    expect(
      (
        await h.getVersion(
          makeRequest({ params: { id: "other", versionId: "v1" } }),
          context,
        )
      ).status,
    ).toBe(404);
    expect(
      (await h.getVersion(makeRequest({ params: { id: "c1" } }), context))
        .status,
    ).toBe(400);
  });
});

describe("cms content get", () => {
  it("reads contentId from GET query and from POST body, like the source", async () => {
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: allowGuard, store });

    await h.get(makeRequest({ query: { contentId: "q1" } }), context);
    expect(store.readDoc).toHaveBeenCalledWith("content", "q1", "q1");

    await h.get(
      makeRequest({ method: "POST", body: { contentId: "b1" } }),
      context,
    );
    expect(store.readDoc).toHaveBeenCalledWith("content", "b1", "b1");
  });

  it("400s without contentId and 404s when absent", async () => {
    const h = createCmsContentHandlers({
      guard: allowGuard,
      store: makeStore({ readDoc: async () => null }),
    });
    expect((await h.get(makeRequest(), context)).status).toBe(400);
    const res = await h.get(
      makeRequest({ query: { contentId: "missing" } }),
      context,
    );
    expect(res.status).toBe(404);
    expect(JSON.parse(res.body).error).toContain("missing");
  });
});

describe("cms content remove", () => {
  it("deletes through the store and 400s without an id", async () => {
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: allowGuard, store });

    const removed = await h.remove(
      makeRequest({ method: "DELETE", params: { id: "n1" } }),
      context,
    );
    expect(removed.status).toBe(200);
    expect(store.deleteDoc).toHaveBeenCalledWith("content", "n1");

    expect(
      (await h.remove(makeRequest({ method: "DELETE" }), context)).status,
    ).toBe(400);
  });
});

describe("field list provenance", () => {
  it("carries all the awkward names that different ingestion paths wrote", () => {
    for (const f of [
      "CD Url",
      "Created At",
      "Published At",
      "Cover Image",
      "Title",
      "title",
    ]) {
      expect(ADMIN_CONTENT_SNAPSHOT_FIELDS).toContain(f);
    }
  });
});

describe("cms content list originRef filter (#1886)", () => {
  it("projects originRef and filters by the Page and record that sent the piece", async () => {
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: allowGuard, store });
    await h.list(
      makeRequest({
        query: { originPage: "ambassador", originId: "program-example" },
      }),
      context,
    );
    const [, text, params] = store.queryDocs.mock.calls[0];
    expect(text).toContain('c["originRef"]');
    expect(text).toContain(
      "c.originRef.page = @originPage AND c.originRef.id = @originId",
    );
    expect(params).toContainEqual({
      name: "@originId",
      value: "program-example",
    });
  });

  it("refuses a Page that cannot send work, before any query", async () => {
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: allowGuard, store });
    const res = await h.list(
      makeRequest({ query: { originPage: "cost" } }),
      context,
    );
    expect(res.status).toBe(400);
    expect(store.queryDocs).not.toHaveBeenCalled();
  });
});

describe("cms content list for the agent key with that Page's switch off (review of #1890)", () => {
  const agentGuard = {
    requireRole: vi.fn(async () => ({
      user: AGENT_USER,
      role: "editor",
      error: null,
    })),
  };
  const ref = {
    page: "ambassador",
    id: "program-example",
    part: null,
    label: "Example Program",
  };
  const keyOff = async () => ({
    id: KEY_RECORD_ID,
    capabilities: { "admin.spotlight": false },
  });

  it("lists the content without where it came from", async () => {
    const store = makeStore({
      queryDocs: vi.fn(async () => [{ id: "c1", Title: "T", originRef: ref }]),
      readDoc: vi.fn(keyOff),
    });
    const h = createCmsContentHandlers({ guard: agentGuard, store });
    const res = await h.list(makeRequest(), context);
    expect(JSON.parse(res.body).items).toEqual([{ id: "c1", Title: "T" }]);
  });

  it("refuses a list filtered by that Page, before any query", async () => {
    const store = makeStore({ readDoc: vi.fn(keyOff) });
    const h = createCmsContentHandlers({ guard: agentGuard, store });
    const res = await h.list(
      makeRequest({ query: { originPage: "ambassador" } }),
      context,
    );
    expect(res.status).toBe(403);
    expect(store.queryDocs).not.toHaveBeenCalled();
  });
});

describe("a draft from a recording, read by an agent key (#2096)", () => {
  const agentGuard = {
    requireRole: vi.fn(async () => ({ user: AGENT_USER, role: "editor", error: null })),
  };
  const piece = {
    id: "c1",
    Title: "Example Recording",
    title: "Example Recording",
    normalizedTitle: "example recording",
    recordingTitle: "Example Recording",
    sourceRecordingId: "rec-example",
    source: "recording",
  };
  // The key's own record (every switch on: the Recording Hub names none),
  // and the piece; a version row lives in its own container.
  const readDoc = vi.fn(async (container) => {
    if (container === "content") return piece;
    if (container === "content_versions") {
      return { id: "v1", contentId: "c1", title: "Example Recording", draft: "body" };
    }
    return { id: KEY_RECORD_ID, capabilities: { "admin.pipeline": true, "admin.spotlight": true } };
  });

  it("answers one piece without the recording's id or its title", async () => {
    const h = createCmsContentHandlers({ guard: agentGuard, store: makeStore({ readDoc }) });
    const res = await h.get(makeRequest({ query: { contentId: "c1" } }), context);
    expect(res.status).toBe(200);
    const { item } = JSON.parse(res.body);
    expect(item).not.toHaveProperty("sourceRecordingId");
    expect(item).not.toHaveProperty("recordingTitle");
    expect(item).not.toHaveProperty("normalizedTitle");
    expect(item.Title).toBe("Untitled draft");
    expect(res.body).not.toContain("rec-example");
    expect(res.body).not.toContain("Example Recording");
  });

  it("answers the same piece to a person as it is stored", async () => {
    const h = createCmsContentHandlers({ guard: allowGuard, store: makeStore({ readDoc }) });
    const res = await h.get(makeRequest({ query: { contentId: "c1" } }), context);
    expect(JSON.parse(res.body).item).toEqual(piece);
  });

  it("lists the piece the same way, and projects the copy for it", async () => {
    expect(ADMIN_CONTENT_SNAPSHOT_FIELDS).toContain("recordingTitle");
    const store = makeStore({ readDoc, queryDocs: vi.fn(async () => [piece]) });
    const res = await createCmsContentHandlers({ guard: agentGuard, store }).list(makeRequest(), context);
    expect(JSON.parse(res.body).items).toEqual([
      { id: "c1", Title: "Untitled draft", title: "Untitled draft", source: "recording" },
    ]);
  });

  it("hides the title on the piece's versions too, and reads the piece only for a key", async () => {
    const rows = [{ id: "v1", title: "Example Recording" }, { id: "v2", title: "A person's title" }];
    const store = makeStore({ readDoc, queryDocs: vi.fn(async () => rows) });
    const key = createCmsContentHandlers({ guard: agentGuard, store });
    const listed = JSON.parse((await key.listVersions(makeRequest({ params: { id: "c1" } }), context)).body);
    expect(listed.versions.map((row) => row.title)).toEqual(["Untitled draft", "A person's title"]);
    expect(listed).not.toHaveProperty("recordingTitle");
    const one = JSON.parse(
      (await key.getVersion(makeRequest({ params: { id: "c1", versionId: "v1" } }), context)).body,
    );
    expect(one.version.title).toBe("Untitled draft");
    expect(one).not.toHaveProperty("recordingTitle");

    const personStore = makeStore({ readDoc: vi.fn(async () => piece), queryDocs: vi.fn(async () => rows) });
    const person = createCmsContentHandlers({ guard: allowGuard, store: personStore });
    const personListed = JSON.parse(
      (await person.listVersions(makeRequest({ params: { id: "c1" } }), context)).body,
    );
    expect(personListed.versions).toEqual(rows);
    expect(personListed).not.toHaveProperty("recordingTitle");
    expect(personStore.readDoc).not.toHaveBeenCalled();
  });
});

describe("cms content list ?public=true, what a visitor can open (#1992)", () => {
  it("filters by the public site's own rule in SQL, in place of the Live flag", async () => {
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: allowGuard, store });

    await h.list(makeRequest({ query: { live: "true", public: "true", limit: "500" } }), context);
    const [, query] = store.queryDocs.mock.calls[0];
    expect(query).toContain(`WHERE (${SQL_PUBLIC_DOCUMENT})`);
    expect(query).not.toContain("c.Live = true AND");
    expect(query).not.toContain("ORDER BY");

    // Without `public`, `live=true` is still the Live flag (the Editor's live board).
    await h.list(makeRequest({ query: { live: "true" } }), context);
    expect(store.queryDocs.mock.calls[1][1]).toMatch(/WHERE c\.Live = true$/);
  });

  it("every public row the clause admits passes isPublicDocument's three parts", () => {
    // The SQL is the public list's clause, the soft-delete clause and the
    // never-public statuses, the three questions isPublicDocument asks.
    expect(SQL_PUBLIC_DOCUMENT).toContain(SQL_PUBLIC_CLAUSE);
    expect(SQL_PUBLIC_DOCUMENT).toContain(SQL_NOT_SOFT_DELETED);
    expect(SQL_PUBLIC_DOCUMENT).toContain('"drafting"');
  });

  it("the SQL lets every array status through, and the rule decides it (C2)", () => {
    // `String(['published'])` is "published", so the rule calls the row
    // public, while `IN` never matches an array: the SQL must not drop it.
    expect(SQL_PUBLIC_DOCUMENT).toContain(
      `(${SQL_PUBLIC_CLAUSE} OR IS_ARRAY(c.contentStatus))`,
    );
    // A never-public status is refused only as a string, so an array of it
    // reaches the rule, which refuses it.
    expect(SQL_PUBLIC_DOCUMENT).toContain("NOT IS_STRING(c.contentStatus) OR");
  });

  it("answers public=true by isPublicDocument, so the rows are the rule's (C2)", async () => {
    const rows = [
      { id: "array-published", contentStatus: ["published"] },
      { id: "array-drafting", contentStatus: ["drafting"], Status: "Live" },
      { id: "plain-published", contentStatus: "published", Live: false },
      { id: "draft", contentStatus: "drafting", Live: true },
      { id: "flag", Live: true },
      { id: "deleted", Live: true, softDeletedAt: "2026-01-01T00:00:00Z" },
    ];
    const store = makeStore({ queryDocs: vi.fn(async () => rows) });
    const h = createCmsContentHandlers({ guard: allowGuard, store });

    const res = await h.list(
      makeRequest({ query: { public: "true", limit: "500" } }),
      context,
    );
    const body = JSON.parse(res.body);
    expect(body.items.map((r) => r.id)).toEqual([
      "array-published",
      "plain-published",
      "flag",
    ]);
    expect(body.total).toBe(3);

    // Without `public` the rows are answered as the query returned them.
    const plain = await h.list(makeRequest({ query: { live: "true" } }), context);
    expect(JSON.parse(plain.body).items).toHaveLength(rows.length);
  });

  it("orders by _ts, which every document carries (R4)", async () => {
    const store = makeStore();
    const h = createCmsContentHandlers({ guard: allowGuard, store });
    expect(LIST_SORT_FIELDS).toContain("_ts");
    await h.list(
      makeRequest({ query: { public: "true", sort: "_ts", limit: "500" } }),
      context,
    );
    expect(store.queryDocs.mock.calls[0][1]).toMatch(/ORDER BY c\["_ts"\] DESC$/);
  });
});
