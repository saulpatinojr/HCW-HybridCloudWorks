/**
 * "Where this came from" for content another admin Page sent into the
 * Pipeline (#1886). Pinned: only a Page on the list, only a record that
 * exists and is not deleted, only a part the record has; the stored shape;
 * the list filter; and that no later update can rewrite it.
 */
import { AGENT_USER, KEY_RECORD_ID } from "../agent-content/keys.js";
import { describe, it, expect, vi } from "vitest";
import {
  ORIGIN_PAGES,
  ORIGIN_PAGE_IDS,
  OriginRefError,
  defaultIdeaOriginFor,
  originFilterClause,
  originRefOf,
  parseOriginRef,
  resolveOriginRef,
  hiddenOriginPages,
  withoutHiddenOrigins,
  answerWithoutHiddenOrigins,
  mayFilterByOrigin,
} from "./origin-ref.js";
import { FORBIDDEN_CONTENT_UPDATE_KEYS } from "../cms/content-update-validation.js";
import { DEFAULT_IDEA_ORIGINS } from "../cms/taxonomy.js";
import { isAuthoredError } from "../http/error-response.js";

const PROGRAM = Object.freeze({
  id: "program-example",
  docType: "program",
  name: "Example Program",
  requirements: [{ id: "quarterly-content", label: "Two pieces a quarter" }],
});

const storeWith = (...docs) => ({
  readDoc: vi.fn(async (container, id) => {
    const doc = docs.find((d) => d.id === id && container === "ambassador");
    return doc ? structuredClone(doc) : null;
  }),
});

describe("parseOriginRef", () => {
  it("is null when the request names none", () => {
    expect(parseOriginRef(undefined)).toBeNull();
    expect(parseOriginRef(null)).toBeNull();
  });

  it("refuses a Page that is not on the list", () => {
    expect(() => parseOriginRef({ page: "cost", id: "x" })).toThrow(
      OriginRefError,
    );
  });

  it("refuses unknown keys, so a label cannot be supplied by the caller", () => {
    expect(() =>
      parseOriginRef({ page: "ambassador", id: PROGRAM.id, label: "Anything" }),
    ).toThrow(/Not an originRef field: label/);
  });

  it("refuses an id or part outside the id shape", () => {
    expect(() => parseOriginRef({ page: "ambassador", id: "a b" })).toThrow(
      OriginRefError,
    );
    expect(() =>
      parseOriginRef({ page: "ambassador", id: PROGRAM.id, part: "x/y" }),
    ).toThrow(OriginRefError);
  });

  it("reads an empty part as none", () => {
    expect(
      parseOriginRef({ page: "ambassador", id: PROGRAM.id, part: "" }),
    ).toEqual({
      page: "ambassador",
      id: PROGRAM.id,
      part: null,
    });
  });

  it("throws an authored error, so the route answers 400 with the sentence", () => {
    try {
      parseOriginRef("ambassador");
    } catch (error) {
      expect(isAuthoredError(error)).toBe(true);
      return;
    }
    throw new Error("expected a refusal");
  });
});

describe("resolveOriginRef: the Ambassador entry", () => {
  it("returns the stored shape with the program's name as the label", async () => {
    const ref = await resolveOriginRef(storeWith(PROGRAM), {
      page: "ambassador",
      id: PROGRAM.id,
      part: "quarterly-content",
    });
    expect(ref).toEqual({
      page: "ambassador",
      id: PROGRAM.id,
      part: "quarterly-content",
      label: "Example Program",
    });
  });

  it("reads the record from the Page's own container, by id", async () => {
    const store = storeWith(PROGRAM);
    await resolveOriginRef(store, { page: "ambassador", id: PROGRAM.id });
    expect(store.readDoc).toHaveBeenCalledWith(
      "ambassador",
      PROGRAM.id,
      PROGRAM.id,
    );
  });

  it("refuses a program that does not exist", async () => {
    await expect(
      resolveOriginRef(storeWith(), { page: "ambassador", id: PROGRAM.id }),
    ).rejects.toThrow("No Ambassador program has that id.");
  });

  it("refuses a deleted program and a record of another kind", async () => {
    const deleted = { ...PROGRAM, softDeletedAt: "2026-11-01T00:00:00.000Z" };
    await expect(
      resolveOriginRef(storeWith(deleted), {
        page: "ambassador",
        id: PROGRAM.id,
      }),
    ).rejects.toThrow(OriginRefError);
    const application = { ...PROGRAM, docType: "application" };
    await expect(
      resolveOriginRef(storeWith(application), {
        page: "ambassador",
        id: PROGRAM.id,
      }),
    ).rejects.toThrow(OriginRefError);
  });

  it("refuses a requirement the program does not have", async () => {
    await expect(
      resolveOriginRef(storeWith(PROGRAM), {
        page: "ambassador",
        id: PROGRAM.id,
        part: "no-such-requirement",
      }),
    ).rejects.toThrow(/no requirement/);
  });

  it("reads nothing when the request names no reference", async () => {
    const store = storeWith(PROGRAM);
    expect(await resolveOriginRef(store, undefined)).toBeNull();
    expect(store.readDoc).not.toHaveBeenCalled();
  });
});

