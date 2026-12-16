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

/**
 * A vault on a disk that treats upper and lower case as one name, as Windows
 * and macOS do. Folders are kept too: like Obsidian, the writer looks a
 * folder up by its exact spelling, and making a folder whose name differs
 * only in case from one already there fails.
 */
function fixture() {
  const disk = new Map();
  const folders = new Set();
  const state = { entries: {}, references: {}, cursor: 0 };
  const reports = [];
  const saved = [];
  const sameName = (path) => [...disk.keys()].find((p) => p.toLowerCase() === path.toLowerCase());
  const ensureFolders = (p) => {
    const chain = [];
    for (let f = folderOf(p); f; f = folderOf(f)) chain.unshift(f);
    for (const f of chain) {
      if (folders.has(f)) continue;
      if ([...folders].some((g) => g.toLowerCase() === f.toLowerCase()))
        throw new Error("Could not create sync folder.");
      folders.add(f);
    }
  };
  const write = (p, raw) => {
    ensureFolders(p);
    disk.set(p, raw);
  };
  const files = {
    read: async (p) => disk.get(p) ?? null,
    create: async (p, raw) => {
      if (sameName(p) !== undefined) throw new Error(`create would replace ${p}`);
      write(p, raw);
    },
    decode: (raw) => ({ type: "note", title: "Recovered", body: raw, tags: [], links: [], collections: [], urls: [] }),
    // The old HCW/Site format, as today's tests stand it in.
    encode: (item) => JSON.stringify(item),
    compareAndWrite: async (p, expected, raw) => {
      const existing = sameName(p);
      if (expected === null && existing !== undefined) throw new Error("The note changed during sync. Retry.");
      if (expected !== null && disk.get(p) !== expected) throw new Error("The note changed during sync. Retry.");
      write(p, raw);
    },
    trashIfUnchanged: async (p, raw) => {
      assert.equal(disk.get(p), raw);
      disk.delete(p);
    },
    paths: () => [...disk.keys(), ...folders],
  };
  // A file a person already has: its folders exist too.
  const put = (p, raw) => write(p, raw);
  let pages = [];
  const api = {
    references: async () => pages.shift(),
    pull: async () => ({ protocol: 1, items: [], cursor: 0, hasMore: false }),
    push: async ({ item, version }) => ({ item: { ...item, version: version + 1, seq: 1 } }),
  };
  const persist = async () => saved.push(structuredClone(state));
  const engine = new SyncEngine({ files, api, state, persist, report: (m) => reports.push(m) });
  // One sync of references; `format` is the site's referenceFormat (null: an
  // older site, which sends none). Answers the problems the sync reported.
  const sync = async (items, format = 2) => {
    pages = [{ items, cursor: null, indexComplete: true, protocol: 1, ...(format !== null && { referenceFormat: format }) }];
    return engine.references();
  };
  return { disk, folders, state, engine, sync, put, reports, saved };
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
  f.put(human, "My own note");
  const item = ref({ datedAt: null });
  await f.sync([item]);
  assert.equal(f.disk.get(human), "My own note");
  assert.equal(f.state.references.ref_0001.path, "Reference/Site content/Undated/Planning a first hybrid network (2).md");
  assertFollowsConvention(f, [item]);
});

test("a clash is settled by the day, then the status, then a number", async () => {
  const f = fixture();
  const base = "Reference/Site content/2026-03/Planning a first hybrid network";
  f.put(`${base}.md`, "A person's note");
  f.put(`${base} (14 Mar).md`, "Another person's note");
  const item = ref({ status: "published" });
  await f.sync([item]);
  assert.equal(f.state.references.ref_0001.path, `${base} (published).md`);
  assertFollowsConvention(f, [item]);
});

