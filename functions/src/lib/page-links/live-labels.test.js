/**
 * The name on a piece's "sent from" reference is the record's name today
 * (live-labels.js). Pinned: one query for each Page, only the name's fields
 * read, the kept name when the record is gone, deleted or unreadable,
 * nothing written, and no read for a Page hidden from the caller.
 */
import { describe, it, expect, vi } from "vitest";
import { AGENT_USER, KEY_RECORD_ID } from "../agent-content/keys.js";
import { ORIGIN_PAGES, ORIGIN_PAGE_IDS } from "./origin-pages.js";
import { answerWithoutHiddenOrigins } from "./origin-ref.js";
import {
  LABEL_READ_MS,
  MAX_LABELLED_RECORDS,
  answerWithLiveOriginLabels,
  labelQueryFor,
  withLiveOriginLabels,
} from "./live-labels.js";

const ref = (page, id, label, part = null) => ({ page, id, part, label });

/** A store whose containers hold `records` (container → docs); every query is recorded. */
function storeOf(records, { failing = [] } = {}) {
  const store = {
    readDoc: vi.fn(async () => null),
    upsertDoc: vi.fn(),
    patchDoc: vi.fn(),
    queryDocs: vi.fn(async (container, _query, parameters) => {
      if (failing.includes(container)) throw new Error("read failed");
      const ids = parameters.find((p) => p.name === "@ids").value;
      return (records[container] || []).filter((doc) => ids.includes(doc.id)).map((doc) => structuredClone(doc));
    }),
  };
  return store;
}

const PROGRAM = { id: "program-example", docType: "program", name: "Example Program, renamed" };
const TALK = { id: "talk-1", eventName: "Example Conference 2027" };

