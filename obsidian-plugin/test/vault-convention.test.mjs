// The vault convention's rules (src/vault-convention.js), the sample notes
// that show them, and proof that enrolled notes and recovery copies keep the
// paths they have today. Every title and body here is made up.
//
// To rewrite the generated samples after a deliberate rule change:
//   UPDATE_SAMPLES=1 node --test test/vault-convention.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import {
  CREATORS,
  SOURCE_LABELS,
  TOPIC_TAGS,
  DRAFT_TOPICS_PROPERTY,
  freeName,
  plainName,
  encodeReference,
  frontMatterOf,
  hermesPath,
  humanName,
  monthFolder,
  nameProblems,
  opensWithRawData,
  previewReport,
  referencePath,
  referenceName,
  referenceProblems,
  safeName,
  shortTitle,
  topicTagsOf,
} from "../src/vault-convention.js";
import { notePath } from "../src/notes.js";

const ref = (over = {}) => ({
  id: "ref_0123456789abcdef0123456789abcdef01234567",
  type: "reference",
  source: { container: "content", id: "doc-1" },
  title: "Why a landing zone comes before the first workload",
  summary: "A short walk through the order of work in a new cloud estate.",
  status: "published",
  href: "/admin/editor/doc-1",
  body: "Start with identity and networking.\n\nThen add the first workload.",
  truncated: false,
  tags: ["Azure", "hybrid cloud"],
  datedAt: "2026-03-14T09:00:00.000Z",
  updatedAt: "2026-11-02T10:00:00.000Z",
  ...over,
});

// ------------------------------------------------------------ names

test("short titles cut at a clause or word, never inside a word when a space exists", () => {
  const long = "Running a small lab on spare hardware: what worked, what broke, and what it cost over a year";
  const short = shortTitle(long);
  assert.equal(short, "Running a small lab on spare hardware: what worked, what broke");
  assert.ok(Array.from(short).length <= 70);
  const noClause = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen";
  const cut = shortTitle(noClause);
  assert.ok(noClause.startsWith(cut) && noClause[cut.length] === " ", "cut falls on a space");
  // One very long word has nowhere else to cut.
  assert.equal(Array.from(shortTitle("x".repeat(100))).length, 70);
});

test("names hold no character Windows, macOS or an Obsidian link cannot", () => {
  assert.equal(safeName('Azure: what "landing zone" means / why?'), "Azure - what 'landing zone' means - why");
  assert.equal(safeName("Trailing dots and spaces... "), "Trailing dots and spaces");
  assert.equal(safeName("..hidden"), "hidden");
  assert.equal(safeName("CON"), "CON note");
  assert.equal(safeName("Tabs\tand\nnew lines"), "Tabs and new lines");
  assert.equal(safeName("A [[link]] #tag ^block"), "A link tag block");
  assert.equal(humanName(""), "Untitled");
  assert.equal(humanName("   ...   "), "Untitled");
});

test("non-English titles are kept as they are, and cut by characters not bytes", () => {
  assert.equal(humanName("Résumé des réseaux hybrides"), "Résumé des réseaux hybrides");
  const cjk = "混合云".repeat(30);
  assert.equal(Array.from(humanName(cjk)).length, 70);
  const emoji = "🚀 ".repeat(40);
  assert.ok(!humanName(emoji).includes("�"));
});

test("names with a hash, id, date or blog- prefix are refused", () => {
  assert.deepEqual(nameProblems("Why a landing zone comes first"), []);
  assert.match(nameProblems("Why a landing zone--ref_0123456789abcdef0123")[0], /hash or id/);
  assert.match(nameProblems("Note 3f2b1c9e-1d2a-4b3c-9d8e-0123456789ab")[0], /hash or id/);
  assert.match(nameProblems("2026-03-14 Weekly notes")[0], /date/);
  assert.match(nameProblems("blog-landing-zones")[0], /blog-/);
  assert.match(nameProblems("")[0], /empty/);
  assert.match(nameProblems("Ends with a dot.")[0], /dot or space/);
  assert.deepEqual(nameProblems("2026-03 review", { orderMatters: true }), []);
});