/** A store holding `docs` in one container, as resolveOriginRef reads it. */
const storeIn = (container, ...docs) => ({
  readDoc: vi.fn(async (asked, id) => {
    const doc = docs.find((d) => d.id === id && asked === container);
    return doc ? structuredClone(doc) : null;
  }),
});

const TALK = Object.freeze({
  id: "event-101",
  eventName: "  Example Talk  ",
  name: "Example Talk (old name)",
  date: "2026-12-01",
});
const CERT = Object.freeze({ id: "cert-example", name: " Example Certification " });

describe.each([
  {
    page: "speaking",
    container: "speakerevents",
    record: TALK,
    label: "Example Talk",
    missing: "No stored talk has that id.",
  },
  {
    page: "certifications",
    container: "certifications",
    record: CERT,
    label: "Example Certification",
    missing: "No certification has that id.",
  },
])("resolveOriginRef: the $page entry", ({ page, container, record, label, missing }) => {
  it("reads the record from the Page's own container and labels it with its trimmed name", async () => {
    const store = storeIn(container, record);
    expect(await resolveOriginRef(store, { page, id: record.id })).toEqual({
      page,
      id: record.id,
      part: null,
      label,
    });
    expect(store.readDoc).toHaveBeenCalledWith(container, record.id, record.id);
  });

  it("refuses a record that does not exist", async () => {
    await expect(
      resolveOriginRef(storeIn(container), { page, id: record.id }),
    ).rejects.toThrow(missing);
  });

  it("refuses a record marked deleted", async () => {
    const deleted = { ...record, softDeletedAt: "2026-11-01T00:00:00.000Z" };
    await expect(
      resolveOriginRef(storeIn(container, deleted), { page, id: record.id }),
    ).rejects.toThrow(missing);
  });

  it("refuses any part, since the record has none", async () => {
    await expect(
      resolveOriginRef(storeIn(container, record), {
        page,
        id: record.id,
        part: "anything",
      }),
    ).rejects.toThrow(/has no parts/);
  });

  it("falls back to the id when the record has no name", async () => {
    const unnamed = { id: record.id, name: "   " };
    const ref = await resolveOriginRef(storeIn(container, unnamed), {
      page,
      id: record.id,
    });
    expect(ref.label).toBe(record.id);
  });

  it("is guarded by the agent key's Spotlight switch, like the rest of the Page", () => {
    expect(ORIGIN_PAGES[page].agentSection).toBe("admin.spotlight");
  });
});

/**
 * The Pages no agent switch opens (`agentSection: null`). The Recording Hub:
 * recordings are private, and ADR 0038's amendment of 2026-12-01 keeps every
 * way to one other than the Second Brain closed to every key. The Cert
 * tracker: it is the owner's alone (docs/architecture/cert-tracker.md,
 * decision 1). A Page added here is a decision to write down first.
 */
const CLOSED_TO_EVERY_KEY = Object.freeze(["recording-hub", "cert-tracker"]);