test("a name that differs only in case is a clash, and the folder already there is reused", async () => {
  const f = fixture();
  const human = "reference/site content/2026-03/planning a first hybrid network.md";
  f.put(human, "My own note");
  const item = ref();
  const problems = await f.sync([item]);
  assert.deepEqual(problems, []);
  assert.equal(f.disk.get(human), "My own note");
  // Written into the folders as the vault spells them, not into twins that
  // differ only in case (which Windows and macOS cannot hold).
  assert.equal(f.state.references.ref_0001.path, "reference/site content/2026-03/Planning a first hybrid network (14 Mar).md");
  assert.ok(![...f.folders].includes("Reference"), "no second Reference folder");
  assert.equal(f.disk.get(f.state.references.ref_0001.path), conventionText(item));
});

test("an empty folder spelt in another case is reused, not made again", async () => {
  const f = fixture();
  f.folders.add("Reference");
  f.folders.add("Reference/site Content");
  const item = ref();
  assert.deepEqual(await f.sync([item]), []);
  assert.equal(f.state.references.ref_0001.path, "Reference/site Content/2026-03/Planning a first hybrid network.md");
  assert.equal(f.disk.get(f.state.references.ref_0001.path), conventionText(item));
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
    f.put(target, "Written a moment later");
    return before;
  };
  const problems = await f.sync([ref()]);
  assert.equal(problems.length, 1, "the clash is reported, not hidden");
  assert.equal(f.disk.get(target), "Written a moment later");
  assert.equal(f.state.references.ref_0001, undefined);
});

test("a source the plugin has no folder for is left unwritten, not guessed, and reported", async () => {
  const f = fixture();
  const problems = await f.sync([ref({ source: { container: "example_new_source", id: "x-1" } })]);
  assert.equal(f.disk.size, 0);
  assert.equal(f.state.references.ref_0001, undefined);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /no folder/);
  assert.ok(f.reports.some((m) => /no folder/.test(m)), "the status line says so");
});

test("the pin is saved as soon as a new reference is written", async () => {
  const f = fixture();
  const first = ref();
  const second = ref({ id: "ref_0002", source: { container: "content", id: "c-2" }, title: "Another example piece" });
  const write = f.engine.files.compareAndWrite;
  let savedBeforeSecond = null;
  f.engine.files.compareAndWrite = async (p, expected, raw) => {
    if (p.includes("Another example piece")) {
      savedBeforeSecond = f.saved.at(-1);
      throw new Error("Simulated stop part way through the page.");
    }
    return write(p, expected, raw);
  };
  await f.sync([first, second]);
  // Had the plugin stopped here, the saved state already names the first
  // file, so the next start finds it instead of writing a "(2)".
  assert.equal(savedBeforeSecond.references.ref_0001.path, f.state.references.ref_0001.path);
  f.engine.files.compareAndWrite = write;
  const restarted = { ...f, state: structuredClone(savedBeforeSecond) };
  const engine = new SyncEngine({ files: f.engine.files, api: f.engine.api, state: restarted.state, persist: async () => {}, report: () => {} });
  f.engine.api.references = async () => ({ items: [first, second], cursor: null, indexComplete: true, referenceFormat: 2 });
  await engine.references();
  assert.ok(![...f.disk.keys()].some((p) => p.includes("(2)")), "no duplicate");
  assert.equal(restarted.state.references.ref_0001.path, "Reference/Site content/2026-03/Planning a first hybrid network.md");
});

test("one reference that cannot be written does not stop the others or the clean-up", async () => {
  const f = fixture();
  const gone = ref({ id: "ref_0009", source: { container: "content", id: "c-9" }, title: "An example piece the site dropped" });
  await f.sync([gone]);
  const gonePath = f.state.references.ref_0009.path;
  const stuck = ref();
  const later = ref({ id: "ref_0002", source: { container: "content", id: "c-2" }, title: "A later example piece" });
  const write = f.engine.files.compareAndWrite;
  f.engine.files.compareAndWrite = async (p, expected, raw) => {
    if (p.includes("Planning a first hybrid network")) throw new Error("The note changed during sync. Retry.");
    return write(p, expected, raw);
  };
  const problems = await f.sync([stuck, later]);
  assert.deepEqual(problems, ["The note changed during sync. Retry."]);
  assert.ok(f.state.references.ref_0002, "the later reference was written");
  assert.equal(f.disk.has(gonePath), false, "the clean-up still ran");
  assert.equal(f.state.references.ref_0009, undefined);
});

