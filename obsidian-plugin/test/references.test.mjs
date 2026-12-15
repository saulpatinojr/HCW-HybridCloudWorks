// How the plugin files site references under the vault convention (#2177,
// docs/standards/vault-convention.md). New references go to
// Reference/<Source>/<YYYY-MM or Undated>/ only when the site sends the dates
// that need (referenceFormat 2); a reference already written keeps its path
// for good; a note a person made is never overwritten. All data is made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SyncEngine } from "../src/engine.js";
import { conventionText } from "../src/references.js";
import { encodeReference, opensWithRawData, referenceProblems } from "../src/vault-convention.js";

const ref = (overrides = {}) => ({
  id: "ref_0001",
  type: "reference",
  source: { container: "content", id: "c-1" },
  title: "Planning a first hybrid network",
  body: "A short guide to planning addresses before the first link.\n\nMore detail follows.",
  bodyFormat: "markdown",
  truncated: false,
  tags: ["Azure"],
  links: [],
  collections: [],
  summary: "",
  status: "",
  href: "/admin/editor/c-1",
  updatedAt: "2026-12-01T00:00:00Z",
  datedAt: "2026-03-14",
  ...overrides,
});

const folderOf = (path) => path.split("/").slice(0, -1).join("/");

/** A vault on a disk that treats upper and lower case as one name, as Windows and macOS do. */
function fixture() {
  const disk = new Map();
  const state = { entries: {}, references: {}, cursor: 0 };
  const sameName = (path) => [...disk.keys()].find((p) => p.toLowerCase() === path.toLowerCase());
  const files = {
    read: async (p) => disk.get(p) ?? null,
    create: async (p, raw) => {
      assert.equal(sameName(p), undefined, `create would replace ${p}`);
      disk.set(p, raw);
    },
    decode: (raw) => ({ type: "note", title: "Recovered", body: raw, tags: [], links: [], collections: [], urls: [] }),
    // The old HCW/Site format, as today's tests stand it in.
    encode: (item) => JSON.stringify(item),
    compareAndWrite: async (p, expected, raw) => {
      const existing = sameName(p);
      if (expected === null) assert.equal(existing, undefined, `would overwrite ${existing}`);
      else assert.equal(disk.get(p), expected);
      disk.set(p, raw);
    },
    trashIfUnchanged: async (p, raw) => {
      assert.equal(disk.get(p), raw);
      disk.delete(p);
    },
    paths: () => {
      const all = new Set();
      for (const p of disk.keys()) {
        all.add(p);
        for (let f = folderOf(p); f; f = folderOf(f)) all.add(f);
      }
      return [...all];
    },
  };
  let pages = [];
  const api = {
    references: async () => pages.shift(),
    pull: async () => ({ protocol: 1, items: [], cursor: 0, hasMore: false }),
    push: async ({ item, version }) => ({ item: { ...item, version: version + 1, seq: 1 } }),
  };
  const engine = new SyncEngine({ files, api, state, persist: async () => {}, report: () => {} });
  // One sync of references; `format` is the site's referenceFormat (null: an older site, which sends none).
  const sync = async (items, format = 2) => {
    pages = [{ items, cursor: null, indexComplete: true, protocol: 1, ...(format !== null && { referenceFormat: format }) }];
    await engine.references();
  };
  return { disk, state, engine, sync };
}

/** Every reference written in the new format follows the convention's checker, and holds the text the convention gives. */
function assertFollowsConvention(f, items) {
  for (const item of items) {
    const entry = f.state.references[item.id];
    assert.equal(entry.format, 2, item.id);
    const { properties, body } = encodeReference(item);
    assert.deepEqual(referenceProblems(entry.path, properties, body), [], entry.path);
    assert.equal(f.disk.get(entry.path), conventionText(item), entry.path);
  }
}

test("a new reference from a site that sends dates is filed by source and month, with a plain name", async () => {
  const f = fixture();
  const item = ref();
  await f.sync([item]);
  const entry = f.state.references.ref_0001;
  assert.equal(entry.path, "Reference/Site content/2026-03/Planning a first hybrid network.md");
  const text = f.disk.get(entry.path);
  assert.match(text, /^---\ntitle: "Planning a first hybrid network"\n/);
  assert.match(text, /hcw_id: "ref_0001"/);
  assert.match(text, /hcw_dated: "2026-03-14"/);
  assert.ok(!entry.path.includes("ref_0001"), "the id stays out of the file name");
  assertFollowsConvention(f, [item]);
});