describe("resolveOriginRef: the Recording Hub entry (#1951 phase 4)", () => {
  const page = "recording-hub";
  const RECORDING = Object.freeze({
    id: "rec-example",
    title: "  Example Recording  ",
    transcript: "Made-up transcript text that must never become a label. ".repeat(10),
  });

  it("reads the stored recording and labels it with its trimmed title", async () => {
    const store = storeIn("recordings", RECORDING);
    expect(await resolveOriginRef(store, { page, id: RECORDING.id })).toEqual({
      page,
      id: RECORDING.id,
      part: null,
      label: "Example Recording",
    });
    expect(store.readDoc).toHaveBeenCalledWith("recordings", RECORDING.id, RECORDING.id);
  });

  it("labels an untitled recording with its id, never with its transcript", async () => {
    const untitled = { id: RECORDING.id, title: "   ", transcript: RECORDING.transcript };
    const ref = await resolveOriginRef(storeIn("recordings", untitled), { page, id: RECORDING.id });
    expect(ref.label).toBe(RECORDING.id);
    expect(JSON.stringify(ref)).not.toContain("transcript text");
  });

  it("refuses a missing recording, a deleted one and any part", async () => {
    await expect(
      resolveOriginRef(storeIn("recordings"), { page, id: RECORDING.id }),
    ).rejects.toThrow("No stored recording has that id.");
    const deleted = { ...RECORDING, softDeletedAt: "2026-11-01T00:00:00.000Z" };
    await expect(
      resolveOriginRef(storeIn("recordings", deleted), { page, id: RECORDING.id }),
    ).rejects.toThrow("No stored recording has that id.");
    await expect(
      resolveOriginRef(storeIn("recordings", RECORDING), { page, id: RECORDING.id, part: "x" }),
    ).rejects.toThrow("A recording has no parts to name.");
  });

  it("gets the taxonomy's Recording idea origin", () => {
    expect(defaultIdeaOriginFor({ page })).toBe("recording");
  });

  describe("closed to every agent key, whatever switches it has on", () => {
    const everySwitchOn = async () => {
      const { CAPABILITY_IDS } = await import("../agent-content/keys.js");
      const capabilities = Object.fromEntries(CAPABILITY_IDS.map((id) => [id, true]));
      return {
        readDoc: vi.fn(async (container) =>
          container === "recordings"
            ? structuredClone(RECORDING)
            : { id: KEY_RECORD_ID, capabilities },
        ),
      };
    };

    it("refuses the reference before the recording is read", async () => {
      const store = await everySwitchOn();
      await expect(
        resolveOriginRef(store, { page, id: RECORDING.id }, { user: AGENT_USER }),
      ).rejects.toThrow(/no agent key may send work for it/);
      expect(store.readDoc.mock.calls.some(([container]) => container === "recordings")).toBe(false);
    });

    it("leaves the reference out of every answer the key reads, and refuses the filter", async () => {
      const store = await everySwitchOn();
      expect(await hiddenOriginPages(store, AGENT_USER)).toEqual(CLOSED_TO_EVERY_KEY);
      const ref = { page, id: RECORDING.id, part: null, label: "Example Recording" };
      const response = {
        status: 200,
        headers: {},
        body: JSON.stringify({ items: [{ id: "c1", originRef: ref }] }),
      };
      const answer = await answerWithoutHiddenOrigins(store, AGENT_USER, response);
      expect(JSON.parse(answer.body)).toEqual({ items: [{ id: "c1" }] });
      expect(await mayFilterByOrigin(store, AGENT_USER, page)).toBe(false);
    });

    it("is still open to a person with the editor role", async () => {
      const store = storeIn("recordings", RECORDING);
      const ref = await resolveOriginRef(store, { page, id: RECORDING.id }, { user: { oid: "u1" } });
      expect(ref.label).toBe("Example Recording");
      expect(await mayFilterByOrigin(store, { oid: "u1" }, page)).toBe(true);
    });
  });
});

