// Bulk enroll (#2267): folder picks, partial state, per-note results, and
// that a bulk-enrolled note is the same as a single-enrolled one. Paths and
// text are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SyncEngine, refusedForGood } from "../src/engine.js";
import {
  ROOT,
  candidateFolders,
  enrollCandidates,
  folderState,
  selectionSummary,
  setFolder,
} from "../src/bulk-select.js";

const PATHS = [
  "Example Folder/One.md",
  "Example Folder/Two.md",
  "Example Folder/Sub/Three.md",
  "Example Folderish/Four.md",
  "Other/Five.md",
  "Top.md",
  "HCW/Notes/Site note--id.md",
  "Enrolled/Already.md",
];
const ENTRIES = {
  "existing-id": { path: "Enrolled/Already.md", version: 5, seq: 9, hash: "h" },
};

test("candidates leave out enrolled notes and the HCW folders", () => {
  assert.deepEqual(enrollCandidates(PATHS, ENTRIES), [
    "Example Folder/One.md",
    "Example Folder/Sub/Three.md",
    "Example Folder/Two.md",
    "Example Folderish/Four.md",
    "Other/Five.md",
    "Top.md",
  ]);
});

test("a folder toggle selects exactly that folder's candidates, subfolders included", () => {
  const candidates = enrollCandidates(PATHS, ENTRIES);
  const selected = setFolder(new Set(), candidates, "Example Folder", true);
  // "Example Folderish" shares the prefix but is not inside the folder.
  assert.deepEqual([...selected].sort(), [
    "Example Folder/One.md",
    "Example Folder/Sub/Three.md",
    "Example Folder/Two.md",
  ]);
  setFolder(selected, candidates, "Example Folder/Sub", false);
  assert.deepEqual([...selected].sort(), [
    "Example Folder/One.md",
    "Example Folder/Two.md",
  ]);
});

test("a folder toggle never selects a note that is not a candidate", () => {
  const candidates = enrollCandidates(PATHS, ENTRIES);
  const selected = setFolder(new Set(), candidates, ROOT, true);
  assert.equal(selected.size, candidates.length);
  assert.equal(selected.has("Enrolled/Already.md"), false);
  assert.equal(selected.has("HCW/Notes/Site note--id.md"), false);
});

test("folder rows show none, partial and full selection from the note toggles", () => {
  const candidates = enrollCandidates(PATHS, ENTRIES);
  const selected = new Set();
  assert.equal(folderState(selected, candidates, "Example Folder"), "none");
  selected.add("Example Folder/One.md");
  assert.equal(folderState(selected, candidates, "Example Folder"), "some");
  assert.equal(folderState(selected, candidates, ROOT), "some");
  selected.add("Example Folder/Two.md");
  selected.add("Example Folder/Sub/Three.md");
  assert.equal(folderState(selected, candidates, "Example Folder"), "all");
  assert.equal(folderState(selected, candidates, "Example Folder/Sub"), "all");
  assert.equal(folderState(selected, candidates, "Other"), "none");
});

test("folder list counts candidates, parents and the top level", () => {
  const candidates = enrollCandidates(PATHS, ENTRIES);
  assert.deepEqual(candidateFolders(candidates), [
    { folder: ROOT, count: 6 },
    { folder: "Example Folder", count: 3 },
    { folder: "Example Folder/Sub", count: 1 },
    { folder: "Example Folderish", count: 1 },
    { folder: "Other", count: 1 },
  ]);
});

test("the confirmation names each folder and the exact total", () => {
  const candidates = enrollCandidates(PATHS, ENTRIES);
  const selected = setFolder(new Set(), candidates, "Example Folder", true);
  selected.delete("Example Folder/Two.md");
  selected.add("Top.md");
  // A path that is not a candidate is not counted.
  selected.add("Enrolled/Already.md");
  assert.deepEqual(selectionSummary(selected, candidates), {
    total: 3,
    folders: [
      { folder: "Example Folder", selected: 1, offered: 2 },
      { folder: "Example Folder/Sub", selected: 1, offered: 1 },
      { folder: ROOT, selected: 1, offered: 1 },
    ],
  });
});

// The engine with an in-memory vault and site.
function fixture() {
  const disk = new Map();
  const remote = new Map();
  const state = { entries: {}, references: {}, cursor: 0 };
  const pushes = [];
  let seq = 0;
  const refuse = new Map();
  const files = {
    read: async (p) => disk.get(p) ?? null,
    decode: (raw) => {
      if (raw === "unreadable") throw new Error("bad");
      return {
        type: "note",
        title: "Example",
        body: raw,
        tags: [],
        links: [],
        collections: [],
        urls: [],
        archived: false,
      };
    },
    encode: (item) => item.body,
    compareAndWrite: async (p, expected, raw) => {
      assert.equal(disk.get(p) ?? null, expected);
      disk.set(p, raw);
    },
  };
  const api = {
    push: async ({ item, version }) => {
      pushes.push(item.id);
      const status = refuse.get(item.body);
      if (status) throw Object.assign(new Error("refused"), { status });
      const saved = { ...item, version: version + 1, seq: ++seq };
      remote.set(item.id, saved);
      return { item: saved };
    },
    pull: async () => ({ protocol: 1, items: [], cursor: seq, hasMore: false }),
  };
  const engine = new SyncEngine({
    files,
    api,
    state,
    persist: async () => {},
    report: () => {},
  });
  return { disk, remote, state, pushes, refuse, engine };
}

