/**
 * updateContentItem / transitionContentStatus handlers — behavior pinned to
 * Site-Main cms-functions.js :3564 and :6813, adapted per the module header
 * (patchDoc partial writes, sequential version/audit writes, publisher gate
 * from the guard's resolved role).
 */
import { describe, it, expect, vi } from "vitest";
import {
  CHANGED_SINCE_READ,
  createContentUpdateHandler,
  createContentStatusTransitioner,
  createContentTransitionHandler,
} from "./content-update.js";
import { isPublicDocument } from "../public-reads.js";
import { defaultTaxonomy } from "./taxonomy.js";
import {
  PUBLISH_AND_FORGE_JOB_FIELDS,
  REJECT_ARCHIVE_AND_DELETE_STAMPS,
  SCHEDULE_AND_DELETE_FIELDS,
} from "./content-update-validation.js";
import { AGENT_USER } from "../agent-content/keys.js";

const context = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };

const guardAs = (role) => ({
  requireRole: vi.fn(async () => ({
    user: { oid: "oid-1", preferred_username: "editor@hcw.dev", email: null },
    role,
    error: null,
  })),
});
const denyGuard = {
  requireRole: vi.fn(async () => ({
    user: null,
    role: null,
    error: { status: 403, body: "{}" },
  })),
};

const makeRequest = (body) => ({
  method: "POST",
  headers: { get: (k) => (k === "user-agent" ? "vitest" : null) },
  json: async () => {
    if (body === undefined) throw new SyntaxError("no body");
    return body;
  },
});

function makeStore(over = {}) {
  return {
    readDoc: vi.fn(async () => ({
      id: "c1",
      Title: "Existing",
      contentStatus: "inspected",
    })),
    patchDoc: vi.fn(async () => ({})),
    upsertDoc: vi.fn(async (_c, d) => d),
    queryDocs: vi.fn(async () => []),
    ...over,
  };
}

const fixed = {
  now: () => new Date("2026-08-06T12:00:00.000Z"),
  uuid: () => "fixed-uuid",
};