describe("resolveOriginRef: the Cert tracker entry (#2436)", () => {
  const page = "cert-tracker";
  const RECORD = Object.freeze({
    id: "cert_tracker_00000000-0000-4000-8000-000000000001",
    name: " Example Cloud Associate ",
    notes: "Made-up private notes",
    vouchers: [{ label: "Example voucher", source: { hint: "Example hint" } }],
  });

  it("labels a piece with the certification's name and nothing else of the record", async () => {
    const store = storeIn("cert_tracker", RECORD);
    expect(await resolveOriginRef(store, { page, id: RECORD.id })).toEqual({
      page,
      id: RECORD.id,
      part: null,
      label: "Example Cloud Associate",
    });
    expect(defaultIdeaOriginFor({ page })).toBe("certification-objective");
  });

  it("refuses a missing record and any part", async () => {
    await expect(
      resolveOriginRef(storeIn("cert_tracker"), { page, id: RECORD.id }),
    ).rejects.toThrow("No Cert tracker record has that id.");
    await expect(
      resolveOriginRef(storeIn("cert_tracker", RECORD), { page, id: RECORD.id, part: "x" }),
    ).rejects.toThrow("A Cert tracker record has no parts to name.");
  });

  it("is refused to every agent key before the record is read, and the list filter with it", async () => {
    const { CAPABILITY_IDS } = await import("../agent-content/keys.js");
    const capabilities = Object.fromEntries(CAPABILITY_IDS.map((id) => [id, true]));
    const store = {
      readDoc: vi.fn(async (container) =>
        container === "cert_tracker" ? structuredClone(RECORD) : { id: KEY_RECORD_ID, capabilities },
      ),
    };
    await expect(
      resolveOriginRef(store, { page, id: RECORD.id }, { user: AGENT_USER }),
    ).rejects.toThrow(/no agent key may send work for it/);
    expect(store.readDoc.mock.calls.some(([container]) => container === "cert_tracker")).toBe(false);
    expect(await mayFilterByOrigin(store, AGENT_USER, page)).toBe(false);
  });
});

describe("resolveOriginRef: a talk's name", () => {
  it("uses `name` when a stored talk has no `eventName`", async () => {
    const store = storeIn("speakerevents", { id: "manual-1", name: "Example Meetup" });
    const ref = await resolveOriginRef(store, { page: "speaking", id: "manual-1" });
    expect(ref.label).toBe("Example Meetup");
  });
});

describe("every Page on the list", () => {
  it("names the switch the agent key's own allow-list uses for the Page's container", async () => {
    const { POLICY } = await import("../agent-content/admin-access.js");
    const uploads = POLICY.find(
      (row) => row.method === "POST" && row.route === "cms/uploads/{container}",
    );
    const listRoute = { speaking: "cms/speakerevents", certifications: "cms/certifications" };
    for (const id of Object.keys(listRoute)) {
      const { container, agentSection } = ORIGIN_PAGES[id];
      expect(uploads.segments.container[container], id).toBe(agentSection);
      const list = POLICY.find((row) => row.method === "GET" && row.route === listRoute[id]);
      expect(list.sections, id).toEqual([agentSection]);
    }
  });

  it("names the switch on the agent key that guards it, or none only where no key may read the Page", async () => {
    const { CAPABILITY_IDS } = await import("../agent-content/keys.js");
    for (const id of ORIGIN_PAGE_IDS) {
      if (CLOSED_TO_EVERY_KEY.includes(id)) {
        expect(ORIGIN_PAGES[id].agentSection, id).toBeNull();
      } else {
        expect(CAPABILITY_IDS, id).toContain(ORIGIN_PAGES[id].agentSection);
      }
    }
  });

  it("names an idea origin the taxonomy ships", () => {
    const shipped = new Set(
      DEFAULT_IDEA_ORIGINS.map((entry) => entry.id ?? entry),
    );
    for (const id of ORIGIN_PAGE_IDS) {
      expect(shipped.has(ORIGIN_PAGES[id].ideaOrigin), id).toBe(true);
      expect(defaultIdeaOriginFor({ page: id })).toBe(
        ORIGIN_PAGES[id].ideaOrigin,
      );
    }
  });

  it("refuses a missing record (check(null) is a refusal)", () => {
    for (const id of ORIGIN_PAGE_IDS) {
      expect(ORIGIN_PAGES[id].check(null, null).refusal, id).toBeTruthy();
    }
  });
});

describe("originRefOf", () => {
  it("is null for a document without one", () => {
    expect(originRefOf({})).toBeNull();
    expect(originRefOf({ originRef: "ambassador" })).toBeNull();
  });

  it("falls back to the id when the stored label is empty", () => {
    expect(
      originRefOf({ originRef: { page: "ambassador", id: "p1", label: "" } }),
    ).toEqual({
      page: "ambassador",
      id: "p1",
      part: null,
      label: "p1",
    });
  });
});

