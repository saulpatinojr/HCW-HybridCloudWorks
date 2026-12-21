// The "Download site references" setting (#2281): off means no sync, the
// automatic one or "Sync now", calls the reference API or touches a
// reference file, while enrolled notes keep syncing. On (and an install
// saved before the setting existed) behaves as before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SyncEngine } from "../src/engine.js";
import {
  REFERENCE_INTERVAL_MS,
  loadSettings,
  runSync,
  wantsReferences,
} from "../src/sync-schedule.js";

const DEFAULTS = {
  baseUrl: "https://api-azure.hybridcloudworks.com/api",
  tenantId: "",
  clientId: "",
  audience: "",
  downloadReferences: true,
};
const note = (id, body = "Placeholder body") => ({
  id,
  type: "note",
  title: "Placeholder note",
  body,
  tags: [],
  links: [],
  collections: [],
  urls: [],
  archived: false,
  inbox: true,
  version: 1,
  seq: 1,
});

// A vault and a site in memory. `referenceCalls` counts calls to the
// reference API; `writes` records every create, write and removal on disk.
function fixture() {
  const disk = new Map();
  const remote = new Map();
  const writes = [];
  const state = { entries: {}, references: {}, cursor: 0 };
  let seq = 0;
  let referenceCalls = 0;
  let pushes = 0;
  let pulls = 0;
  const reference = {
    ...note("ref_0001", "Placeholder site text"),
    type: "reference",
  };
  const files = {
    read: async (p) => disk.get(p) ?? null,
    create: async (p, raw) => {
      writes.push(["create", p]);
      disk.set(p, raw);
    },
    decode: (raw) => {
      try {
        return JSON.parse(raw);
      } catch {
        return { ...note("local"), body: raw };
      }
    },
    encode: (item) => JSON.stringify(item),
    paths: () => [...disk.keys()],
    compareAndWrite: async (p, expected, raw) => {
      assert.equal(disk.get(p) ?? null, expected);
      writes.push(["write", p]);
      disk.set(p, raw);
    },
    trashIfUnchanged: async (p, raw) => {
      assert.equal(disk.get(p), raw);
      writes.push(["remove", p]);
      disk.delete(p);
    },
  };
  const api = {
    push: async ({ item, version }) => {
      pushes += 1;
      const saved = { ...item, version: version + 1, seq: ++seq };
      remote.set(item.id, saved);
      return { item: saved };
    },
    pull: async (cursor) => {
      pulls += 1;
      return {
        protocol: 1,
        items: [...remote.values()].filter((n) => n.seq > cursor),
        cursor: seq,
        hasMore: false,
      };
    },
    references: async () => {
      referenceCalls += 1;
      return { items: [reference], cursor: null, indexComplete: true };
    },
  };
  const engine = new SyncEngine({
    files,
    api,
    state,
    persist: async () => {},
    report: () => {},
  });
  const runs = [];
  const realRun = engine.run.bind(engine);
  engine.run = (options) => {
    runs.push(options);
    return realRun(options);
  };
  return {
    disk,
    remote,
    state,
    engine,
    writes,
    runs,
    counts: () => ({ referenceCalls, pushes, pulls }),
  };
}

test("an install saved before the setting existed downloads references", () => {
  assert.equal(loadSettings(DEFAULTS, undefined).downloadReferences, true);
  assert.equal(
    loadSettings(DEFAULTS, { tenantId: "00000000-0000-0000-0000-000000000001" })
      .downloadReferences,
    true,
  );
  const saved = loadSettings(DEFAULTS, { downloadReferences: false });
  assert.equal(saved.downloadReferences, false);
  assert.equal(saved.baseUrl, DEFAULTS.baseUrl);
});

test("the setting survives a save and a reload", () => {
  const settings = loadSettings(DEFAULTS, {});
  settings.downloadReferences = false;
  // What persist() writes and loadData() reads back.
  const stored = JSON.parse(JSON.stringify({ settings }));
  assert.equal(
    loadSettings(DEFAULTS, stored.settings).downloadReferences,
    false,
  );
  settings.downloadReferences = true;
  const again = JSON.parse(JSON.stringify({ settings }));
  assert.equal(loadSettings(DEFAULTS, again.settings).downloadReferences, true);
});

