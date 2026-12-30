/**
 * The two server-side callers of createContentDocument, the interview create
 * and the recording drafter, send none of the fields a create leaves alone
 * (content-create-fields.js), so neither loses a field it meant to store.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => []);
vi.mock("./content-create.js", async (original) => {
  const real = await original();
  return {
    ...real,
    createContentDocument: async (args) => {
      const result = await real.createContentDocument(args);
      calls.push({ data: args.data, result });
      return result;
    },
  };
});

import { createContentDocument } from "./content-create.js";
import { serverFieldsSentIn } from "./content-create-fields.js";
import { createInterviewAdminHandlers } from "../interviews/admin.js";
import { stubSiblingModulesForTests } from "../interviews/sibling-modules.js";
import { createRecordingDrafter } from "../content/draft-from-recording.js";

const NOW = new Date("2026-11-05T12:00:00.000Z");
const USER = { oid: "oid-editor", email: "editor@example.test" };

/** A fake store: documents by container and id. */
function makeStore(containers = {}) {
  const data = new Map(
    Object.entries(containers).map(([name, docs]) => [name, new Map(docs.map((doc) => [doc.id, doc]))]),
  );
  const of = (name) => {
    if (!data.has(name)) data.set(name, new Map());
    return data.get(name);
  };
  return {
    readDoc: vi.fn(async (container, id) => of(container).get(id) || null),
    queryDocs: vi.fn(async () => []),
    upsertDoc: vi.fn(async (container, doc) => {
      of(container).set(doc.id, { ...doc, _etag: '"e1"' });
      return doc;
    }),
    patchDoc: vi.fn(async (container, id, updates) => {
      const next = { ...(of(container).get(id) || { id }), ...updates };
      of(container).set(id, next);
      return next;
    }),
  };
}

beforeEach(() => {
  calls.length = 0;
  stubSiblingModulesForTests({
    schema: { validateInterviewFields: (fields) => fields, validateQa: (qa) => qa },
    storage: { INTERVIEWS_AUDIO_CONTAINER: "interviews-audio" },
  });
});
afterEach(() => stubSiblingModulesForTests(null));

describe("the server-side callers of createContentDocument", () => {
  it("the interview create sends no field a create leaves alone", async () => {
    const handlers = createInterviewAdminHandlers({
      guard: { requireRole: vi.fn(async () => ({ user: USER, role: "editor", error: null })) },
      store: makeStore(),
      blobs: {},
      now: () => NOW,
      uuid: () => "fixed-uuid",
    });
    const res = await handlers.create(
      {
        method: "POST",
        headers: { get: () => null },
        params: {},
        json: async () => ({
          title: "A conversation",
          guest: { name: "Test Guest", role: "Test Role" },
          date: "2026-11-01",
          tags: ["landing-zones"],
          consent: { confirmed: true, date: "2026-11-01" },
        }),
      },
      { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
    );

    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(serverFieldsSentIn(calls[0].data)).toEqual([]);
    expect(calls[0].result.body).not.toHaveProperty("ignoredFields");
  });

  it("the recording drafter sends no field a create leaves alone", async () => {
    const transcript =
      "So today we are talking about Azure landing zones and why the hub and spoke ".repeat(8);
    const drafter = createRecordingDrafter({
      drafter: {
        generateDraft: vi.fn(async () => ({
          title: "Why hub and spoke still wins",
          summary: "A summary.",
          postContent: "## Heading\n\nBody text long enough to be a draft.\n\n## TL;DR\n\n- point",
          summaryPrompt: "sp",
          detailsPrompt: "dp",
          aiProvider: "gemini",
        })),
      },
      store: makeStore({
        recordings: [{ id: "rec-1", title: "Landing zones, live", transcript, status: "new" }],
      }),
      persist: createContentDocument,
      now: () => NOW,
      uuid: () => "content-uuid-1",
      log: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
    });
    await drafter.draftFromRecording(
      {
        recordingId: "rec-1",
        title: "Landing zones, live",
        transcript,
        contentType: "technical_guide",
        provider: "gemini",
      },
      { user: USER },
    );

    expect(calls).toHaveLength(1);
    expect(calls[0].result.status).toBe(200);
    expect(serverFieldsSentIn(calls[0].data)).toEqual([]);
    expect(calls[0].result.body).not.toHaveProperty("ignoredFields");
  });
});