test("a new reference without a trustworthy date goes to Undated", async () => {
  const f = fixture();
  const item = ref({ datedAt: null });
  await f.sync([item]);
  assert.equal(f.state.references.ref_0001.path, "Reference/Site content/Undated/Planning a first hybrid network.md");
  assertFollowsConvention(f, [item]);
});

test("against an older site, a new reference keeps today's HCW/Site path and format", async () => {
  const f = fixture();
  const item = ref({ datedAt: undefined, bodyFormat: undefined });
  await f.sync([item], null);
  const entry = f.state.references.ref_0001;
  assert.equal(entry.path, "HCW/Site/Planning a first hybrid network--ref_0001.md");
  assert.equal(entry.format, undefined);
  assert.equal(f.disk.get(entry.path), JSON.stringify(item));
  assert.ok(![...f.disk.keys()].some((p) => p.startsWith("Reference/")), "nothing is filed as Undated for good");
});

test("an HCW/Site reference stays where it is after the site upgrades and its title changes", async () => {
  const f = fixture();
  await f.sync([ref({ datedAt: undefined })], null);
  const pinned = f.state.references.ref_0001.path;
  const renamed = ref({ title: "A new title on the site" });
  await f.sync([renamed], 2);
  assert.equal(f.state.references.ref_0001.path, pinned);
  assert.deepEqual([...f.disk.keys()], [pinned], "no file was moved or added");
  // Its content updates in place, in the format it was first written in.
  assert.equal(f.disk.get(pinned), JSON.stringify(renamed));
});

test("a reference in the new layout keeps its file name when the site's title changes", async () => {
  const f = fixture();
  await f.sync([ref()]);
  const pinned = f.state.references.ref_0001.path;
  const renamed = ref({ title: "A completely different title" });
  await f.sync([renamed]);
  assert.equal(f.state.references.ref_0001.path, pinned);
  assert.deepEqual([...f.disk.keys()], [pinned]);
  assert.match(f.disk.get(pinned), /title: "A completely different title"/);
  assertFollowsConvention(f, [renamed]);
});

test("a note a person already has at the path is never overwritten; the reference gets a numbered name", async () => {
  const f = fixture();
  const human = "Reference/Site content/Undated/Planning a first hybrid network.md";
  f.disk.set(human, "My own note");
  const item = ref({ datedAt: null });
  await f.sync([item]);
  assert.equal(f.disk.get(human), "My own note");
  assert.equal(f.state.references.ref_0001.path, "Reference/Site content/Undated/Planning a first hybrid network (2).md");
  assertFollowsConvention(f, [item]);
});

test("a clash is settled by the day, then the status, then a number", async () => {
  const f = fixture();
  const base = "Reference/Site content/2026-03/Planning a first hybrid network";
  f.disk.set(`${base}.md`, "A person's note");
  f.disk.set(`${base} (14 Mar).md`, "Another person's note");
  const item = ref({ status: "published" });
  await f.sync([item]);
  assert.equal(f.state.references.ref_0001.path, `${base} (published).md`);
  assertFollowsConvention(f, [item]);
});

test("a name that differs only in case is a clash, on the file and on its folder", async () => {
  const f = fixture();
  const human = "reference/site content/2026-03/planning a first hybrid network.md";
  f.disk.set(human, "My own note");
  const item = ref();
  await f.sync([item]);
  assert.equal(f.disk.get(human), "My own note");
  assert.equal(f.state.references.ref_0001.path, "Reference/Site content/2026-03/Planning a first hybrid network (14 Mar).md");
  assertFollowsConvention(f, [item]);
});

test("two new references with one title in one sync get different names", async () => {
  const f = fixture();
  const first = ref();
  const second = ref({ id: "ref_0002", source: { container: "content", id: "c-2" }, datedAt: "2026-03-20" });
  await f.sync([first, second]);
  assert.equal(f.state.references.ref_0001.path, "Reference/Site content/2026-03/Planning a first hybrid network.md");
  assert.equal(f.state.references.ref_0002.path, "Reference/Site content/2026-03/Planning a first hybrid network (20 Mar).md");
  assertFollowsConvention(f, [first, second]);
});