describe("updateContentItem", () => {
  it("passes guard denials through untouched", async () => {
    const store = makeStore();
    const h = createContentUpdateHandler({ guard: denyGuard, store, ...fixed });
    expect(
      (
        await h(
          makeRequest({ contentId: "c1", updates: { Title: "x" } }),
          context,
        )
      ).status,
    ).toBe(403);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it("400s without contentId/updates and on protected fields", async () => {
    const store = makeStore();
    const h = createContentUpdateHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    expect((await h(makeRequest({}), context)).status).toBe(400);
    const res = await h(
      makeRequest({ contentId: "c1", updates: { contentStatus: "published" } }),
      context,
    );
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body).error).toMatch(
      /protected field: contentStatus/,
    );
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it("400s a PATCH carrying provenance or type, the way it refuses every protected field (ADR 0040)", async () => {
    // Slice A's security finding: an editor could plant a forged upload
    // session under provenance, or retype a document past the interview
    // publish gate. Both are protected now; nothing is read or written.
    const store = makeStore();
    const h = createContentUpdateHandler({ guard: guardAs("editor"), store, ...fixed });
    for (const updates of [
      { provenance: { audio: { uploads: [{ uploadId: "planted" }] } } },
      { type: "interview" },
      { type: "blog" },
      { Title: "fine", provenance: null },
    ]) {
      const res = await h(makeRequest({ contentId: "c1", updates }), context);
      expect(res.status, JSON.stringify(updates)).toBe(400);
      expect(JSON.parse(res.body).error).toMatch(/protected field: (provenance|type)/);
    }
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it("404s when the document does not exist", async () => {
    const store = makeStore({ readDoc: vi.fn(async () => null) });
    const h = createContentUpdateHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    const res = await h(
      makeRequest({ contentId: "nope", updates: { Title: "x" } }),
      context,
    );
    expect(res.status).toBe(404);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it("patches the content doc, then writes a version and an audit row", async () => {
    const store = makeStore();
    const h = createContentUpdateHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    const res = await h(
      makeRequest({
        contentId: "c1",
        updates: { Title: "New Title", blogDraft: "Draft body" },
      }),
      context,
    );
    expect(JSON.parse(res.body)).toEqual({ success: true, contentId: "c1" });

    const [container, id, patch] = store.patchDoc.mock.calls[0];
    expect(container).toBe("content");
    expect(id).toBe("c1");
    expect(patch.Title).toBe("New Title");
    expect(patch.title).toBe("New Title"); // dual-cased by validation
    expect(patch.updatedAt).toBe("2026-08-06T12:00:00.000Z");
    expect(patch.updatedBy).toBe("editor@hcw.dev");

    const versionCall = store.upsertDoc.mock.calls.find(
      ([c]) => c === "content_versions",
    );
    expect(versionCall[1]).toMatchObject({
      id: "fixed-uuid",
      contentId: "c1", // the partition key — every version scoped to its parent
      title: "New Title",
      draft: "Draft body",
      versionReason: "review_updated",
      versionCreatedAt: "2026-08-06T12:00:00.000Z",
    });

    const auditCall = store.upsertDoc.mock.calls.find(
      ([c]) => c === "admin_audit_logs",
    );
    expect(auditCall[1]).toMatchObject({
      action: "content_item_updated",
      contentId: "c1",
      contentTitle: "Existing",
      userId: "oid-1",
    });
    expect(auditCall[1].details.updatedFields).toContain("Title");
  });

  it("writes content BEFORE the version snapshot — the accepted sequential contract", async () => {
    // Owner decision 2026-08-18 (option (a), Site-Main TODO §2): no
    // cross-container batch exists, so the writes are sequential and the
    // ordering IS the durability contract — a crash between them loses one
    // snapshot, while the reverse order could record history for an edit
    // that never happened. See the migration manifest's EXCEPTION ONE notes.
    const store = makeStore();
    const h = createContentUpdateHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    await h(makeRequest({ contentId: "c1", updates: { Title: "T" } }), context);

    const patchOrder = store.patchDoc.mock.invocationCallOrder[0];
    const versionIdx = store.upsertDoc.mock.calls.findIndex(
      ([c]) => c === "content_versions",
    );
    const versionOrder = store.upsertDoc.mock.invocationCallOrder[versionIdx];
    expect(patchOrder).toBeLessThan(versionOrder);
  });

  it("version doc falls back to current data for fields not in the update", async () => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({
        id: "c1",
        Title: "Old",
        summary: "Old summary",
        blogDraft: "Old draft",
      })),
    });
    const h = createContentUpdateHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    await h(
      makeRequest({ contentId: "c1", updates: { category: "Migration" } }),
      context,
    );
    const versionDoc = store.upsertDoc.mock.calls.find(
      ([c]) => c === "content_versions",
    )[1];
    expect(versionDoc.title).toBe("Old");
    expect(versionDoc.summary).toBe("Old summary");
    expect(versionDoc.draft).toBe("Old draft");
  });
});

describe("updateContentItem taxonomy (ADR 0033 §4)", () => {
  // Every built-in id present (the normaliser insists), tutorial switched off.
  const disabledTutorial = defaultTaxonomy();
  disabledTutorial.kinds = disabledTutorial.kinds.map((k) =>
    k.id === "tutorial" ? { ...k, enabled: false } : k,
  );
  /** readDoc answers the taxonomy for admin_config and the record otherwise. */
  const storeWith = (record) =>
    makeStore({
      readDoc: vi.fn(async (container) =>
        container === "admin_config" ? disabledTutorial : record,
      ),
    });

  it("writes a known kind and idea origin, lower-cased", async () => {
    const store = storeWith({ id: "c1", Title: "Existing" });
    const h = createContentUpdateHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    const res = await h(
      makeRequest({
        contentId: "c1",
        updates: { kind: "Article", ideaOrigin: "content-gap" },
      }),
      context,
    );
    expect(res.status).toBe(200);
    expect(store.patchDoc.mock.calls[0][2]).toMatchObject({
      kind: "article",
      ideaOrigin: "content-gap",
    });
  });

  it("400s an unknown or malformed id and writes nothing", async () => {
    const store = storeWith({ id: "c1" });
    const h = createContentUpdateHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    const unknown = await h(
      makeRequest({ contentId: "c1", updates: { ideaOrigin: "rumour" } }),
      context,
    );
    expect(unknown.status).toBe(400);
    expect(JSON.parse(unknown.body).error).toMatch(
      /ideaOrigin "rumour" is not a known idea origin; allowed: manual, content-gap, search-trend/,
    );
    const malformed = await h(
      makeRequest({ contentId: "c1", updates: { kind: "Not An Id" } }),
      context,
    );
    expect(malformed.status).toBe(400);
    expect(JSON.parse(malformed.body).error).toMatch(
      /kind must be a taxonomy id/,
    );
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it("keeps a disabled id the record already carries, and refuses moving onto one", async () => {
    const h = createContentUpdateHandler({
      guard: guardAs("editor"),
      store: storeWith({ id: "c1", kind: "tutorial" }),
      ...fixed,
    });
    const kept = await h(
      makeRequest({ contentId: "c1", updates: { kind: "tutorial" } }),
      context,
    );
    expect(kept.status).toBe(200);

    const store = storeWith({ id: "c2", kind: "article" });
    const h2 = createContentUpdateHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    const moved = await h2(
      makeRequest({ contentId: "c2", updates: { kind: "tutorial" } }),
      context,
    );
    expect(moved.status).toBe(400);
    expect(JSON.parse(moved.body).error).toMatch(
      /kind "tutorial" is disabled; allowed: article, documentation/,
    );
    expect(store.patchDoc).not.toHaveBeenCalled();
  });
});

describe("transitionContentStatus", () => {
  it("reserves the live transition for publishers — editors get 403", async () => {
    const store = makeStore();
    const h = createContentTransitionHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    const res = await h(
      makeRequest({ contentId: "c1", newStatus: "published" }),
      context,
    );
    expect(res.status).toBe(403);
    expect(JSON.parse(res.body).error).toMatch(/publisher access required/);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it("refuses to set a copied web page's controls live, and still sets an ordinary page live", async () => {
    // Made-up text in the shape of a listing page's frame, in a field the
    // page does not show.
    const frame = "Save filters\n\nClear filters\n\nApply filters\n\n0 Updates found";
    const withFrame = makeStore({
      readDoc: vi.fn(async () => ({
        id: "c1",
        Title: "Example Updates",
        contentStatus: "approved",
        // Named a blog, with the copied page in a field only another kind
        // of piece uses: the check reads every kind's fields.
        type: "blog",
        summary: "Two lines.",
        overviewHtml: frame,
      })),
    });
    const h = createContentTransitionHandler({ guard: guardAs("publisher"), store: withFrame, ...fixed });
    const res = await h(makeRequest({ contentId: "c1", newStatus: "published" }), context);
    expect(res.status).toBe(422);
    expect(JSON.parse(res.body).error).toMatch(/copy of a web page's controls/);
    expect(withFrame.patchDoc).not.toHaveBeenCalled();

    const ordinary = makeStore();
    const ok = await createContentTransitionHandler({
      guard: guardAs("publisher"),
      store: ordinary,
      ...fixed,
    })(makeRequest({ contentId: "c1", newStatus: "published" }), context);
    expect(ok.status).toBe(200);
  });

  /**
   * Taking a page off the public site stays a publisher action (AP-F13,
   * #937): Live Pages' Archive replaced softDeleteLivePage, which required
   * publisher, so every edge OUT of published is gated like every edge into
   * it. The document's status is only known after the read, so this refusal
   * is the transitioner's, after it; an editor keeps every edge that starts
   * anywhere else.
   */
  it("reserves every edge out of published for publishers — an editor's archive gets 403", async () => {
    /** A published, live page, read afresh for each edge attempted. */
    const live = () => ({ id: "c1", contentStatus: "published", Live: true });
    const editor = createContentTransitionHandler({
      guard: guardAs("editor"),
      store: makeStore({ readDoc: vi.fn(async () => live()) }),
      ...fixed,
    });
    for (const newStatus of ["archived", "editing", "inspected", "rejected"]) {
      const res = await editor(makeRequest({ contentId: "c1", newStatus }), context);
      expect(res.status, newStatus).toBe(403);
      expect(JSON.parse(res.body).error).toMatch(
        /publisher access required to move a page that is on the public site/,
      );
    }

    const store = makeStore({ readDoc: vi.fn(async () => live()) });
    const publisher = createContentTransitionHandler({
      guard: guardAs("publisher"),
      store,
      ...fixed,
    });
    const res = await publisher(
      makeRequest({ contentId: "c1", newStatus: "archived", reviewNotes: "Archived from Live Pages" }),
      context,
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ from: "published", to: "archived" });
    expect(store.patchDoc.mock.calls[0][2]).toMatchObject({ contentStatus: "archived", Live: false });
  });

  it("leaves an editor every edge that starts off the site: archiving a rejected item, rejecting one in review", async () => {
    for (const [contentStatus, newStatus] of [
      ["rejected", "archived"],
      ["in_review", "rejected"],
      ["inspected", "approved"],
    ]) {
      const store = makeStore({
        readDoc: vi.fn(async () => ({ id: "c1", contentStatus })),
      });
      const h = createContentTransitionHandler({
        guard: guardAs("editor"),
        store,
        ...fixed,
      });
      const res = await h(makeRequest({ contentId: "c1", newStatus }), context);
      expect(res.status, `${contentStatus} → ${newStatus}`).toBe(200);
      expect(store.patchDoc).toHaveBeenCalledTimes(1);
    }
  });

  /**
   * The gate asks what the public site serves, not what contentStatus says
   * (AP-F13, #937). isPublicDocument also serves a `Live: true` document in
   * any status and a legacy `Status: 'Live'` one; gating `published` alone
   * let an editor take either down through `rejected`.
   */
  it("gates a live editing page and a legacy Status 'Live' page like a published one", async () => {
    const shapes = {
      "a live editing page": { id: "c1", contentStatus: "editing", Live: true },
      "a legacy Status 'Live' page": {
        id: "c1",
        contentStatus: "in_review",
        Status: "Live",
      },
    };
    for (const [name, doc] of Object.entries(shapes)) {
      // The premise: the site serves it, though its status is not published.
      expect(isPublicDocument(doc), name).toBe(true);

      const refused = makeStore({ readDoc: vi.fn(async () => ({ ...doc })) });
      const editor = createContentTransitionHandler({
        guard: guardAs("editor"),
        store: refused,
        ...fixed,
      });
      const res = await editor(
        makeRequest({ contentId: "c1", newStatus: "rejected" }),
        context,
      );
      expect(res.status, name).toBe(403);
      expect(refused.patchDoc, name).not.toHaveBeenCalled();
      expect(refused.upsertDoc, name).not.toHaveBeenCalled();

      const allowed = makeStore({ readDoc: vi.fn(async () => ({ ...doc })) });
      const publisher = createContentTransitionHandler({
        guard: guardAs("publisher"),
        store: allowed,
        ...fixed,
      });
      const ok = await publisher(
        makeRequest({ contentId: "c1", newStatus: "rejected" }),
        context,
      );
      expect(ok.status, name).toBe(200);
      expect(allowed.patchDoc.mock.calls[0][2], name).toMatchObject({
        contentStatus: "rejected",
        Live: false,
        Status: "Rejected",
      });
    }
  });

  it("refuses a caller that names no role on a page on the site, rather than waving it through", async () => {
    // The transitioner's own contract, below the HTTP guard: the bot and any
    // future caller must name a role (the bot names super_admin). Undefined
    // is the forgotten argument; null and "" are the guard's empty answers.
    for (const actorRole of [undefined, null, ""]) {
      const store = makeStore({
        readDoc: vi.fn(async () => ({
          id: "c1",
          contentStatus: "published",
          Live: true,
        })),
      });
      const apply = createContentStatusTransitioner({ store, ...fixed });
      const request = { contentId: "c1", newStatus: "rejected" };
      if (actorRole !== undefined) request.actorRole = actorRole;
      const result = await apply(request);
      expect(result, String(actorRole)).toMatchObject({ ok: false, status: 403 });
      expect(store.patchDoc).not.toHaveBeenCalled();
      expect(store.upsertDoc).not.toHaveBeenCalled();
    }

    // Named, it is the role that decides.
    const store = makeStore({
      readDoc: vi.fn(async () => ({
        id: "c1",
        contentStatus: "published",
        Live: true,
      })),
    });
    const apply = createContentStatusTransitioner({ store, ...fixed });
    const result = await apply({
      contentId: "c1",
      newStatus: "rejected",
      actorRole: "super_admin",
    });
    expect(result).toMatchObject({ ok: true, from: "published", to: "rejected" });
  });

  it("lets a publisher publish from an eligible status, stamping Live and publishedAt", async () => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({
        id: "c1",
        contentStatus: "forge_ready",
        type: "blog",
      })),
    });
    const h = createContentTransitionHandler({
      guard: guardAs("publisher"),
      store,
      ...fixed,
    });
    const res = await h(
      makeRequest({ contentId: "c1", newStatus: "published" }),
      context,
    );
    expect(JSON.parse(res.body)).toEqual({
      success: true,
      contentId: "c1",
      legacyBlogId: null,
      collectionName: "content",
      from: "forge_ready",
      to: "published",
    });
    const patch = store.patchDoc.mock.calls[0][2];
    expect(patch.contentStatus).toBe("published");
    expect(patch.Live).toBe(true);
    expect(patch.publishedAt).toBe("2026-08-06T12:00:00.000Z");
  });

  it("400s an illegal transition with the allowed list", async () => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({ id: "c1", contentStatus: "archived" })),
    });
    const h = createContentTransitionHandler({
      guard: guardAs("publisher"),
      store,
      ...fixed,
    });
    // archived → editing: the archive opens back onto review or the site
    // (AP-F13, #937), never straight into the editor.
    const res = await h(
      makeRequest({ contentId: "c1", newStatus: "editing" }),
      context,
    );
    expect(res.status).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.error).toMatch(/Invalid transition: archived → editing/);
    expect(body.allowedTransitions).toEqual([
      "in_review",
      "rejected",
      "published",
    ]);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it("normalizes legacy statuses on both sides of the transition", async () => {
    const store = makeStore({
      // Stored current status is a news-era value; normalizes to published.
      readDoc: vi.fn(async () => ({
        id: "c1",
        contentStatus: "published_news",
      })),
    });
    // A publisher, because the normalised status is `published` and leaving
    // it is a publisher's edge (AP-F13, #937): the legacy spelling is read
    // as live by the gate too.
    const h = createContentTransitionHandler({
      guard: guardAs("publisher"),
      store,
      ...fixed,
    });
    const res = await h(
      makeRequest({ contentId: "c1", newStatus: "archived" }),
      context,
    );
    const body = JSON.parse(res.body);
    expect(body.from).toBe("published");
    expect(body.to).toBe("archived");
    const patch = store.patchDoc.mock.calls[0][2];
    expect(patch.archivedAt).toBe("2026-08-06T12:00:00.000Z");
  });

  it("resolves legacy blogId callers through the publishedBlogId query", async () => {
    const store = makeStore({
      queryDocs: vi.fn(async () => [{ id: "resolved-1" }]),
      readDoc: vi.fn(async () => ({
        id: "resolved-1",
        contentStatus: "inspected",
      })),
    });
    const h = createContentTransitionHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    const res = await h(
      makeRequest({ blogId: "blog-9", newStatus: "in_review" }),
      context,
    );
    const body = JSON.parse(res.body);
    expect(body.contentId).toBe("resolved-1");
    expect(body.legacyBlogId).toBe("blog-9");
    const [, query, params] = store.queryDocs.mock.calls[0];
    expect(query).toContain("c.publishedBlogId = @blogId");
    expect(params).toEqual([{ name: "@blogId", value: "blog-9" }]);
  });

  it("404s an unknown blogId and an unknown contentId", async () => {
    const h1 = createContentTransitionHandler({
      guard: guardAs("editor"),
      store: makeStore(),
      ...fixed,
    });
    expect(
      (
        await h1(
          makeRequest({ blogId: "nope", newStatus: "in_review" }),
          context,
        )
      ).status,
    ).toBe(404);

    const h2 = createContentTransitionHandler({
      guard: guardAs("editor"),
      store: makeStore({ readDoc: vi.fn(async () => null) }),
      ...fixed,
    });
    expect(
      (
        await h2(
          makeRequest({ contentId: "nope", newStatus: "in_review" }),
          context,
        )
      ).status,
    ).toBe(404);
  });

  /**
   * Undo on Live Pages and Restore on the Archive board (AP-F13, #937): the
   * edge back from archived to published, for a publisher, with the stamp
   * cleared and the audit row written like every other edge.
   */
  it("lets a publisher bring an archived page back live, clearing archivedAt, and audits it", async () => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({
        id: "c1",
        Title: "Was live",
        contentStatus: "archived",
        Live: false,
        Status: "Archived",
        archivedAt: "2026-10-15T11:59:00.000Z",
        publishedAt: "2026-10-01T00:00:00.000Z",
      })),
    });
    const h = createContentTransitionHandler({
      guard: guardAs("publisher"),
      store,
      ...fixed,
    });
    const res = await h(
      makeRequest({ contentId: "c1", newStatus: "published", reviewNotes: "Undo" }),
      context,
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toMatchObject({ from: "archived", to: "published" });
    const patch = store.patchDoc.mock.calls[0][2];
    expect(patch.contentStatus).toBe("published");
    expect(patch.Live).toBe(true);
    expect(patch.archivedAt).toBeNull();
    expect("Status" in patch && patch.Status === undefined).toBe(true);
    expect(patch.publishedAt).toBe("2026-10-01T00:00:00.000Z");
    const auditCall = store.upsertDoc.mock.calls.find(([c]) => c === "audits");
    expect(auditCall[1]).toMatchObject({
      action: "status_transition",
      resourceId: "c1",
      changes: {
        before: { contentStatus: "archived" },
        after: { contentStatus: "published" },
        notes: "Undo",
      },
    });
  });

  it("keeps the way back from the archive to publishers, like every edge into published", async () => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({ id: "c1", contentStatus: "archived" })),
    });
    const h = createContentTransitionHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    const res = await h(
      makeRequest({ contentId: "c1", newStatus: "published" }),
      context,
    );
    expect(res.status).toBe(403);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });

  it("restore from rejected clears the rejection marker with an explicit null", async () => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({
        id: "c1",
        contentStatus: "rejected",
        rejectedAt: "2026-01-01",
      })),
    });
    const h = createContentTransitionHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    await h(makeRequest({ contentId: "c1", newStatus: "inspected" }), context);
    const patch = store.patchDoc.mock.calls[0][2];
    expect(patch.rejectedAt).toBeNull();
  });

  it("writes the audit row to the audits container with the transition diff", async () => {
    const store = makeStore();
    const h = createContentTransitionHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    await h(
      makeRequest({
        contentId: "c1",
        newStatus: "in_review",
        reviewNotes: "looks ok",
      }),
      context,
    );
    const auditCall = store.upsertDoc.mock.calls.find(([c]) => c === "audits");
    expect(auditCall[1]).toMatchObject({
      id: "fixed-uuid",
      action: "status_transition",
      resourceId: "c1",
      changes: {
        before: { contentStatus: "inspected" },
        after: { contentStatus: "in_review" },
        notes: "looks ok",
      },
      metadata: { authMethod: "entra_bearer_token" },
    });
  });

  it("400s malformed requests before touching the store", async () => {
    const store = makeStore();
    const h = createContentTransitionHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    expect(
      (await h(makeRequest({ newStatus: "approved" }), context)).status,
    ).toBe(400);
    expect(
      (await h(makeRequest({ contentId: "c1", newStatus: "bogus" }), context))
        .status,
    ).toBe(400);
    expect(store.readDoc).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
  });
});

