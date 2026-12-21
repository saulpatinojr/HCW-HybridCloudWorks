// The "Download site references" setting (#2281). Off means the plugin never
// asks the site for references and never creates, updates or removes a
// reference file, on Sync now as well as on the timer; enrolled notes keep
// syncing. On, and for saved settings from before the setting existed, the
// behaviour is what it was. All data is made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SyncEngine } from "../src/engine.js";
import {
  DEFAULTS,
  loadSettings,
  REFERENCE_INTERVAL_MS,
  runSync,
  wantsReferences,
} from "../src/sync-plan.js";

const item = (id, overrides = {}) => ({
  id,
  type: "note",
  title: `Example ${id}`,
  body: "Placeholder text.",
  tags: [],
  links: [],
  collections: [],
  urls: [],
  archived: false,
  version: 1,
  seq: 1,
  ...overrides,
});

// A vault that already holds one downloaded reference and one enrolled note,
// and a site that now lists a new reference and no longer lists the old one,
// so a reference sync would both create and remove a file.
function fixture() {
  const disk = new Map();
  const oldRefPath = "HCW/Site/Example old reference.md";
  const oldRef = item("ref_old", { type: "reference" });
  disk.set(oldRefPath, JSON.stringify(oldRef));
  const notePath = "Notes/Example note.md";
  disk.set(notePath, JSON.stringify(item("note-1", { body: "Edited here." })));
  const state = {
    entries: {
      "note-1": { path: notePath, version: 1, seq: 1, hash: "stale", item: item("note-1") },
    },
    references: { ref_old: { path: oldRefPath, hash: null, item: oldRef } },
    cursor: 0,
  };
  const calls = { references: 0, push: 0, pull: 0 };
  const remote = item("note-2", { title: "Example from the site", seq: 2 });
  const api = {
    push: async ({ item: sent, version }) => {
      calls.push++;
      return { item: { ...sent, version: version + 1, seq: 3 } };
    },
    pull: async (cursor) => {
      calls.pull++;
      return { protocol: 1, items: cursor < 2 ? [remote] : [], cursor: 2, hasMore: false };
    },
    references: async () => {
      calls.references++;
      return { items: [item("ref_new", { type: "reference" })], cursor: null, indexComplete: true };
    },
  };
  const files = {
    read: async (p) => disk.get(p) ?? null,
    create: async (p, raw) => {
      assert.equal(disk.has(p), false);
      disk.set(p, raw);
    },
    decode: (raw) => JSON.parse(raw),
    encode: (i) => JSON.stringify(i),
    paths: () => [...disk.keys()],
    compareAndWrite: async (p, expected, raw) => {
      assert.equal(disk.get(p) ?? null, expected);
      disk.set(p, raw);
    },
    trashIfUnchanged: async (p, raw) => {
      assert.equal(disk.get(p), raw);
      disk.delete(p);
    },
  };
  const runs = [];
  const engine = new SyncEngine({ files, api, state, persist: async () => {}, report: () => {} });
  const run = engine.run.bind(engine);
  engine.run = (options) => {
    runs.push(options);
    return run(options);
  };
  return { disk, state, calls, engine, runs, oldRefPath };
}

const referenceFiles = (disk) => [...disk.keys()].filter((p) => p.startsWith("HCW/Site/"));

for (const manual of [true, false]) {
  const kind = manual ? "Sync now" : "an automatic sync";
  test(`off: ${kind} asks for no references and leaves reference files alone; notes still sync`, async () => {
    const f = fixture();
    const before = new Map(f.disk);
    const settings = loadSettings({ downloadReferences: false });
    const last = await runSync(f.engine, { settings, manual, lastReferenceSync: undefined });
    assert.deepEqual(f.runs, [{ references: false }]);
    assert.equal(f.calls.references, 0);
    // The old reference is still there and unchanged; no new one was made.
    assert.deepEqual(referenceFiles(f.disk), [f.oldRefPath]);
    assert.equal(f.disk.get(f.oldRefPath), before.get(f.oldRefPath));
    assert.deepEqual(Object.keys(f.state.references), ["ref_old"]);
    // The enrolled note was pushed and the site's note was pulled.
    assert.equal(f.calls.push, 1);
    assert.ok(f.calls.pull >= 1);
    assert.ok(f.state.entries["note-2"]);
    // Nothing is recorded as a reference sync, so turning the setting
    // back on is not mistaken for one that already ran.
    assert.equal(last, undefined);
  });
}