test("off: the automatic sync and Sync now both run without references", async () => {
  const f = fixture();
  f.disk.set("Ideas/Placeholder.md", JSON.stringify(note("local")));
  await f.engine.enroll(["Ideas/Placeholder.md"]);
  const [id] = Object.keys(f.state.entries);
  const settings = loadSettings(DEFAULTS, { downloadReferences: false });
  const before = f.writes.length;
  let last = await runSync({
    engine: f.engine,
    settings,
    manual: false,
    lastReferenceSync: undefined,
    clock: () => 1000,
  });
  assert.equal(last, undefined);
  // An old reference time would trigger a catch-up if the setting were on.
  last = await runSync({
    engine: f.engine,
    settings,
    manual: true,
    lastReferenceSync: 1,
    clock: () => 1 + REFERENCE_INTERVAL_MS * 10,
  });
  assert.equal(last, 1);
  assert.deepEqual(f.runs, [{ references: false }, { references: false }]);
  assert.equal(f.counts().referenceCalls, 0);
  assert.deepEqual(f.state.references, {});
  // The only disk change is the enrolled note's own write-back.
  assert.ok(
    f.writes
      .slice(before)
      .every(([, path]) => path === "Ideas/Placeholder.md"),
  );
  // Enrolled notes still went both ways.
  assert.equal(f.remote.get(id).version, 1);
  assert.ok(f.counts().pushes >= 1);
  assert.equal(f.counts().pulls, 2);
});

test("off: a reference already in the vault is neither updated nor removed", async () => {
  const f = fixture();
  const on = loadSettings(DEFAULTS, {});
  await runSync({ engine: f.engine, settings: on, manual: true });
  const entry = f.state.references.ref_0001;
  assert.ok(entry);
  const text = f.disk.get(entry.path);
  const calls = f.counts().referenceCalls;
  const writes = f.writes.length;
  const off = loadSettings(DEFAULTS, { downloadReferences: false });
  await runSync({ engine: f.engine, settings: off, manual: true });
  await runSync({ engine: f.engine, settings: off, manual: false });
  assert.equal(f.counts().referenceCalls, calls);
  assert.equal(f.writes.length, writes);
  assert.equal(f.disk.get(entry.path), text);
  assert.deepEqual(f.state.references.ref_0001, entry);
});

test("on: Sync now always includes references", async () => {
  const f = fixture();
  const settings = loadSettings(DEFAULTS, undefined);
  const last = await runSync({
    engine: f.engine,
    settings,
    manual: true,
    lastReferenceSync: 5000,
    clock: () => 5001,
  });
  assert.deepEqual(f.runs, [{ references: true }]);
  assert.equal(f.counts().referenceCalls, 1);
  assert.equal(last, 5001);
  assert.ok(f.state.references.ref_0001);
});

test("on: the automatic sync includes references only after five minutes", async () => {
  const f = fixture();
  const settings = loadSettings(DEFAULTS, {});
  let now = 10_000;
  const clock = () => now;
  let last = await runSync({ engine: f.engine, settings, manual: false, clock });
  assert.equal(last, 10_000);
  now += REFERENCE_INTERVAL_MS;
  last = await runSync({
    engine: f.engine,
    settings,
    manual: false,
    lastReferenceSync: last,
    clock,
  });
  assert.equal(last, 10_000);
  now += 1;
  last = await runSync({
    engine: f.engine,
    settings,
    manual: false,
    lastReferenceSync: last,
    clock,
  });
  assert.equal(last, now);
  assert.deepEqual(f.runs, [
    { references: true },
    { references: false },
    { references: true },
  ]);
  assert.equal(f.counts().referenceCalls, 2);
});

test("the decision on its own", () => {
  const base = { lastReferenceSync: 1, now: 2 };
  assert.equal(wantsReferences({ ...base, enabled: true, manual: true }), true);
  assert.equal(wantsReferences({ ...base, enabled: true, manual: false }), false);
  assert.equal(wantsReferences({ ...base, enabled: false, manual: true }), false);
  assert.equal(
    wantsReferences({ enabled: false, manual: false, now: 2 }),
    false,
  );
  assert.equal(wantsReferences({ enabled: true, manual: false, now: 2 }), true);
});