/**
 * A store over content and blogs with Cosmos's write semantics where these
 * tests lean on them: patchDoc deletes on `undefined` and, given `ifMatch`,
 * refuses a document whose `_etag` moved with a 412; queryDocs answers the
 * linked-blog query as Cosmos would, projecting only the fields its SELECT
 * names, so a field the code reads and the query forgets reads as absent.
 */
function contentAndBlogsStore(initial) {
  const docs = new Map(
    Object.entries(initial).map(([key, doc]) => [
      key,
      { ...doc, _etag: '"e0"' },
    ]),
  );
  let version = 0;
  /** The stored document, or null. */
  const get = (container, id) => docs.get(`${container}/${id}`) ?? null;
  return {
    get,
    /** Delete a document outright, as another session's hard delete would. */
    remove: (container, id) => docs.delete(`${container}/${id}`),
    readDoc: vi.fn(async (container, id) =>
      structuredClone(get(container, id)),
    ),
    patchDoc: vi.fn(async (container, id, updates, { ifMatch } = {}) => {
      const current = get(container, id);
      if (!current) throw Object.assign(new Error("missing"), { code: 404 });
      if (ifMatch && current._etag !== ifMatch) {
        throw Object.assign(new Error("precondition"), { code: 412 });
      }
      const next = { ...current, _etag: `"e${++version}"` };
      for (const [field, value] of Object.entries(updates)) {
        if (value === undefined) delete next[field];
        else next[field] = value;
      }
      docs.set(`${container}/${id}`, next);
      return structuredClone(next);
    }),
    queryDocs: vi.fn(async (container, sql, parameters) => {
      const select = /^SELECT TOP \d+ (.+) FROM c WHERE (.+)$/.exec(sql);
      if (container !== "blogs" || !select) return [];
      const fields = select[1]
        .split(",")
        .map((f) => f.trim().replace(/^c\./, ""));
      const id = parameters.find((p) => p.name === "@id").value;
      return [...docs.entries()]
        .filter(([key]) => key.startsWith("blogs/"))
        .map(([, doc]) => doc)
        .filter(
          (doc) => doc.sourceContentId === id || doc.publishedContentId === id,
        )
        .map((doc) =>
          Object.fromEntries(
            fields
              .filter((f) => f in doc)
              .map((f) => [f, structuredClone(doc[f])]),
          ),
        );
    }),
    upsertDoc: vi.fn(async (_c, d) => d),
  };
}