test("off: many automatic syncs over time never catch up on references", async () => {
  const f = fixture();
  const settings = loadSettings({ downloadReferences: false });
  let now = 1_000_000;
  let last;
  for (let i = 0; i < 4; i++) {
    now += REFERENCE_INTERVAL_MS * 2;
    last = await runSync(f.engine, { settings, manual: false, lastReferenceSync: last, clock: () => now });
  }
  assert.equal(f.calls.references, 0);
  assert.ok(f.runs.every((r) => r.references === false));
});

for (const [label, saved] of [
  ["on", { downloadReferences: true }],
  ["absent (settings saved before the option existed)", { baseUrl: DEFAULTS.baseUrl }],
  ["no saved settings at all", undefined],
]) {
  test(`${label}: Sync now downloads references as before`, async () => {
    const f = fixture();
    const settings = loadSettings(saved);
    assert.equal(settings.downloadReferences, true);
    const last = await runSync(f.engine, { settings, manual: true, lastReferenceSync: Date.now(), clock: () => 42 });
    assert.deepEqual(f.runs, [{ references: true }]);
    assert.equal(f.calls.references, 1);
    // The new reference was written and the one the site dropped removed.
    assert.equal(f.disk.has(f.oldRefPath), false);
    assert.ok(f.state.references.ref_new);
    assert.equal(last, 42);
  });
}

test("on: an automatic sync fetches references the first time and after five minutes, not in between", () => {
  const settings = loadSettings({});
  const base = { settings, manual: false };
  assert.equal(wantsReferences({ ...base, lastReferenceSync: undefined, now: 10 }), true);
  assert.equal(wantsReferences({ ...base, lastReferenceSync: 10, now: 10 + REFERENCE_INTERVAL_MS }), false);
  assert.equal(wantsReferences({ ...base, lastReferenceSync: 10, now: 11 + REFERENCE_INTERVAL_MS }), true);
  assert.equal(wantsReferences({ ...base, manual: true, lastReferenceSync: 10, now: 11 }), true);
});

test("on: a cycle that skipped references keeps the last reference time", async () => {
  const f = fixture();
  const last = await runSync(f.engine, {
    settings: loadSettings({}),
    manual: false,
    lastReferenceSync: 100,
    clock: () => 200,
  });
  assert.deepEqual(f.runs, [{ references: false }]);
  assert.equal(last, 100);
});

test("the setting survives a save and a reload, and only false turns it off", () => {
  // persist() saves a JSON copy of the settings; onload reads it back.
  const reload = (settings) => loadSettings(JSON.parse(JSON.stringify({ settings })).settings);
  const off = reload({ ...loadSettings({}), downloadReferences: false });
  assert.equal(off.downloadReferences, false);
  assert.equal(reload(off).downloadReferences, false);
  assert.equal(reload({ ...off, downloadReferences: true }).downloadReferences, true);
  // A damaged value keeps the old behaviour instead of silently stopping.
  assert.equal(loadSettings({ downloadReferences: "no" }).downloadReferences, true);
  assert.equal(loadSettings({ downloadReferences: null }).downloadReferences, true);
  // The other settings still load over their defaults.
  assert.equal(loadSettings({ tenantId: "00000000-0000-0000-0000-000000000001" }).tenantId, "00000000-0000-0000-0000-000000000001");
  assert.equal(loadSettings({}).baseUrl, DEFAULTS.baseUrl);
});