describe("originFilterClause", () => {
  it("adds nothing when the list names no Page", () => {
    const parameters = [];
    expect(originFilterClause("", "", parameters)).toEqual({ clause: null });
    expect(parameters).toEqual([]);
  });

  it("matches one Page, or one record on it, by parameter", () => {
    const parameters = [];
    const { clause } = originFilterClause("ambassador", PROGRAM.id, parameters);
    expect(clause).toBe(
      "(c.originRef.page = @originPage AND c.originRef.id = @originId)",
    );
    expect(parameters).toEqual([
      { name: "@originPage", value: "ambassador" },
      { name: "@originId", value: PROGRAM.id },
    ]);
  });

  it("refuses an id without a Page, which would otherwise list everything", () => {
    const parameters = [];
    expect(originFilterClause("", "program-x", parameters).error).toMatch(
      /originId needs originPage/,
    );
    expect(parameters).toEqual([]);
  });

  it("refuses a Page not on the list and a malformed id", () => {
    expect(originFilterClause("cost", "", []).error).toMatch(/originPage/);
    expect(originFilterClause("ambassador", "a'b", []).error).toMatch(
      /originId/,
    );
  });
});

describe("after the create", () => {
  it("no update can rewrite where a piece came from", () => {
    expect(FORBIDDEN_CONTENT_UPDATE_KEYS.has("originRef")).toBe(true);
  });
});

describe("what the agent key sees (review of #1890)", () => {
  const AGENT = AGENT_USER;
  const storeWithKey = (spotlight) => ({
    readDoc: vi.fn(async () => ({
      id: KEY_RECORD_ID,
      capabilities: { "admin.spotlight": spotlight },
    })),
  });
  const REF = {
    page: "ambassador",
    id: "program-example",
    part: null,
    label: "Example Program",
  };

  it("hides a Page whose switch is off from the agent key, and nothing from a person", async () => {
    expect(await hiddenOriginPages(storeWithKey(false), AGENT)).toEqual([
      "ambassador",
      "speaking",
      "certifications",
      "recording-hub",
      "cert-tracker",
    ]);
    // The last two name no switch, so they stay hidden whatever is on.
    expect(await hiddenOriginPages(storeWithKey(true), AGENT)).toEqual([
      "recording-hub",
      "cert-tracker",
    ]);
    const store = storeWithKey(false);
    expect(await hiddenOriginPages(store, { oid: "u1" })).toEqual([]);
    expect(store.readDoc).not.toHaveBeenCalled();
  });

  it("removes a hidden reference however deep it sits, and keeps everything else", () => {
    const value = {
      items: [
        { id: "c1", originRef: REF, title: "T" },
        { id: "c2", title: "U" },
      ],
      draft: { id: "d1", originRef: REF },
    };
    expect(withoutHiddenOrigins(value, ["ambassador"])).toEqual({
      items: [
        { id: "c1", title: "T" },
        { id: "c2", title: "U" },
      ],
      draft: { id: "d1" },
    });
    expect(withoutHiddenOrigins(value, [])).toBe(value);
  });

  it("rewrites a route answer for the agent key, and leaves a person's untouched", async () => {
    const response = {
      status: 200,
      headers: {},
      body: JSON.stringify({ item: { id: "c1", originRef: REF } }),
    };
    const hidden = await answerWithoutHiddenOrigins(
      storeWithKey(false),
      AGENT,
      response,
    );
    expect(JSON.parse(hidden.body)).toEqual({ item: { id: "c1" } });
    expect(
      await answerWithoutHiddenOrigins(
        storeWithKey(false),
        { oid: "u1" },
        response,
      ),
    ).toBe(response);
  });

  it("fails closed when the key record cannot be found (review of #1891)", async () => {
    const missing = { readDoc: vi.fn(async () => null) };
    expect(await hiddenOriginPages(missing, AGENT)).toEqual(ORIGIN_PAGE_IDS);
    await expect(
      resolveOriginRef(missing, { page: "ambassador", id: "program-example" }, { user: AGENT }),
    ).rejects.toThrow(/switch for that section is off/);
  });

  it("refuses and hides a Speaking reference while the key's Spotlight switch is off", async () => {
    const store = storeWithKey(false);
    await expect(
      resolveOriginRef(store, { page: "speaking", id: "event-101" }, { user: AGENT }),
    ).rejects.toThrow(/switch for that section is off/);
    // Refused before the talk is read: only the key's own record was read.
    expect(store.readDoc).toHaveBeenCalledTimes(1);
    const talkRef = { page: "speaking", id: "event-101", part: null, label: "Example Talk" };
    const response = {
      status: 200,
      headers: {},
      body: JSON.stringify({ items: [{ id: "c1", originRef: talkRef }] }),
    };
    const hidden = await answerWithoutHiddenOrigins(store, AGENT, response);
    expect(JSON.parse(hidden.body)).toEqual({ items: [{ id: "c1" }] });
    expect(await mayFilterByOrigin(store, AGENT, "speaking")).toBe(false);
    expect(await mayFilterByOrigin(storeWithKey(true), AGENT, "speaking")).toBe(true);
  });

  it("refuses the agent key a filter by a hidden Page", async () => {
    expect(
      await mayFilterByOrigin(storeWithKey(false), AGENT, "ambassador"),
    ).toBe(false);
    expect(
      await mayFilterByOrigin(storeWithKey(true), AGENT, "ambassador"),
    ).toBe(true);
    expect(await mayFilterByOrigin(storeWithKey(false), AGENT, "")).toBe(true);
  });
});