/** The audit rows a store was asked to write. */
const auditCalls = (store) =>
  store.upsertDoc.mock.calls.filter(([container]) => container === "audits");

/**
 * Hold the next call to `mock` that `matches` until `release()`. `reached`
 * resolves once that call has arrived, so a test can run another transition
 * in the gap, in an order the test fixes rather than one timing happens to
 * produce. Only the first matching call is held.
 */
function pauseBefore(mock, matches) {
  const run = mock.getMockImplementation();
  let arrive;
  let release;
  const reached = new Promise((resolve) => {
    arrive = resolve;
  });
  const released = new Promise((resolve) => {
    release = resolve;
  });
  let armed = true;
  mock.mockImplementation(async (...args) => {
    if (armed && matches(...args)) {
      armed = false;
      arrive();
      await released;
    }
    return run(...args);
  });
  return { reached, release };
}

/**
 * The transition is decided from a read (the publisher gate, the edge), so
 * it is written under that read's ETag (AP-F13, #937): a document that moved
 * in between is refused, not overwritten.
 */
describe("transitionContentStatus under the read's ETag", () => {
  it("conditions the write on the _etag it read", async () => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({
        id: "c1",
        contentStatus: "inspected",
        _etag: '"e3"',
      })),
    });
    const h = createContentTransitionHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    const res = await h(
      makeRequest({ contentId: "c1", newStatus: "in_review" }),
      context,
    );
    expect(res.status).toBe(200);
    expect(store.patchDoc).toHaveBeenCalledWith(
      "content",
      "c1",
      expect.objectContaining({ contentStatus: "in_review" }),
      { ifMatch: '"e3"' },
    );
  });

  it("refuses an editor's reject decided before a publisher set the page live, with a 409 and no audit row", async () => {
    const store = contentAndBlogsStore({
      "content/c1": { id: "c1", contentStatus: "editing", Live: false },
    });
    // The editor's read sees the page off the site, so the publisher gate
    // does not apply; the publisher's write lands before the editor's.
    const read = store.readDoc.getMockImplementation();
    store.readDoc.mockImplementationOnce(async (...args) => {
      const seen = await read(...args);
      await store.patchDoc("content", "c1", { Live: true });
      return seen;
    });
    const h = createContentTransitionHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });

    const res = await h(
      makeRequest({ contentId: "c1", newStatus: "rejected" }),
      context,
    );

    expect(res.status).toBe(409);
    expect(JSON.parse(res.body)).toEqual({
      code: "CONFLICT",
      error: CHANGED_SINCE_READ,
    });
    expect(CHANGED_SINCE_READ).toBe(
      "The page changed since it was read; reload and try again.",
    );
    expect(store.get("content", "c1")).toMatchObject({
      contentStatus: "editing",
      Live: true,
    });
    expect(isPublicDocument(store.get("content", "c1"))).toBe(true);
    expect(auditCalls(store)).toEqual([]);
  });

  it("answers the transitioner's callers the same refusal, and a 404 for a page deleted in between", async () => {
    /** A store whose content write fails with `code`, read at a fixed ETag. */
    const failWith = (code) =>
      makeStore({
        readDoc: vi.fn(async () => ({
          id: "c1",
          contentStatus: "inspected",
          _etag: '"e3"',
        })),
        patchDoc: vi.fn(async () => {
          throw Object.assign(new Error(`HTTP ${code}`), { code });
        }),
      });
    const lost = failWith(412);
    const apply = createContentStatusTransitioner({ store: lost, ...fixed });
    expect(
      await apply({
        contentId: "c1",
        newStatus: "in_review",
        actorRole: "editor",
      }),
    ).toEqual({
      ok: false,
      status: 409,
      code: "CONFLICT",
      error: CHANGED_SINCE_READ,
    });
    expect(auditCalls(lost)).toEqual([]);

    const gone = failWith(404);
    expect(
      await createContentStatusTransitioner({ store: gone, ...fixed })({
        contentId: "c1",
        newStatus: "in_review",
        actorRole: "editor",
      }),
    ).toMatchObject({ ok: false, status: 404 });
    expect(auditCalls(gone)).toEqual([]);

    const broken = failWith(503);
    await expect(
      createContentStatusTransitioner({ store: broken, ...fixed })({
        contentId: "c1",
        newStatus: "in_review",
        actorRole: "editor",
      }),
    ).rejects.toMatchObject({ code: 503 });
  });
});