test("a pinned reference that fails to refresh is counted as seen, so it is not removed", async () => {
  const f = fixture();
  await f.sync([ref()]);
  const { path } = f.state.references.ref_0001;
  const write = f.engine.files.compareAndWrite;
  f.engine.files.compareAndWrite = async () => {
    throw new Error("The note changed during sync. Retry.");
  };
  const problems = await f.sync([ref({ body: "New text from the site." })]);
  f.engine.files.compareAndWrite = write;
  assert.equal(problems.length, 1);
  assert.equal(f.state.references.ref_0001.path, path);
  assert.ok(f.disk.has(path), "not removed");
});

test("a person's own note at a pinned path whose reference they deleted is never taken over", async () => {
  const f = fixture();
  await f.sync([ref()]);
  const { path } = f.state.references.ref_0001;
  // The person deletes the reference and, before the next sync, makes their
  // own note with the same name.
  f.disk.delete(path);
  f.put(path, "---\ntitle: My own plan\n---\nMy own words.\n");
  await f.sync([ref({ body: "New text from the site." })]);
  assert.equal(f.disk.get(path), "---\ntitle: My own plan\n---\nMy own words.\n");
  assert.equal(Object.values(f.state.entries).length, 0, "no recovery copy is made of their note");
  const moved = f.state.references.ref_0001.path;
  assert.equal(moved, "Reference/Site content/2026-03/Planning a first hybrid network (14 Mar).md");
  assert.match(f.disk.get(moved), /New text from the site\./);
});