// ------------------------------------------------------------ dates and folders

test("month folders use the stable date and fall back to Undated", () => {
  assert.equal(monthFolder("2026-03-14T09:00:00Z"), "2026-03");
  assert.equal(monthFolder(null), "Undated");
  assert.equal(monthFolder("not a date"), "Undated");
  assert.equal(monthFolder("2026-13-01"), "Undated");
  assert.equal(monthFolder(""), "Undated");
});

test("a day that does not exist in its month is not a date", () => {
  assert.equal(monthFolder("2026-02-31"), "Undated");
  assert.equal(monthFolder("2026-04-31T10:00:00Z"), "Undated");
  assert.equal(monthFolder("2025-02-29"), "Undated");
  assert.equal(monthFolder("2026-02-00"), "Undated");
  assert.equal(monthFolder("2024-02-29"), "2024-02"); // a leap year
  assert.equal(monthFolder("2026-02-28"), "2026-02");
});

test("an old record edited today stays in the month it was made", () => {
  const item = ref({ datedAt: "2025-06-01T00:00:00Z", updatedAt: "2026-12-13T00:00:00Z" });
  assert.match(referencePath(item), /^Reference\/Site content\/2025-06\//);
});

test("every source has a folder, and an unknown source is a blocker, not a guess", () => {
  for (const [container, label] of Object.entries(SOURCE_LABELS)) {
    const path = referencePath(ref({ source: { container, id: "x" } }));
    assert.ok(path.startsWith(`Reference/${label}/`));
  }
  assert.throws(() => referencePath(ref({ source: { container: "something_new", id: "x" } })), /no folder/);
});

test("a title cannot climb out of its purpose folder", () => {
  const path = referencePath(ref({ title: "../../.obsidian/plugins/evil" }));
  assert.equal(path.split("/").length, 4);
  assert.ok(path.startsWith("Reference/Site content/2026-03/"));
  assert.ok(!path.includes(".."));
  assert.equal(hermesPath("Plan / outline", "../Secret"), "Hermes/Secret/Plan - outline.md");
});

test("machine-made titles still get a plain name the checker accepts", () => {
  const cases = [
    // [title, source, expected name]
    ["2026-04-30 11-05-53", "recordings", "Untitled recording"],
    ["2026-04-30T11:05:53Z", "podcast_transcripts", "Untitled transcript"],
    ["Team call 2026-04-30 11-05-53", "recordings", "Team call"],
    ["Cost review (2026-04)", "content", "Cost review"],
    ["blog-azure-landing-zones", "content", "azure-landing-zones"],
    ["blog-", "content", "blog"],
    ["Why tags drift--ref_0123456789abcdef0123456789abcdef01234567", "content", "Why tags drift"],
    ["Why tags drift--a1b2c3d4e5", "content", "Why tags drift"],
    ["blog-why-tags-drift--ref_0123456789abcdef", "content", "why-tags-drift"],
    ["Notes 3f2504e0-4f89-11d3-9a0c-0305e82c3301", "frameworks", "Notes"],
    ["0123456789abcdef0123", "designs", "Untitled design"],
    ["", "social_posts", "Untitled social post"],
  ];
  for (const [title, container, expected] of cases) {
    const item = ref({ title, source: { container, id: "x" } });
    const path = referencePath(item);
    const { properties, body } = encodeReference(item);
    assert.equal(path.split("/").pop(), `${expected}.md`, title);
    assert.deepEqual(referenceProblems(path, properties, body), [], title);
    // The full title a machine gave is kept, in the properties.
    assert.equal(properties.title, title.trim());
  }
  assert.equal(referenceName("Plain title", "content"), "Plain title");
});

test("two timestamp-only recordings are told apart without a hash", () => {
  const first = ref({ title: "2026-04-30 11-05-53", source: { container: "recordings", id: "a" } });
  const second = ref({ title: "2026-04-30 14-20-00", source: { container: "recordings", id: "b" } });
  const a = referencePath(first);
  const b = referencePath(second, [a]);
  assert.equal(a, "Reference/Recordings/2026-03/Untitled recording.md");
  assert.equal(b, "Reference/Recordings/2026-03/Untitled recording (14 Mar).md");
  assert.deepEqual(referenceProblems(b, encodeReference(second).properties, encodeReference(second).body), []);
});

test("a person's own name is only warned about, never changed", () => {
  // nameProblems reports; it returns sentences and renames nothing.
  assert.ok(nameProblems("2026-04-30 call notes").length > 0);
  assert.equal(humanName("2026-04-30 call notes"), "2026-04-30 call notes");
});

// ------------------------------------------------------------ collisions

test("identical titles are told apart by day, then status, then a number", () => {
  const taken = [];
  const take = (item) => {
    const path = referencePath(item, taken);
    taken.push(path);
    return path;
  };
  const a = take(ref());
  const b = take(ref({ id: "b" }));
  const c = take(ref({ id: "c" }));
  const d = take(ref({ id: "d" }));
  const base = "Reference/Site content/2026-03/Why a landing zone comes before the first workload";
  assert.deepEqual([a, b, c, d], [`${base}.md`, `${base} (14 Mar).md`, `${base} (published).md`, `${base} (2).md`]);
});

test("names that differ only in case are a collision", () => {
  const first = referencePath(ref({ title: "Cloud costs" }));
  const second = referencePath(ref({ title: "CLOUD COSTS", datedAt: null, status: "" }), [first.replace("2026-03", "Undated")]);
  assert.equal(second, "Reference/Site content/Undated/CLOUD COSTS (2).md");
});

test("a note a person already has at that path is never taken over", () => {
  const human = "Reference/Site content/2026-03/Why a landing zone comes before the first workload.md";
  assert.notEqual(referencePath(ref(), [human]), human);
});

// ------------------------------------------------------------ tags

test("only controlled topic tags are written, and the rest are reported", () => {
  const { tags, unmapped } = topicTagsOf(["Azure", "#kubernetes", "AKS", "Some Event 2026", "topic/ai", "azure"]);
  assert.deepEqual(tags, ["topic/azure", "topic/kubernetes", "topic/ai"]);
  assert.deepEqual(unmapped, ["AKS", "Some Event 2026"]);
  assert.equal(topicTagsOf(["aws", "gcp", "ai", "data"]).tags.length, 3);
  for (const tag of TOPIC_TAGS) assert.match(tag, /^topic\/[a-z0-9]+(?:-[a-z0-9]+)*$/);
});

// ------------------------------------------------------------ body

test("a reference opens with what it is, then its source, and invents nothing", () => {
  const { properties, body } = encodeReference(ref());
  assert.ok(body.startsWith("A short walk through"));
  assert.match(body, /Source: \[Site content\]\(https:\/\/hybridcloudworks.com\/admin\/editor\/doc-1\) · 2026-03-14/);
  assert.ok(!/why it matters/i.test(body));
  assert.equal(properties.hcw_id, ref().id);
  assert.deepEqual(referenceProblems(referencePath(ref()), properties, body), []);
});

test("structured data never opens a note and is left out by default", () => {
  const raw = '[{"speaker":"Host","text":"Hello"}]';
  assert.ok(opensWithRawData(raw));
  assert.ok(!opensWithRawData("[[A linked note]] is prose"));
  const { body } = encodeReference(ref({ summary: "", body: raw }));
  assert.ok(!body.includes('"speaker"'));
  assert.match(body, /^Source:/);
  assert.match(body, /structured data/);
  const marked = encodeReference(ref({ summary: "", bodyFormat: "raw", body: "speaker: text" })).body;
  assert.ok(!marked.includes("speaker: text"));
});

test("structured data that was cut off is still structured data, not prose", () => {
  for (const cut of ["[1,2,3", "[ -4.5, 6", "[true, false", "[null,", '{"speaker":"Host","te', '[{"a":1},{"b"'])
    assert.ok(opensWithRawData(cut), cut);
  // Prose that happens to start with a bracket stays prose.
  for (const prose of ["[1] A footnote comes first.", "[A link](https://example.com) opens this.", "[[A linked note]]"])
    assert.ok(!opensWithRawData(prose), prose);
  const { body } = encodeReference(ref({ summary: "", body: "[1,2,3", truncated: true }));
  assert.ok(!body.includes("[1,2,3"));
  assert.match(body, /structured data/);
  assert.deepEqual(referenceProblems(referencePath(ref()), encodeReference(ref()).properties, body), []);
});

test("the checker catches what a creator must not write", () => {
  const good = encodeReference(ref());
  const problems = referenceProblems("HCW/Site/Why a landing zone--ref_0123456789abcdef0123.md", { tags: ["Azure", "topic/a", "topic/b", "topic/c"] }, "{\"a\":1}");
  assert.ok(problems.some((p) => /path is not/.test(p)));
  assert.ok(problems.some((p) => /hcw_id/.test(p)));
  assert.ok(problems.some((p) => /source property/.test(p)));
  assert.ok(problems.some((p) => /more than 3 tags/.test(p)));
  assert.ok(problems.some((p) => /"Azure" is not on the controlled list/.test(p)));
  assert.ok(problems.some((p) => /structured data/.test(p)));
  assert.deepEqual(referenceProblems("Reference/Site content/2026-03/Fine.md", good.properties, good.body), []);
});

// ------------------------------------------------------------ preview

test("the preview report lists clashes, undated items, unmapped tags and blockers", () => {
  const report = previewReport([
    ref({ id: "a" }),
    ref({ id: "b" }),
    ref({ id: "c", datedAt: null, tags: ["AKS"] }),
    ref({ id: "d", source: { container: "unknown", id: "x" } }),
  ]);
  assert.equal(report.planned.length, 3);
  assert.deepEqual(report.collisions.map((c) => c.id), ["b"]);
  assert.deepEqual(report.undated, ["c"]);
  assert.deepEqual(report.unmappedTags, [{ id: "c", tags: ["AKS"] }]);
  assert.deepEqual(report.blockers.map((b) => b.id), ["d"]);
});

// ------------------------------------------------------------ unchanged today

test("enrolled notes and recovery copies keep the paths they have today", () => {
  // These are the paths engine.js uses now; a later change to either is its
  // own decision, not a side effect. HCW/Site is where references the plugin
  // wrote before the convention stay pinned (references.test.mjs).
  assert.equal(notePath({ title: "Research", id: "note-1" }), "HCW/Notes/Research--note-1.md");
  assert.equal(
    notePath({ title: "Recovery: Research", id: "copy-1" }, "Conflicts"),
    "HCW/Conflicts/Recovery- Research--copy-1.md",
  );
  assert.equal(notePath({ title: "Site page", id: "ref_1" }, "Site"), "HCW/Site/Site page--ref_1.md");
});

// ------------------------------------------------------------ samples

const SAMPLES = new URL("../../docs/standards/vault-samples/", import.meta.url);

/** Generated reference samples: made-up items, one per kind of source text. */
const GENERATED = [
  ["reference-site-content.md", ref()],
  [
    "reference-transcript.md",
    ref({
      id: "ref_sample_transcript",
      source: { container: "podcast_transcripts", id: "t-1" },
      title: "Episode notes: talking through a first hybrid network with a guest engineer",
      summary: "",
      status: "",
      href: "/admin/recording-hub",
      body: "Host: Today we look at a first hybrid network.\n\nGuest: The first step is a plan for addresses.",
      tags: ["networking", "hybrid-cloud"],
      datedAt: "2026-05-02",
      updatedAt: null,
    }),
  ],
  [
    "reference-social-post.md",
    ref({
      id: "ref_sample_social",
      source: { container: "social_posts", id: "s-1" },
      title: "Three things to check before you move a workload, a thread for teams starting out",
      summary: "",
      status: "scheduled",
      href: "/admin/social-hub",
      body: "Three things to check before you move a workload: names, network, and who owns it.",
      tags: ["devops", "Example Conference"],
      datedAt: null,
      updatedAt: "2026-12-01T00:00:00Z",
    }),
  ],
  [
    "reference-raw-recording.md",
    ref({
      id: "ref_sample_raw",
      source: { container: "recordings", id: "r-1" },
      title: "Recorded walkthrough of an example lab",
      summary: "",
      status: "",
      href: "/admin/recording-hub",
      body: '{"segments":[{"start":0,"text":"Example"}]}',
      bodyFormat: "raw",
      tags: [],
      datedAt: "2026-07-20T00:00:00Z",
    }),
  ],
];

/** Hand-written samples for the creators that are not the plugin, with the vault path each stands for. */
const HAND_WRITTEN = [
  ["idea-note.md", "Ideas/What a small lab teaches about cloud costs.md"],
  ["draft-from-idea.md", "Drafts/What a small lab teaches about cloud costs.md"],
  ["hermes-inbox-note.md", "Hermes/Inbox/Outline for an example talk on agents.md"],
];

const asNote = ({ properties, body }) => `${frontMatterOf(properties)}${body}`;

function propertiesOf(text) {
  const match = text.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(match, "sample opens with properties");
  const block = [...match[1].matchAll(/^ {2}- "?([^"\n]+)"?$/gm)].map((m) => m[1]);
  const inline = (match[1].match(/^tags: \[(.*)\]$/m)?.[1] || "").split(",").map((t) => t.trim()).filter(Boolean);
  const tags = [...block, ...inline];
  return { block: match[1], tags, body: text.slice(match[0].length) };
}

const readSamplesIndex = () => readFile(new URL("README.md", SAMPLES), "utf8");

test("generated reference samples match the rules and the files in docs/standards/vault-samples/", async () => {
  const readme = await readSamplesIndex();
  const paths = [];
  for (const [file, item] of GENERATED) {
    const encoded = encodeReference(item);
    const path = referencePath(item, paths);
    paths.push(path);
    assert.deepEqual(referenceProblems(path, encoded.properties, encoded.body), [], file);
    const expected = asNote(encoded);
    assert.ok(readme.includes(`| \`${file}\` | \`${path}\` |`), `vault-samples/README.md lists ${file} at ${path}`);
    const url = new URL(file, SAMPLES);
    if (process.env.UPDATE_SAMPLES === "1") await writeFile(url, expected);
    assert.equal(await readFile(url, "utf8"), expected, `${file} is out of date`);
  }
});

test("hand-written samples follow the naming and tag rules", async () => {
  const readme = await readSamplesIndex();
  for (const [file, path] of HAND_WRITTEN) {
    assert.ok(readme.includes(`| \`${file}\` | \`${path}\` |`), `vault-samples/README.md lists ${file} at ${path}`);
    const name = path.split("/").at(-1).slice(0, -3);
    assert.deepEqual(nameProblems(name), [], path);
    const { block, tags, body } = propertiesOf(await readFile(new URL(file, SAMPLES), "utf8"));
    assert.match(block, /^title: /m, `${file} has a title property`);
    assert.ok(tags.length <= 5, `${file} has at most five tags`);
    for (const tag of tags) assert.ok(TOPIC_TAGS.includes(tag), `${file}: ${tag}`);
    assert.ok(!opensWithRawData(body), `${file} opens with prose`);
  }
});

test("the draft sample keeps vault topics out of the tags the site publishes", async () => {
  const { block } = propertiesOf(await readFile(new URL("draft-from-idea.md", SAMPLES), "utf8"));
  // A draft's tags go to the site as written, so no topic/ tag may be there.
  assert.doesNotMatch(block.match(/^tags:.*$/m)?.[0] || "", /topic\//);
  const topics = (block.match(new RegExp(`^${DRAFT_TOPICS_PROPERTY}: \\[(.*)\\]$`, "m"))?.[1] || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
  assert.ok(topics.length > 0, `draft-from-idea.md has a ${DRAFT_TOPICS_PROPERTY} property`);
  for (const tag of topics) assert.ok(TOPIC_TAGS.includes(tag), `draft-from-idea.md: ${tag}`);
});

test("the creator registry names a folder or a reason for every entry", () => {
  for (const creator of CREATORS) {
    assert.ok(creator.owner && creator.identity, creator.id);
    assert.ok(["writer", "shaper", "human", "external"].includes(creator.role), creator.id);
    if (creator.role !== "shaper") assert.ok(creator.folder, creator.id);
  }
});

// ------------------------------------------------------------ edge cases from review

test("Windows device names and hidden names are never written, and the checker reports them", () => {
  for (const [title, expected] of [
    ["CON", "CON note"],
    ["con.txt", "con note.txt"],
    ["NUL .md", "NUL note .md"],
    ["COM1.notes", "COM1 note.notes"],
    ["LPT9", "LPT9 note"],
    [".hidden", "hidden"],
    ["...dots", "dots"],
  ])
    assert.equal(safeName(title), expected, title);
  // Not device names: the reserved word is only part of a longer stem.
  for (const title of ["Console", "CON tour", "Auxiliary power", "COM10"]) assert.equal(safeName(title), title, title);
  assert.match(nameProblems("CON").join(" "), /device name/);
  assert.match(nameProblems("CON.txt").join(" "), /device name/);
  assert.match(nameProblems("nul").join(" "), /device name/);
  assert.match(nameProblems(".hidden").join(" "), /starts with a dot/);
  assert.deepEqual(nameProblems("CON note.txt"), []);
  assert.deepEqual(nameProblems("Console"), []);
  for (const title of ["CON", "aux.txt", ".hidden"]) {
    const item = ref({ title, source: { container: "content", id: "x" } });
    const path = referencePath(item);
    assert.deepEqual(referenceProblems(path, encodeReference(item).properties, encodeReference(item).body), [], title);
  }
});

test("a site tag named like an object property is unmapped, not looked up on the prototype", () => {
  const { tags, unmapped } = topicTagsOf(["constructor", "__proto__", "toString", "hasOwnProperty", "Azure"]);
  assert.deepEqual(tags, ["topic/azure"]);
  assert.deepEqual(unmapped, ["constructor", "__proto__", "toString", "hasOwnProperty"]);
  const { properties } = encodeReference(ref({ tags: ["constructor", "azure"] }));
  assert.deepEqual(properties.tags, ["topic/azure"]);
  assert.ok(!frontMatterOf(properties).includes("function"));
});

test("a clash skips a day or status that would make a name the checker refuses", () => {
  const long = "A status far longer than any name may be, with words and more words beyond it";
  for (const status of ["2026-03-14 draft", "ref_0123456789abcdef0123", long]) {
    const taken = [];
    const take = (item) => {
      const path = referencePath(item, taken);
      taken.push(path);
      return path;
    };
    const item = ref({ status, datedAt: null });
    const paths = [take(item), take(item), take(item)];
    const base = "Reference/Site content/Undated/Why a landing zone comes before the first workload";
    assert.deepEqual(paths, [`${base}.md`, `${base} (2).md`, `${base} (3).md`], status);
    for (const path of paths)
      assert.deepEqual(referenceProblems(path, encodeReference(item).properties, encodeReference(item).body), [], path);
  }
});

test("human text after a double dash is kept; only generated ids are taken off", () => {
  for (const title of ["Plan--phase-12", "Notes--draft-two", "Roadmap--q3-2027", "Retro--sprint_14b"]) {
    assert.equal(referenceName(title, "content"), title, title);
    assert.deepEqual(nameProblems(title), [], title);
  }
  for (const [title, expected] of [
    ["Plan--ref_0123abcd", "Plan"],
    ["Plan--3f2504e0-4f89-11d3-9a0c-0305e82c3301", "Plan"],
    ["Plan--a1b2c3d4", "Plan"],
  ]) {
    assert.equal(referenceName(title, "content"), expected, title);
    assert.match(nameProblems(title).join(" "), /hash or id/, title);
  }
});

test("a list cut off right after its first value is still structured data", () => {
  for (const cut of ["[true", "[1", "[ -2.5", "[null", "[false  ", "[1e3"]) {
    assert.ok(opensWithRawData(cut), cut);
    const { body } = encodeReference(ref({ summary: "", body: cut }));
    assert.ok(!body.includes(cut.trim()), cut);
    assert.match(body, /structured data/);
  }
  for (const prose of ["[1] A footnote comes first.", "[true] story", "[2026] in review"])
    assert.ok(!opensWithRawData(prose), prose);
});

test("the opening paragraph is not repeated under Source notes, wherever it was found", () => {
  // A heading comes first: the paragraph after it opens the note and is taken out below.
  const afterHeading = encodeReference(
    ref({ summary: "", body: "# Heading\n\nThe real opening.\n\nThe second paragraph." }),
  ).body;
  assert.ok(afterHeading.startsWith("The real opening."));
  assert.equal(afterHeading.split("The real opening.").length, 2);
  assert.match(afterHeading, /## Source notes\n\n# Heading\n\nThe second paragraph\./);

  // A code block comes first.
  const afterCode = encodeReference(ref({ summary: "", body: "```\ncode\n```\n\nOpening words.\n\nMore." })).body;
  assert.equal(afterCode.split("Opening words.").length, 2);
  assert.match(afterCode, /```\ncode\n```\n\nMore\./);

  // A long opening is shortened: what was cut off stays under Source notes, once.
  const words = Array.from({ length: 200 }, (_, i) => `word${i}`).join(" ");
  const long = encodeReference(ref({ summary: "", body: `${words}\n\nNext paragraph.` })).body;
  const [opening] = long.split("\n");
  assert.ok(opening.length <= 600 && opening.startsWith("word0 "));
  const notes = long.split("## Source notes\n\n")[1];
  assert.ok(!notes.includes("word0 "), "the shortened opening is not repeated");
  assert.ok(notes.startsWith("word"), "the rest of the paragraph is kept");
  assert.ok(notes.includes("word199"));
  assert.ok(notes.includes("Next paragraph."));
  assert.equal(long.split("word199").length, 2);
});

// ------------------------------------------------------------ second review round (#2178)

test("a body paragraph that is exactly the summary is not repeated; a longer one is kept whole", () => {
  const summary = "A short walk through the order of work in a new cloud estate.";
  const same = encodeReference(ref({ summary, body: `${summary}\n\nThen add the first workload.` })).body;
  assert.equal(same.split(summary).length - 1, 1, "the summary appears once");
  assert.match(same, /## Source notes\n\nThen add the first workload\./);
  // After a heading, the first readable block is still the one compared.
  const afterHeading = encodeReference(ref({ summary, body: `# Heading\n\n${summary}\n\nMore.` })).body;
  assert.equal(afterHeading.split(summary).length - 1, 1);
  assert.match(afterHeading, /# Heading\n\nMore\./);
  // A paragraph that only starts with the summary's words is not cut.
  const longer = `${summary} It also covers naming.`;
  const kept = encodeReference(ref({ summary, body: `${longer}\n\nMore.` })).body;
  assert.ok(kept.includes(`## Source notes\n\n${longer}\n\nMore.`));
});

test("an invalid Date object is no date, not an error", () => {
  assert.equal(monthFolder(new Date(NaN)), "Undated");
  assert.equal(monthFolder(new Date("not a date")), "Undated");
  assert.equal(monthFolder(new Date(Date.UTC(2026, 2, 14))), "2026-03");
  const path = referencePath(ref({ datedAt: new Date(NaN) }));
  assert.match(path, /^Reference\/Site content\/Undated\//);
});

test("a source named like an object property has no folder and no label", () => {
  for (const container of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    const item = ref({ source: { container, id: "x" } });
    assert.throws(() => referencePath(item), /no folder/, container);
    assert.equal(encodeReference(item).properties.hcw_source_label, "Unknown source", container);
    assert.equal(referenceName("2026-04-30 11-05-53", container), "Untitled", container);
  }
  const report = previewReport([ref({ id: "p", source: { container: "constructor", id: "x" } })]);
  assert.deepEqual(report.blockers.map((b) => b.id), ["p"]);
  assert.equal(report.planned.length, 0);
});

test("the checker refuses a month folder that is not a real month", () => {
  const { properties, body } = encodeReference(ref());
  for (const month of ["2026-99", "2026-00", "2026-13", "1980-01"])
    assert.ok(
      referenceProblems(`Reference/Site content/${month}/Fine.md`, properties, body).some((p) => /path is not/.test(p)),
      month,
    );
  assert.deepEqual(referenceProblems("Reference/Site content/2026-12/Fine.md", properties, body), []);
  assert.deepEqual(referenceProblems("Reference/Site content/Undated/Fine.md", properties, body), []);
});

test("a tags property written as one value is checked, not skipped", () => {
  const { properties, body } = encodeReference(ref());
  const path = "Reference/Site content/2026-03/Fine.md";
  const scalar = referenceProblems(path, { ...properties, tags: "Azure" }, body);
  assert.ok(scalar.some((p) => /"Azure" is not on the controlled list/.test(p)));
  assert.deepEqual(referenceProblems(path, { ...properties, tags: "topic/azure" }, body), []);
  assert.ok(referenceProblems(path, { ...properties, tags: 7 }, body).some((p) => /not a list of tags/.test(p)));
  assert.ok(referenceProblems(path, { ...properties, tags: { a: 1 } }, body).some((p) => /not a list of tags/.test(p)));
  const { tags: _drop, ...noTags } = properties;
  assert.deepEqual(referenceProblems(path, noTags, body), []);
});

test("the source property must name the folder the reference is filed in", () => {
  const { properties, body } = encodeReference(ref());
  const wrong = referenceProblems("Reference/Transcripts/2026-03/Fine.md", properties, body);
  assert.ok(wrong.some((p) => /"Site content" does not match the folder "Transcripts"/.test(p)));
  assert.deepEqual(referenceProblems("Reference/Site content/2026-03/Fine.md", properties, body), []);
});

test("plainName takes out only machine parts, and answers empty when nothing a person wrote is left", () => {
  assert.equal(plainName("blog-Example notes 2026-03-14--0123456789abcdef"), "Example notes");
  assert.equal(plainName("Landing zones: why not?"), "Landing zones - why not");
  assert.equal(plainName("2026-04-30 11-05-53"), "");
  assert.equal(referenceName("2026-04-30 11-05-53", "recordings"), "Untitled recording");
});

test("freeName settles a clash by day, then status, then number, ignoring case", () => {
  const facts = { datedAt: "2026-03-14", status: "drafted" };
  assert.equal(freeName("Example", facts, []), "Example");
  assert.equal(freeName("Example", facts, ["EXAMPLE"]), "Example (14 Mar)");
  assert.equal(freeName("Example", facts, ["Example", "Example (14 Mar)"]), "Example (drafted)");
  assert.equal(freeName("Example", facts, ["Example", "example (14 mar)", "Example (drafted)"]), "Example (2)");
  assert.equal(freeName("Example", {}, ["Example"]), "Example (2)");
});