/**
 * A legacy `blogs` document linked to a page is served on its own words
 * (AP-F13, #937): archiving the content alone left it on the site. The
 * archive carries every linked blog the site serves, and Undo carries back
 * exactly those.
 */
describe("transitionContentStatus and the legacy blogs linked to a page", () => {
  /**
   * A live page and four blogs: two linked and public, one linked and not, one
   * another page's.
   */
  const initial = () => ({
    "content/c1": {
      id: "c1",
      Title: "Ten things about Azure",
      contentStatus: "published",
      Live: true,
      publishedBlogId: "b1",
      publishedAt: "2026-10-01T00:00:00.000Z",
    },
    // Linked by the content's publishedBlogId, live every way it can be.
    "blogs/b1": {
      id: "b1",
      Live: true,
      Status: "Live",
      contentStatus: "published_blog",
    },
    // Linked by its sourceContentId, live by the legacy word alone.
    "blogs/b2": { id: "b2", sourceContentId: "c1", Status: "Live" },
    // Linked by its publishedContentId, and not on the site.
    "blogs/b3": {
      id: "b3",
      publishedContentId: "c1",
      Live: false,
      Status: "Draft",
    },
    // Another page's blog.
    "blogs/b4": { id: "b4", sourceContentId: "c9", Live: true },
  });
  /** The transition handler for a publisher over `store`. */
  const transitionAs = (store) =>
    createContentTransitionHandler({
      guard: guardAs("publisher"),
      store,
      ...fixed,
    });

  it("archives every linked blog the site serves, and Undo brings back exactly those", async () => {
    const store = contentAndBlogsStore(initial());
    const h = transitionAs(store);
    /** A blog as the store holds it now. */
    const blog = (id) => store.get("blogs", id);
    const b3Before = blog("b3");

    const archived = await h(
      makeRequest({ contentId: "c1", newStatus: "archived", markLive: false }),
      context,
    );
    expect(archived.status).toBe(200);
    expect(isPublicDocument(store.get("content", "c1"))).toBe(false);
    for (const id of ["b1", "b2"]) {
      expect(isPublicDocument(blog(id)), id).toBe(false);
      expect(blog(id), id).toMatchObject({
        Live: false,
        Status: "Archived",
        contentStatus: "archived",
        scheduledPublishDate: null,
        archivedWithContentId: "c1",
        archivedAt: "2026-08-06T12:00:00.000Z",
      });
    }
    expect(blog("b3")).toEqual(b3Before);
    expect(isPublicDocument(blog("b4"))).toBe(true);
    expect(auditCalls(store)[0][1].metadata.linkedBlogIds).toEqual([
      "b1",
      "b2",
    ]);

    const undone = await h(
      makeRequest({
        contentId: "c1",
        newStatus: "published",
        markLive: true,
        reviewNotes: "Undo: restored to live from Live Pages",
      }),
      context,
    );
    expect(undone.status).toBe(200);
    expect(isPublicDocument(store.get("content", "c1"))).toBe(true);
    for (const id of ["b1", "b2"]) {
      expect(isPublicDocument(blog(id)), id).toBe(true);
      expect(blog(id), id).toMatchObject({
        Live: true,
        contentStatus: "published",
        archivedAt: null,
      });
      expect(blog(id), id).not.toHaveProperty("Status");
      expect(blog(id), id).not.toHaveProperty("archivedWithContentId");
    }
    // Not public before the archive, so not made public by its Undo.
    expect(blog("b3")).toEqual(b3Before);
    expect(isPublicDocument(blog("b3"))).toBe(false);
    expect(auditCalls(store)[1][1].metadata.linkedBlogIds).toEqual([
      "b1",
      "b2",
    ]);
  });

  it("leaves the linked blogs where they are on every other edge", async () => {
    const store = contentAndBlogsStore(initial());
    const h = transitionAs(store);
    await h(makeRequest({ contentId: "c1", newStatus: "archived" }), context);
    store.queryDocs.mockClear();

    // Out of the archive but not back on the site: the blogs stay archived.
    const res = await h(
      makeRequest({ contentId: "c1", newStatus: "in_review" }),
      context,
    );
    expect(res.status).toBe(200);
    expect(store.queryDocs).not.toHaveBeenCalled();
    expect(isPublicDocument(store.get("blogs", "b1"))).toBe(false);
    expect(store.get("blogs", "b1").archivedWithContentId).toBe("c1");
    expect(auditCalls(store)[1][1].metadata).not.toHaveProperty(
      "linkedBlogIds",
    );
  });

  /**
   * Each blog write is decided from a read, so it is made under that read's
   * ETag, and the read is taken after the content write (CodeRabbit on
   * #1193): a blog another session changed in between is decided again from
   * a fresh read rather than overwritten, and one deleted in between is
   * skipped and recorded, without failing a transition whose page already
   * moved.
   */
  describe("each blog written under the ETag of a read taken after the page's write", () => {
    it("projects _etag in the linked-blog query and conditions every blog write on it", async () => {
      const store = contentAndBlogsStore(initial());
      await transitionAs(store)(
        makeRequest({ contentId: "c1", newStatus: "archived" }),
        context,
      );

      const queries = store.queryDocs.mock.calls.map(([, sql]) => sql);
      expect(queries.length).toBeGreaterThan(0);
      for (const sql of queries) expect(sql).toContain("c._etag");
      const blogWrites = store.patchDoc.mock.calls
        .filter(([container]) => container === "blogs")
        .map(([, id, , options]) => [id, options]);
      expect(blogWrites).toEqual([
        ["b1", { ifMatch: '"e0"' }],
        ["b2", { ifMatch: '"e0"' }],
      ]);
      // The blogs that were written were chosen by a read after the page's.
      const pageWrite = store.patchDoc.mock.calls.findIndex(
        ([container]) => container === "content",
      );
      const pageWriteOrder =
        store.patchDoc.mock.invocationCallOrder[pageWrite];
      expect(
        Math.max(...store.queryDocs.mock.invocationCallOrder),
      ).toBeGreaterThan(pageWriteOrder);
    });

    it("leaves a blog another session took down in between as that session left it, unstamped", async () => {
      const store = contentAndBlogsStore(initial());
      const apply = createContentStatusTransitioner({ store, ...fixed });
      const gate = pauseBefore(
        store.patchDoc,
        (container, id) => container === "blogs" && id === "b1",
      );

      const archiving = apply({
        contentId: "c1",
        newStatus: "archived",
        actorRole: "publisher",
      });
      await gate.reached;
      await store.patchDoc("blogs", "b1", {
        Live: false,
        Status: "Draft",
        contentStatus: "draft",
        Title: "Taken down elsewhere",
      });
      gate.release();
      const result = await archiving;

      expect(result).toMatchObject({
        ok: true,
        linkedBlogs: { carried: ["b2"], skipped: [], settled: true },
      });
      expect(store.get("blogs", "b1")).toMatchObject({
        Status: "Draft",
        Title: "Taken down elsewhere",
      });
      expect(store.get("blogs", "b1")).not.toHaveProperty(
        "archivedWithContentId",
      );
      expect(isPublicDocument(store.get("blogs", "b2"))).toBe(false);
    });

    it("skips and records a blog deleted in between, and the transition still lands", async () => {
      const store = contentAndBlogsStore(initial());
      const apply = createContentStatusTransitioner({ store, ...fixed });
      const gate = pauseBefore(
        store.patchDoc,
        (container, id) => container === "blogs" && id === "b1",
      );

      const archiving = apply({
        contentId: "c1",
        newStatus: "archived",
        actorRole: "publisher",
      });
      await gate.reached;
      store.remove("blogs", "b1");
      gate.release();
      const result = await archiving;

      expect(result).toMatchObject({
        ok: true,
        to: "archived",
        linkedBlogs: { carried: ["b2"], skipped: ["b1"], settled: true },
      });
      expect(store.get("content", "c1").contentStatus).toBe("archived");
      expect(auditCalls(store)[0][1].metadata).toMatchObject({
        linkedBlogIds: ["b2"],
        linkedBlogIdsSkipped: ["b1"],
      });
    });

    it("gives up on a blog that keeps changing after three rounds, says so without naming it, and still answers 200", async () => {
      const store = contentAndBlogsStore(initial());
      const run = store.patchDoc.getMockImplementation();
      store.patchDoc.mockImplementation(async (container, ...rest) => {
        if (container === "blogs") {
          throw Object.assign(new Error("precondition"), { code: 412 });
        }
        return run(container, ...rest);
      });
      const warn = vi.fn();

      const res = await transitionAs(store)(
        makeRequest({ contentId: "c1", newStatus: "archived" }),
        { ...context, warn },
      );

      expect(res.status).toBe(200);
      expect(store.get("content", "c1").contentStatus).toBe("archived");
      const blogWrites = store.patchDoc.mock.calls.filter(
        ([container]) => container === "blogs",
      );
      expect(blogWrites).toHaveLength(6);
      expect(auditCalls(store)[0][1].metadata).toMatchObject({
        linkedBlogIdsSkipped: ["b1", "b2"],
        linkedBlogsSettled: false,
      });
      expect(auditCalls(store)[0][1].metadata).not.toHaveProperty(
        "linkedBlogIds",
      );
      const line = warn.mock.calls
        .map(([message]) => message)
        .find((message) => message.includes("linked blogs"));
      expect(line).toBe(
        "transitionContentStatus: linked blogs not settled (2 skipped, settled false)",
      );
      expect(line).not.toMatch(/b1|b2/);
    });

    it("writes the audit row before a blog write's other failure surfaces", async () => {
      const store = contentAndBlogsStore(initial());
      const run = store.patchDoc.getMockImplementation();
      store.patchDoc.mockImplementation(async (container, ...rest) => {
        if (container === "blogs") {
          throw Object.assign(new Error("unavailable"), { code: 503 });
        }
        return run(container, ...rest);
      });

      await expect(
        createContentStatusTransitioner({ store, ...fixed })({
          contentId: "c1",
          newStatus: "archived",
          actorRole: "publisher",
        }),
      ).rejects.toMatchObject({ code: 503 });
      expect(store.get("content", "c1").contentStatus).toBe("archived");
      expect(auditCalls(store)).toHaveLength(1);
      expect(auditCalls(store)[0][1].metadata).toMatchObject({
        linkedBlogsSettled: false,
      });
    });
  });

  /**
   * The retained concern on #1193: the content's ETag guards only the
   * content's write, so a transition paused between that write and its blogs
   * could leave them disagreeing with the page another transition left. Each
   * case below fixes one interleaving with pauseBefore, and the end state
   * must agree with the page's final status whichever transition finished
   * last.
   */
  describe("fenced against a transition that lands in between", () => {
    /**
     * An archived page and the two linked blogs it archived, stamped with it.
     */
    const archivedPage = () => ({
      "content/c1": {
        id: "c1",
        Title: "Ten things about Azure",
        contentStatus: "archived",
        Live: false,
        Status: "Archived",
        scheduledPublishDate: null,
        archivedAt: "2026-08-01T00:00:00.000Z",
        publishedBlogId: "b1",
      },
      "blogs/b1": {
        id: "b1",
        Live: false,
        Status: "Archived",
        contentStatus: "archived",
        archivedWithContentId: "c1",
        archivedAt: "2026-08-01T00:00:00.000Z",
      },
      "blogs/b2": {
        id: "b2",
        sourceContentId: "c1",
        Live: false,
        Status: "Archived",
        contentStatus: "archived",
        archivedWithContentId: "c1",
        archivedAt: "2026-08-01T00:00:00.000Z",
      },
    });
    const restoreArgs = {
      contentId: "c1",
      newStatus: "published",
      markLive: true,
      actorRole: "publisher",
    };
    const archiveArgs = {
      contentId: "c1",
      newStatus: "archived",
      markLive: false,
      actorRole: "publisher",
    };
    /** Whether b1 and b2 are on the site, in that order. */
    const blogsPublic = (store) =>
      ["b1", "b2"].map((id) => isPublicDocument(store.get("blogs", id)));

    it("a restore paused before its blogs, then an archive: the page and its blogs end archived", async () => {
      const store = contentAndBlogsStore(archivedPage());
      const apply = createContentStatusTransitioner({ store, ...fixed });
      const gate = pauseBefore(store.patchDoc, (container) => container === "blogs");

      const restoring = apply(restoreArgs);
      await gate.reached;
      // The restore has published the page and chosen its blogs. An archive
      // runs to the end in the gap and finds no public blog to carry.
      expect(isPublicDocument(store.get("content", "c1"))).toBe(true);
      expect(await apply(archiveArgs)).toMatchObject({
        ok: true,
        to: "archived",
      });
      gate.release();
      const restored = await restoring;

      expect(restored).toMatchObject({
        ok: true,
        to: "published",
        linkedBlogs: { settled: true },
      });
      expect(isPublicDocument(store.get("content", "c1"))).toBe(false);
      expect(blogsPublic(store)).toEqual([false, false]);
      for (const id of ["b1", "b2"]) {
        expect(store.get("blogs", id).archivedWithContentId, id).toBe("c1");
      }
    });

    it("an archive paused before its blogs, then a restore: the page and its blogs end live", async () => {
      const store = contentAndBlogsStore(initial());
      const apply = createContentStatusTransitioner({ store, ...fixed });
      const b3Before = store.get("blogs", "b3");
      const gate = pauseBefore(store.patchDoc, (container) => container === "blogs");

      const archiving = apply(archiveArgs);
      await gate.reached;
      expect(await apply(restoreArgs)).toMatchObject({
        ok: true,
        to: "published",
      });
      gate.release();
      const archived = await archiving;

      expect(archived).toMatchObject({
        ok: true,
        to: "archived",
        linkedBlogs: { settled: true },
      });
      expect(isPublicDocument(store.get("content", "c1"))).toBe(true);
      expect(blogsPublic(store)).toEqual([true, true]);
      for (const id of ["b1", "b2"]) {
        expect(store.get("blogs", id), id).not.toHaveProperty(
          "archivedWithContentId",
        );
      }
      // Not public before either transition, so neither made it public.
      expect(store.get("blogs", "b3")).toEqual(b3Before);
    });

    it("an archive that read the blogs before a restore carried them, and wrote the page after the restore checked: archived", async () => {
      // The interleaving a check of only the transition's own work misses:
      // the restore finds the page unmoved when it checks, and the archive
      // read the blogs while they were still archived.
      const store = contentAndBlogsStore(archivedPage());
      const apply = createContentStatusTransitioner({ store, ...fixed });
      const restoreGate = pauseBefore(
        store.patchDoc,
        (container) => container === "blogs",
      );

      const restoring = apply(restoreArgs);
      await restoreGate.reached;
      const archiveGate = pauseBefore(
        store.patchDoc,
        (container, _id, updates) =>
          container === "content" && updates.contentStatus === "archived",
      );
      const archiving = apply(archiveArgs);
      await archiveGate.reached;
      // The archive has read the live page and its still-archived blogs.
      restoreGate.release();
      expect(await restoring).toMatchObject({
        ok: true,
        linkedBlogs: { carried: ["b1", "b2"], settled: true },
      });
      expect(blogsPublic(store)).toEqual([true, true]);

      archiveGate.release();
      expect(await archiving).toMatchObject({
        ok: true,
        to: "archived",
        linkedBlogs: { carried: ["b1", "b2"], settled: true },
      });
      expect(isPublicDocument(store.get("content", "c1"))).toBe(false);
      expect(blogsPublic(store)).toEqual([false, false]);
    });
  });
});