test("a path pinned in state is not given to a new reference, even when its file was deleted", async () => {
  const f = fixture();
  await f.sync([ref()]);
  f.disk.delete(f.state.references.ref_0001.path);
  const other = ref({ id: "ref_0002", source: { container: "content", id: "c-2" } });
  await f.sync([ref(), other]);
  assert.notEqual(f.state.references.ref_0002.path, f.state.references.ref_0001.path);
});

test("raw structured data is not presented as prose", async () => {
  const f = fixture();
  const item = ref({
    source: { container: "recordings", id: "r-1" },
    title: "Recorded walkthrough of an example lab",
    body: '{"segments":[{"start":0,"text":"Example"}]}',
    bodyFormat: "raw",
    href: "/admin/recording-hub",
  });
  await f.sync([item]);
  const entry = f.state.references.ref_0001;
  assert.equal(entry.path, "Reference/Recordings/2026-03/Recorded walkthrough of an example lab.md");
  const body = f.disk.get(entry.path).replace(/^---\n[\s\S]*?\n---\n/, "");
  assert.equal(opensWithRawData(body), false);
  assert.ok(!body.includes('"segments"'), "the raw data is left out");
  assert.match(body, /structured data/);
  assertFollowsConvention(f, [item]);
});

test("a note a person makes at the path while the sync runs is still not overwritten", async () => {
  const f = fixture();
  const target = "Reference/Site content/2026-03/Planning a first hybrid network.md";
  const listed = f.engine.files.paths;
  f.engine.files.paths = () => {
    const before = listed();
    f.disk.set(target, "Written a moment later");
    return before;
  };
  await assert.rejects(f.sync([ref()]));
  assert.equal(f.disk.get(target), "Written a moment later");
  assert.equal(f.state.references.ref_0001, undefined);
});

test("a source the plugin has no folder for is left unwritten, not guessed", async () => {
  const f = fixture();
  await f.sync([ref({ source: { container: "example_new_source", id: "x-1" } })]);
  assert.equal(f.disk.size, 0);
  assert.equal(f.state.references.ref_0001, undefined);
});

test("a new-layout note is left as it is when the site answers in the old format again", async () => {
  const f = fixture();
  const item = ref();
  await f.sync([item]);
  const { path } = f.state.references.ref_0001;
  const written = f.disk.get(path);
  await f.sync([ref({ title: "Changed", datedAt: undefined })], null);
  assert.equal(f.state.references.ref_0001.path, path);
  assert.equal(f.disk.get(path), written);
});

test("a new-layout reference the site no longer lists is removed like any other", async () => {
  const f = fixture();
  await f.sync([ref()]);
  const { path } = f.state.references.ref_0001;
  await f.sync([]);
  assert.equal(f.disk.has(path), false);
  assert.equal(f.state.references.ref_0001, undefined);
});

test("enrolled notes and recovery copies keep their HCW/Notes and HCW/Conflicts paths", async () => {
  const f = fixture();
  // A note from the site that this vault has not seen lands in HCW/Notes.
  await f.engine.apply({ id: "note-1", type: "note", title: "Research", body: "Text", tags: [], links: [], collections: [], urls: [], archived: false, version: 1, seq: 1 });
  assert.equal(f.state.entries["note-1"].path, "HCW/Notes/Research--note-1.md");
  // A local edit to a new-layout reference is kept as a recovery copy in HCW/Conflicts.
  await f.sync([ref()]);
  const { path } = f.state.references.ref_0001;
  f.disk.set(path, "My annotation");
  await f.sync([ref({ body: "Updated on the site." })]);
  const copy = Object.values(f.state.entries).find((e) => e.item.type === "conflict");
  assert.match(copy.path, /^HCW\/Conflicts\/Recovery- Planning a first hybrid network--[0-9a-f-]{36}\.md$/);
  assert.equal(f.state.references.ref_0001.path, path);
  assert.match(f.disk.get(path), /Updated on the site\./);
});