describe("withLiveOriginLabels", () => {
  it("shows each record's name as it is today, in one query for each Page", async () => {
    const store = storeOf({ ambassador: [PROGRAM], speakerevents: [TALK] });
    const answer = {
      items: [
        { id: "a", originRef: ref("ambassador", "program-example", "Example Program", "quarterly-content") },
        { id: "b", originRef: ref("ambassador", "program-example", "Example Program") },
        { id: "c", originRef: ref("speaking", "talk-1", "Example Conference") },
        { id: "d", title: "No reference" },
      ],
    };
    const live = await withLiveOriginLabels(store, answer);
    expect(live.items.map((item) => item.originRef?.label)).toEqual([
      "Example Program, renamed",
      "Example Program, renamed",
      "Example Conference 2027",
      undefined,
    ]);
    // The part and the rest of the reference are as they were.
    expect(live.items[0].originRef).toEqual(
      ref("ambassador", "program-example", "Example Program, renamed", "quarterly-content"),
    );
    expect(store.queryDocs).toHaveBeenCalledTimes(2);
    // The answer it was given is not changed, and nothing is written.
    expect(answer.items[0].originRef.label).toBe("Example Program");
    expect(store.upsertDoc).not.toHaveBeenCalled();
    expect(store.patchDoc).not.toHaveBeenCalled();
    expect(store.readDoc).not.toHaveBeenCalled();
  });

  it("keeps the name it has when the record is gone, deleted, not that kind of record, or unreadable", async () => {
    const store = storeOf(
      {
        ambassador: [
          { id: "deleted", docType: "program", name: "New name", softDeletedAt: "2026-12-01T00:00:00Z" },
          { id: "not-a-program", docType: "application", name: "New name" },
        ],
        certifications: [{ id: "cert-1", name: "New name" }],
      },
      { failing: ["certifications"] },
    );
    const answer = [
      { originRef: ref("ambassador", "gone", "Kept one") },
      { originRef: ref("ambassador", "deleted", "Kept two") },
      { originRef: ref("ambassador", "not-a-program", "Kept three") },
      { originRef: ref("certifications", "cert-1", "Kept four") },
    ];
    // Nothing moved, so the same value comes back.
    expect(await withLiveOriginLabels(store, answer)).toBe(answer);
  });

  it("keeps the name it has when the record has no name of its own, and when the read is slow", async () => {
    const nameless = storeOf({ recordings: [{ id: "rec-1", title: "" }] });
    const answer = { originRef: ref("recording-hub", "rec-1", "Kept title") };
    expect(await withLiveOriginLabels(nameless, answer)).toBe(answer);

    vi.useFakeTimers();
    try {
      const slow = storeOf({});
      slow.queryDocs = vi.fn(() => new Promise(() => {}));
      const waiting = withLiveOriginLabels(slow, answer);
      await vi.advanceTimersByTimeAsync(LABEL_READ_MS);
      expect(await waiting).toBe(answer);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves alone an answer with no reference, a Page not on the list, and a store that cannot query", async () => {
    const store = storeOf({});
    const plain = { items: [{ id: "a" }] };
    expect(await withLiveOriginLabels(store, plain)).toBe(plain);
    const unknown = { originRef: ref("no-such-page", "x", "Kept") };
    expect(await withLiveOriginLabels(store, unknown)).toBe(unknown);
    expect(store.queryDocs).not.toHaveBeenCalled();
    const known = { originRef: ref("ambassador", "program-example", "Kept") };
    expect(await withLiveOriginLabels({ readDoc: vi.fn() }, known)).toBe(known);
  });

  it("reads no more than the cap for one Page; a reference past it keeps its name", async () => {
    const docs = Array.from({ length: MAX_LABELLED_RECORDS + 1 }, (_, n) => ({ id: `cert-${n}`, name: `Now ${n}` }));
    const store = storeOf({ certifications: docs });
    const answer = docs.map((doc) => ({ originRef: ref("certifications", doc.id, "Kept") }));
    const live = await withLiveOriginLabels(store, answer);
    const asked = store.queryDocs.mock.calls[0][2].find((p) => p.name === "@ids").value;
    expect(asked).toHaveLength(MAX_LABELLED_RECORDS);
    expect(live[0].originRef.label).toBe("Now 0");
    expect(live[MAX_LABELLED_RECORDS].originRef.label).toBe("Kept");
  });
});

describe("the query", () => {
  it("reads only the fields each Page's name comes from", () => {
    expect(labelQueryFor("recording-hub")).toBe(
      "SELECT c.id, c.softDeletedAt, c.title FROM c WHERE ARRAY_CONTAINS(@ids, c.id)",
    );
    for (const page of ORIGIN_PAGE_IDS) {
      expect(ORIGIN_PAGES[page].labelFields.length).toBeGreaterThan(0);
      expect(labelQueryFor(page)).not.toContain("*");
      expect(labelQueryFor(page)).not.toContain("transcript");
    }
  });

  it("lists every field a Page's check reads: the label from those fields alone is the label from the whole record", () => {
    const whole = {
      ambassador: { id: "r", docType: "program", name: "Name", requirements: [{ id: "p" }], notes: "x" },
      speaking: { id: "r", title: "Title", notes: "x" },
      certifications: { id: "r", name: "Name", issuer: "x" },
      "recording-hub": { id: "r", title: "Title", transcript: "private text" },
      "cert-tracker": { id: "r", name: "Name", notes: "private text", vouchers: [{ label: "x" }] },
    };
    for (const page of ORIGIN_PAGE_IDS) {
      const fields = ["id", "softDeletedAt", ...ORIGIN_PAGES[page].labelFields];
      const narrow = Object.fromEntries(fields.filter((f) => f in whole[page]).map((f) => [f, whole[page][f]]));
      expect(ORIGIN_PAGES[page].check(narrow, null)).toEqual(ORIGIN_PAGES[page].check(whole[page], null));
    }
  });
});

describe("answerWithLiveOriginLabels", () => {
  const response = (body) => ({ status: 200, headers: { "Content-Type": "application/json" }, body });

  it("rewrites a JSON answer and keeps its status and headers", async () => {
    const store = storeOf({ ambassador: [PROGRAM] });
    const given = response(JSON.stringify({ item: { originRef: ref("ambassador", "program-example", "Old") } }));
    const live = await answerWithLiveOriginLabels(store, given);
    expect(live.status).toBe(200);
    expect(live.headers).toEqual(given.headers);
    expect(JSON.parse(live.body).item.originRef.label).toBe("Example Program, renamed");
  });

  it("returns any other answer as it is, without a read", async () => {
    const store = storeOf({ ambassador: [PROGRAM] });
    for (const given of [response("not json originRef"), response(JSON.stringify({ ok: true })), { status: 204 }, null]) {
      expect(await answerWithLiveOriginLabels(store, given)).toBe(given);
    }
    expect(store.queryDocs).not.toHaveBeenCalled();
  });
});

describe("with the hidden references taken out first", () => {
  it("never reads a record on a Page hidden from an agent key", async () => {
    const store = storeOf({ ambassador: [PROGRAM], recordings: [{ id: "rec-1", title: "Private title" }] });
    // The key's own record: its switch for the Spotlight Pages is on.
    store.readDoc = vi.fn(async (_container, id) =>
      id === KEY_RECORD_ID ? { id, enabled: true, capabilities: { "admin.spotlight": true } } : null,
    );
    const given = {
      status: 200,
      headers: {},
      body: JSON.stringify({
        items: [
          { id: "a", originRef: ref("ambassador", "program-example", "Old") },
          { id: "b", originRef: ref("recording-hub", "rec-1", "Old title") },
        ],
      }),
    };
    const answer = JSON.parse((await answerWithoutHiddenOrigins(store, AGENT_USER, given)).body);
    expect(answer.items[1].originRef).toBeUndefined();
    expect(store.queryDocs.mock.calls.map(([container]) => container)).not.toContain("recordings");
  });
});