/**
 * The Drafts stage's two edges belong to lib/cms/drafts-handlers.js, which
 * checks where the article came from and writes under the read's ETag. The
 * generic transition (the admin portal's and the Telegram bot's) must refuse
 * both, or any in_review article could be dropped into the owner's Drafts and
 * a half-written draft pushed on with no title check.
 */
describe("transitionContentStatus and the Drafts stage", () => {
  it.each([
    ["in_review", "drafting"],
    ["drafting", "in_review"],
    ["drafting", "published"],
    ["drafting", "rejected"],
  ])("refuses %s → %s and writes nothing", async (from, to) => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({
        id: "c1",
        contentStatus: from,
        repoPath: "docs/content/blog-x.md",
      })),
    });
    const h = createContentTransitionHandler({
      guard: guardAs("super_admin"),
      store,
      ...fixed,
    });
    const res = await h(
      makeRequest({ contentId: "c1", newStatus: to }),
      context,
    );
    expect(res.status).toBe(409);
    expect(JSON.parse(res.body)).toMatchObject({
      code: "DRAFTS_STAGE",
      error: expect.stringMatching(/\/admin\/drafts/),
    });
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });

  it("leaves in_review’s own edges alone", async () => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({ id: "c1", contentStatus: "in_review" })),
    });
    const h = createContentTransitionHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    });
    const res = await h(
      makeRequest({ contentId: "c1", newStatus: "approved" }),
      context,
    );
    expect(res.status).toBe(200);
  });
});