test("a batch with one refused note reports it and still enrolls the rest", async () => {
  const f = fixture();
  for (const n of ["A", "B", "C"])
    f.disk.set(`Example Folder/${n}.md`, `Text ${n}`);
  f.refuse.set("Text B", 400);
  const picked = [
    "Example Folder/A.md",
    "Example Folder/B.md",
    "Example Folder/C.md",
  ];
  const enrolled = await f.engine.enroll(picked);
  assert.equal(enrolled.enrolled.length, 3);
  const sent = await f.engine.sendEnrolled(enrolled.enrolled.map((e) => e.id));
  assert.deepEqual(sent.sent, ["Example Folder/A.md", "Example Folder/C.md"]);
  assert.deepEqual(sent.failed, [
    {
      path: "Example Folder/B.md",
      reason: "The site refused the note (HTTP 400).",
    },
  ]);
  assert.deepEqual(sent.waiting, []);
  // The refused note is out of the enrolled set, so it is a candidate again
  // and does not block later syncs; the other two are on the site.
  const paths = Object.values(f.state.entries)
    .map((e) => e.path)
    .sort();
  assert.deepEqual(paths, ["Example Folder/A.md", "Example Folder/C.md"]);
  assert.equal(f.remote.size, 2);
});

test("a note that cannot be read fails alone and the rest are enrolled", async () => {
  const f = fixture();
  f.disk.set("Example Folder/Good.md", "Text");
  f.disk.set("Example Folder/Bad.md", "unreadable");
  const result = await f.engine.enroll([
    "Example Folder/Bad.md",
    "Example Folder/Missing.md",
    "Example Folder/Good.md",
  ]);
  assert.deepEqual(
    result.enrolled.map((e) => e.path),
    ["Example Folder/Good.md"],
  );
  assert.deepEqual(
    result.failed.map((e) => e.path),
    ["Example Folder/Bad.md", "Example Folder/Missing.md"],
  );
  assert.equal(Object.keys(f.state.entries).length, 1);
});

test("a sign-in or network failure stops the batch and leaves the rest enrolled", async () => {
  const f = fixture();
  for (const n of ["A", "B", "C"]) f.disk.set(`${n}.md`, `Text ${n}`);
  f.refuse.set("Text B", 401);
  const enrolled = await f.engine.enroll(["A.md", "B.md", "C.md"]);
  const sent = await f.engine.sendEnrolled(enrolled.enrolled.map((e) => e.id));
  assert.deepEqual(sent.sent, ["A.md"]);
  assert.deepEqual(sent.failed, []);
  assert.deepEqual(sent.waiting, ["B.md", "C.md"]);
  assert.equal(Object.keys(f.state.entries).length, 3);
  // The next sync sends what was waiting.
  f.refuse.clear();
  await f.engine.run();
  assert.equal(f.remote.size, 3);
});

test("already-enrolled notes are not re-enrolled, re-sent or given a new version", async () => {
  const f = fixture();
  f.disk.set("Enrolled/Already.md", "Kept");
  f.disk.set("Example Folder/New.md", "Fresh");
  await f.engine.enroll(["Enrolled/Already.md"]);
  await f.engine.run();
  const [oldId] = Object.keys(f.state.entries);
  const before = structuredClone(f.state.entries[oldId]);
  f.pushes.length = 0;
  const result = await f.engine.enroll([
    "Enrolled/Already.md",
    "Example Folder/New.md",
  ]);
  assert.deepEqual(result.skipped, [
    { path: "Enrolled/Already.md", reason: "Already enrolled." },
  ]);
  // Even when handed the old id, a note already on the site is not sent.
  await f.engine.sendEnrolled([oldId, ...result.enrolled.map((e) => e.id)]);
  assert.deepEqual(f.state.entries[oldId], before);
  assert.deepEqual(f.pushes, [result.enrolled[0].id]);
  assert.equal(f.remote.get(oldId).version, 1);
});

test("a bulk-enrolled note is indistinguishable from a single-enrolled one", async () => {
  const f = fixture();
  f.disk.set("Single.md", "Same text");
  f.disk.set("Example Folder/Bulk.md", "Same text");
  const one = await f.engine.enroll(["Single.md"]);
  const many = await f.engine.enroll(
    setFolder(
      new Set(),
      enrollCandidates([...f.disk.keys()], f.state.entries),
      "Example Folder",
      true,
    ),
  );
  const strip = ({ path, item: { id, ...item }, ...rest }) => ({
    ...rest,
    item,
  });
  const a = f.state.entries[one.enrolled[0].id];
  const b = f.state.entries[many.enrolled[0].id];
  assert.deepEqual(strip(b), strip(a));
  await f.engine.sendEnrolled([one.enrolled[0].id]);
  await f.engine.sendEnrolled(many.enrolled.map((e) => e.id));
  const site = (id) => {
    const { id: _, seq, ...item } = f.remote.get(id);
    return item;
  };
  assert.deepEqual(site(many.enrolled[0].id), site(one.enrolled[0].id));
  assert.deepEqual(strip(f.state.entries[many.enrolled[0].id]).item.version, 1);
});

test("only a refusal of the note itself counts as final", () => {
  for (const status of [400, 404, 413, 422])
    assert.equal(refusedForGood({ status }), true);
  for (const status of [401, 403, 408, 412, 429, 500, 503, undefined])
    assert.equal(refusedForGood({ status }), false);
});