test("a pinned reference whose file was deleted is written again at a free name", async () => {
  const f = fixture();
  await f.sync([ref()]);
  const { path } = f.state.references.ref_0001;
  f.disk.delete(path);
  await f.sync([ref()]);
  // The name is free again, so it is reused, and written only where nothing is.
  assert.equal(f.state.references.ref_0001.path, path);
  assert.equal(f.disk.get(path), conventionText(ref()));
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

test("a person's own note at the path of a reference the site no longer lists is left alone", async () => {
  const f = fixture();
  await f.sync([ref()]);
  const { path } = f.state.references.ref_0001;
  // The person deletes the reference and makes their own note with the same
  // name; then the site stops listing the reference.
  f.disk.delete(path);
  f.put(path, "---\ntitle: My own plan\n---\nMy own words.\n");
  await f.sync([]);
  assert.equal(f.disk.get(path), "---\ntitle: My own plan\n---\nMy own words.\n");
  assert.equal(f.state.references.ref_0001, undefined, "only the pin is forgotten");
  assert.equal(Object.values(f.state.entries).length, 0, "no recovery copy is made of their note");
});

test("enrolled notes and recovery copies keep their HCW/Notes and HCW/Conflicts paths", async () => {
  const f = fixture();
  // A note from the site that this vault has not seen lands in HCW/Notes.
  await f.engine.apply({ id: "note-1", type: "note", title: "Research", body: "Text", tags: [], links: [], collections: [], urls: [], archived: false, version: 1, seq: 1 });
  assert.equal(f.state.entries["note-1"].path, "HCW/Notes/Research--note-1.md");
  // A local edit to a new-layout reference is kept as a recovery copy in HCW/Conflicts.
  await f.sync([ref()]);
  const { path } = f.state.references.ref_0001;
  f.put(path, `${f.disk.get(path)}\nMy annotation\n`);
  await f.sync([ref({ body: "Updated on the site." })]);
  const copy = Object.values(f.state.entries).find((e) => e.item.type === "conflict");
  assert.match(copy.path, /^HCW\/Conflicts\/Recovery- Planning a first hybrid network--[0-9a-f-]{36}\.md$/);
  assert.equal(f.state.references.ref_0001.path, path);
  assert.match(f.disk.get(path), /Updated on the site\./);
});

test("a sync with a skipped reference still finishes, and its status line says so", async () => {
  const f = fixture();
  f.engine.api.references = async () => ({
    items: [ref({ source: { container: "example_new_source", id: "x-1" } })],
    cursor: null,
    indexComplete: true,
    referenceFormat: 2,
  });
  await f.engine.run({ references: true });
  assert.equal(f.state.lastError, null);
  assert.match(f.reports.at(-1), /^Synced .*; 1 reference\(s\) skipped: /);
});

const recoveryCopies = (f) => [...f.disk.keys()].filter((p) => p.startsWith("HCW/Conflicts/"));

test("an HCW/Site copy that lost its pin is taken back, not written again in the new layout", async () => {
  const f = fixture();
  // Written by an earlier install whose record is gone, under an older title.
  const legacy = "HCW/Site/An older title--ref_0001.md";
  const before = "---\nhcw_id: ref_0001\nhcw_type: reference\n---\nOld body\n";
  f.put(legacy, before);
  const item = ref();
  await f.sync([item]);
  assert.equal(f.state.references.ref_0001.path, legacy);
  assert.equal(f.state.references.ref_0001.format, undefined);
  assert.ok(![...f.disk.keys()].some((p) => p.startsWith("Reference/")), "no second copy");
  assert.equal(f.disk.get(legacy), JSON.stringify(item), "updated in place, in its own format");
  // Its hash was unknown, so the text it replaced is kept as a recovery copy.
  assert.equal(recoveryCopies(f).length, 1);
});

test("a new-layout copy that lost its pin is taken back, with no second copy and no recovery copy when it matches", async () => {
  const f = fixture();
  const item = ref();
  await f.sync([item]);
  const pinned = f.state.references.ref_0001.path;
  f.state.references = {};
  await f.sync([item]);
  assert.equal(f.state.references.ref_0001.path, pinned);
  assert.equal(f.state.references.ref_0001.format, 2);
  assert.deepEqual([...f.disk.keys()], [pinned]);
  assert.deepEqual(recoveryCopies(f), []);
});

test("of two HCW/Site copies for one reference, the one named for today's title is taken back", async () => {
  const f = fixture();
  const holder = (id) => `---\nhcw_id: ${id}\n---\nBody\n`;
  f.put("HCW/Site/An older title--ref_0001.md", holder("ref_0001"));
  f.put("HCW/Site/Planning a first hybrid network--ref_0001.md", holder("ref_0001"));
  await f.sync([ref()]);
  assert.equal(f.state.references.ref_0001.path, "HCW/Site/Planning a first hybrid network--ref_0001.md");
});

test("a person's note named like an HCW/Site reference, without its hcw_id, is not taken back", async () => {
  const f = fixture();
  const mine = "HCW/Site/My notes--ref_0001.md";
  f.put(mine, "---\ntitle: mine\n---\nMy own words\n");
  await f.sync([ref()]);
  assert.equal(f.disk.get(mine), "---\ntitle: mine\n---\nMy own words\n");
  assert.equal(f.state.references.ref_0001.path, "Reference/Site content/2026-03/Planning a first hybrid network.md");
});

test("against an older site, a note of yours at the reference's old-layout path is never written over", async () => {
  const f = fixture();
  const mine = "HCW/Site/Planning a first hybrid network--ref_0001.md";
  f.put(mine, "My own words");
  const problems = await f.sync([ref({ datedAt: undefined })], null);
  assert.equal(f.disk.get(mine), "My own words");
  assert.equal(f.state.references.ref_0001, undefined);
  assert.equal(problems.length, 1);
});