describe("updateContentItem and the schedule and soft-delete fields", () => {
  const agentGuard = {
    requireRole: vi.fn(async () => ({ user: AGENT_USER, role: "editor", error: null })),
  };

  it.each(
    [
      ["an editor", guardAs("editor")],
      ["a publisher", guardAs("publisher")],
      ["an agent key", agentGuard],
    ].flatMap(([who, guard]) => SCHEDULE_AND_DELETE_FIELDS.map((field) => [field, who, guard])),
  )("400s a save carrying %s from %s and writes nothing", async (field, _who, guard) => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({ id: "c1", Title: "Existing", contentStatus: "approved" })),
    });
    const h = createContentUpdateHandler({ guard, store, ...fixed });
    const res = await h(
      makeRequest({
        contentId: "c1",
        updates: { Title: "Still saved elsewhere", [field]: "2020-01-01T00:00:00.000Z" },
      }),
      context,
    );
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body).error).toMatch(new RegExp(`protected field: ${field}`));
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });

  it("still saves the fields a save is for, from an agent key too", async () => {
    const store = makeStore();
    const h = createContentUpdateHandler({ guard: agentGuard, store, ...fixed });
    const res = await h(makeRequest({ contentId: "c1", updates: { Title: "New title" } }), context);
    expect(res.status).toBe(200);
    const written = store.patchDoc.mock.calls[0][2];
    expect(written).toMatchObject({ Title: "New title" });
    for (const field of SCHEDULE_AND_DELETE_FIELDS) expect(written).not.toHaveProperty(field);
  });
});

/**
 * Which blog goes with which page (linked-blogs.js blogGoesWithPiece): a
 * blog that names a page back goes with that page only; one that names none
 * goes with the page that names it, as before.
 */