describe("a draft's recording id, hidden from every agent key (#2096)", () => {
  // Any switches at all: the Recording Hub names none, so it is hidden.
  const keyStore = () => ({
    readDoc: vi.fn(async () => ({
      id: KEY_RECORD_ID,
      capabilities: { "admin.pipeline": true, "admin.spotlight": true },
    })),
  });
  const PERSON = { oid: "u1" };
  const fromRecording = {
    id: "c1",
    title: "Model title",
    sourceRecordingId: "rec-example",
    recordingContentType: "blog_post",
    source: "recording",
  };
  const { sourceRecordingId, ...withoutId } = fromRecording;

  it("lists the field on the Page's entry, so another one is one line", () => {
    expect(ORIGIN_PAGES["recording-hub"].hiddenFields).toEqual(["sourceRecordingId"]);
    expect(sourceRecordingId).toBe("rec-example");
  });

  it("drops the id, and keeps that the draft came from a recording and its own title", () => {
    expect(withoutHiddenOrigins(fromRecording, ["recording-hub"])).toEqual(withoutId);
  });

  it("drops the same name in other capitals too (review of #2103)", () => {
    const planted = { id: "c9", SourceRecordingId: "x", SOURCERECORDINGID: "y", title: "T" };
    expect(withoutHiddenOrigins(planted, ["recording-hub"])).toEqual({ id: "c9", title: "T" });
  });

  it("drops it however deep it sits: a list, a snapshot, one draft", () => {
    const value = {
      items: [fromRecording, { id: "c2", title: "U" }],
      snapshot: { queue: [{ ...fromRecording, id: "c3" }] },
      draft: { item: fromRecording },
    };
    const out = withoutHiddenOrigins(value, ["recording-hub"]);
    expect(out.items).toEqual([withoutId, { id: "c2", title: "U" }]);
    expect(out.snapshot.queue[0]).toEqual({ ...withoutId, id: "c3" });
    expect(out.draft.item).toEqual(withoutId);
    expect(JSON.stringify(out)).not.toContain("rec-example");
  });

  it("leaves a piece without the field as it is", () => {
    expect(withoutHiddenOrigins({ id: "c2", title: "U" }, ["recording-hub"])).toEqual({ id: "c2", title: "U" });
  });

  it("keeps the id when the Recording Hub is not hidden", () => {
    expect(withoutHiddenOrigins(fromRecording, [])).toBe(fromRecording);
    expect(withoutHiddenOrigins(fromRecording, ["ambassador"])).toEqual(fromRecording);
  });

  it("rewrites the answer for an agent key, whatever its switches, and leaves a person's untouched", async () => {
    const response = { status: 200, headers: {}, body: JSON.stringify({ item: fromRecording }) };
    const forKey = await answerWithoutHiddenOrigins(keyStore(), AGENT_USER, response);
    expect(JSON.parse(forKey.body).item).toEqual(withoutId);
    expect(await answerWithoutHiddenOrigins(keyStore(), PERSON, response)).toBe(response);
  });

  it("cannot be set or changed by a later save", () => {
    expect(FORBIDDEN_CONTENT_UPDATE_KEYS.has("sourceRecordingId")).toBe(true);
  });
});