describe("transitionContentStatus and a blog that names a page back", () => {
  const transitionAs = (store) =>
    createContentTransitionHandler({
      guard: guardAs("publisher"),
      store,
      ...fixed,
    });
  const livePage = (id, publishedBlogId) => ({
    id,
    Title: "Ten things about Azure",
    contentStatus: "published",
    Live: true,
    publishedBlogId,
    publishedAt: "2026-10-01T00:00:00.000Z",
  });
  const archive = (store, contentId) =>
    transitionAs(store)(
      makeRequest({ contentId, newStatus: "archived", markLive: false }),
      context,
    );

  it.each([
    ["sourceContentId", { sourceContentId: "c9" }],
    ["publishedContentId", { publishedContentId: "c9" }],
  ])("leaves a blog as it is when its %s names a different page", async (_field, backReference) => {
    const store = contentAndBlogsStore({
      "content/c1": livePage("c1", "b1"),
      "blogs/b1": { id: "b1", Live: true, Status: "Live", ...backReference },
    });
    const before = store.get("blogs", "b1");

    const res = await archive(store, "c1");

    expect(res.status).toBe(200);
    expect(store.get("content", "c1").contentStatus).toBe("archived");
    expect(store.get("blogs", "b1")).toEqual(before);
    expect(auditCalls(store)[0][1].metadata).not.toHaveProperty("linkedBlogIds");
  });

  it.each([
    ["names the page back as sourceContentId", { sourceContentId: "c1" }],
    ["names the page back as publishedContentId", { publishedContentId: "c1" }],
    ["names the page back in one field and another page in the other", { sourceContentId: "c9", publishedContentId: "c1" }],
    ["names no page", {}],
  ])("archives the blog a page names when the blog %s", async (_case, backReference) => {
    const store = contentAndBlogsStore({
      "content/c1": livePage("c1", "b1"),
      "blogs/b1": { id: "b1", Live: true, Status: "Live", ...backReference },
    });

    const res = await archive(store, "c1");

    expect(res.status).toBe(200);
    expect(store.get("blogs", "b1")).toMatchObject({
      Live: false,
      Status: "Archived",
      contentStatus: "archived",
      archivedWithContentId: "c1",
    });
    expect(auditCalls(store)[0][1].metadata.linkedBlogIds).toEqual(["b1"]);
  });
});

describe("restoring a page and a blog that names a different page back", () => {
  it("leaves that blog as it is, and brings back the blog that goes with the page", async () => {
    const store = contentAndBlogsStore({
      "content/c1": {
        id: "c1",
        Title: "Ten things about Azure",
        contentStatus: "archived",
        Live: false,
        Status: "Archived",
        archivedAt: "2026-08-01T00:00:00.000Z",
        publishedBlogId: "b1",
      },
      // Named by the page, but it names a different page back.
      "blogs/b1": {
        id: "b1",
        sourceContentId: "c9",
        Live: false,
        Status: "Archived",
        contentStatus: "archived",
        archivedWithContentId: "c1",
      },
      // Names the page back, and was archived with it.
      "blogs/b2": {
        id: "b2",
        sourceContentId: "c1",
        Live: false,
        Status: "Archived",
        contentStatus: "archived",
        archivedWithContentId: "c1",
      },
    });
    const before = store.get("blogs", "b1");
    const h = createContentTransitionHandler({ guard: guardAs("publisher"), store, ...fixed });

    const res = await h(
      makeRequest({ contentId: "c1", newStatus: "published", markLive: true }),
      context,
    );

    expect(res.status).toBe(200);
    expect(store.get("content", "c1").contentStatus).toBe("published");
    expect(store.get("blogs", "b1")).toEqual(before);
    expect(store.get("blogs", "b2")).toMatchObject({ Live: true, contentStatus: "published" });
    expect(auditCalls(store)[0][1].metadata.linkedBlogIds).toEqual(["b2"]);
  });
});

describe("the page an older call's blogId stands for", () => {
  /** A store whose content query answers `rows` and whose blog read answers `blog`. */
  const storeWith = (rows, blog) =>
    makeStore({
      queryDocs: vi.fn(async () => rows),
      readDoc: vi.fn(async (container, id) => {
        if (container === "blogs") return blog;
        return { id, contentStatus: "inspected" };
      }),
    });
  const transitionByBlog = (store) =>
    createContentTransitionHandler({
      guard: guardAs("editor"),
      store,
      ...fixed,
    })(makeRequest({ blogId: "blog-9", newStatus: "in_review" }), context);

  it("is the page the blog names back, when more than one page names the blog", async () => {
    const store = storeWith([{ id: "other" }, { id: "named-back" }], {
      id: "blog-9",
      sourceContentId: "named-back",
    });
    const res = await transitionByBlog(store);
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).contentId).toBe("named-back");
  });

  it("is the first page that names the blog when the blog names none, as before", async () => {
    const store = storeWith([{ id: "first" }, { id: "second" }], { id: "blog-9" });
    const res = await transitionByBlog(store);
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).contentId).toBe("first");
  });

  it("is the first page that names the blog when the blog is gone, as before", async () => {
    const store = storeWith([{ id: "first" }], null);
    const res = await transitionByBlog(store);
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).contentId).toBe("first");
  });

  it("is not found when the blog names a page that is not among them", async () => {
    const store = storeWith([{ id: "other" }], { id: "blog-9", publishedContentId: "elsewhere" });
    const res = await transitionByBlog(store);
    expect(res.status).toBe(404);
    expect(store.patchDoc).not.toHaveBeenCalled();
  });
});

describe("updateContentItem and the stamps and job fields the server sets itself", () => {
  const agentGuard = {
    requireRole: vi.fn(async () => ({ user: AGENT_USER, role: "editor", error: null })),
  };

  it.each(
    [
      ["an editor", guardAs("editor")],
      ["a publisher", guardAs("publisher")],
      ["an agent key", agentGuard],
    ].flatMap(([who, guard]) =>
      [...REJECT_ARCHIVE_AND_DELETE_STAMPS, ...PUBLISH_AND_FORGE_JOB_FIELDS].map((field) => [field, who, guard]),
    ),
  )("400s a save carrying %s from %s and writes nothing", async (field, _who, guard) => {
    const store = makeStore({
      readDoc: vi.fn(async () => ({ id: "c1", Title: "Existing", contentStatus: "rejected" })),
    });
    const h = createContentUpdateHandler({ guard, store, ...fixed });
    const res = await h(
      makeRequest({
        contentId: "c1",
        updates: { Title: "Still saved elsewhere", [field]: "2020-01-01T00:00:00.000Z" },
      }),
      context,
    );
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body).error).toMatch(new RegExp(`protected field: ${field}`));
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.upsertDoc).not.toHaveBeenCalled();
  });

  /** The patch a transition to `newStatus` writes on a page that reads `current`. */
  const transitionPatch = async (current, newStatus) => {
    const store = makeStore({ readDoc: vi.fn(async () => ({ id: "c1", ...current })) });
    const h = createContentTransitionHandler({ guard: guardAs("publisher"), store, ...fixed });
    const res = await h(makeRequest({ contentId: "c1", newStatus, markLive: newStatus === "published" }), context);
    expect(res.status).toBe(200);
    return store.patchDoc.mock.calls[0][2];
  };

  it("the reject step still writes rejectedAt", async () => {
    const patch = await transitionPatch({ contentStatus: "inspected" }, "rejected");
    expect(patch.rejectedAt).toBe("2026-08-06T12:00:00.000Z");
  });

  it("the archive step still writes archivedAt, and the restore still clears it", async () => {
    const archived = await transitionPatch({ contentStatus: "published", Live: true }, "archived");
    expect(archived.archivedAt).toBe("2026-08-06T12:00:00.000Z");
    const restored = await transitionPatch(
      { contentStatus: "archived", archivedAt: "2026-08-01T00:00:00.000Z" },
      "published",
    );
    expect(restored.archivedAt).toBeNull();
    expect(Object.hasOwn(restored, "softDeletedReason")).toBe(true);
    expect(restored.softDeletedReason).toBeUndefined();
  });
});
