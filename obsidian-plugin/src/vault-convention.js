// vault-convention.js: the one set of rules for how files in the HCW
// Obsidian vault are named, filed, tagged and laid out. The rules in words,
// and the list of every creator, are on docs/standards/vault-convention.md;
// this file is the code that page describes, written once so the plugin, the
// idea scripts and the server's tests all use the same rules.
//
// The short version: the file name is for a person, the identity is in the
// properties. A name is a plain title (no hash, id, date or status), the
// folder says what the file is for, and `hcw_id` and the other properties
// carry what a program needs.
//
// Pure: no file, network or Obsidian calls, so Node scripts and tests can
// import it as it is. Nothing here renames a file that already exists; a
// caller uses these rules only for a file it has never written.

/** Bumped when a rule below changes what a new path looks like. */
export const CONVENTION_VERSION = 1;

/** Folders by purpose. Private outreach material has no folder here: it stays outside automation. */
export const PURPOSE_FOLDERS = Object.freeze({
  ideas: "Ideas",
  drafts: "Drafts",
  speaking: "Speaking",
  hermes: "Hermes",
  hermesInbox: "Hermes/Inbox",
  reference: "Reference",
  notes: "HCW/Notes",
  conflicts: "HCW/Conflicts",
});

/** Where the plugin put site references before this convention. Paths there stay pinned until the later clean-up. */
export const LEGACY_REFERENCE_FOLDER = "HCW/Site";

/** The folder for a reference with no stable date. */
export const UNDATED = "Undated";

/**
 * The person-readable folder for each Second Brain source. The keys are the
 * containers in the brain allowlist (functions/src/lib/brain/sources.js
 * SOURCES); a test there fails when a source has no label here.
 */
export const SOURCE_LABELS = Object.freeze({
  content: "Site content",
  frameworks: "Frameworks",
  designs: "Designs",
  newsletters: "Newsletters",
  social_posts: "Social posts",
  recordings: "Recordings",
  podcast_transcripts: "Transcripts",
});

/** The only tags a creator may write. Adding one is an owner decision, made here. */
export const TOPIC_TAGS = Object.freeze([
  "topic/azure",
  "topic/aws",
  "topic/gcp",
  "topic/hybrid-cloud",
  "topic/agents",
  "topic/ai",
  "topic/kubernetes",
  "topic/docker",
  "topic/devops",
  "topic/security",
  "topic/finops",
  "topic/data",
  "topic/speaking",
  "topic/mission-control",
]);

/**
 * Site tag → topic tag. Only spellings that are the topic's own words are
 * here ("Azure", "hybrid cloud", "hybrid-cloud"). A wider alias (for example
 * "AKS" → topic/kubernetes) is added only once someone has checked it against
 * real site tags; until then such a tag is reported as unmapped, never guessed.
 */
export const TAG_ALIASES = Object.freeze(
  Object.fromEntries(
    TOPIC_TAGS.flatMap((tag) => {
      const word = tag.slice("topic/".length);
      return [
        [word, tag],
        [word.replace(/-/g, " "), tag],
        [tag, tag],
      ];
    }),
  ),
);

/** At most this many tags: a generated reference, and a human or Hermes note. */
export const MAX_TAGS = Object.freeze({ reference: 3, note: 5 });

/** About how long a file name may be, in characters, before the `.md`. */
export const MAX_NAME = 70;

/** Every mechanism that creates or shapes vault files. Described in words on docs/standards/vault-convention.md. */
export const CREATORS = Object.freeze([
  {
    id: "brain-references",
    role: "writer",
    owner: "obsidian-plugin/src/references.js (path from notes.js today)",
    folder: "Reference/<Source>/<YYYY-MM or Undated>",
    identity: "hcw_id (the server's sourceKey)",
    sample: "docs/standards/vault-samples/reference-site-content.md",
    tests: "obsidian-plugin/test/vault-convention.test.mjs",
    sources: Object.keys(SOURCE_LABELS),
  },
  {
    id: "enrolled-notes",
    role: "writer",
    owner: "obsidian-plugin/src/engine.js apply() and enroll(), main.js",
    folder: "HCW/Notes",
    identity: "hcw_id (a random id the plugin gives on enrolment)",
    sample: null,
    tests: "obsidian-plugin/test/engine.test.mjs",
    unchanged: "Keeps `<title>--<id>.md` until a separate decision.",
  },
  {
    id: "conflict-copies",
    role: "writer",
    owner: "obsidian-plugin/src/engine.js preserve()",
    folder: "HCW/Conflicts",
    identity: "hcw_id, and the original's id in hcw_links",
    sample: null,
    tests: "obsidian-plugin/test/engine.test.mjs",
    unchanged: "Keeps `Recovery: <title>--<id>.md` until a separate decision.",
  },
  {
    id: "idea-promotion",
    role: "writer",
    owner: "scripts/ideas/promote-idea.mjs, idea-notes.mjs planPromotion()",
    folder: "Drafts",
    identity: "the title property (the Drafts upload derives the draft id from it)",
    sample: "docs/standards/vault-samples/draft-from-idea.md",
    tests: "scripts/ideas/idea-notes.test.mjs, functions/src/lib/cms/idea-promotion.test.js",
  },
  {
    id: "idea-notes",
    role: "human",
    // The runbook's convention, not a claim about who made the files already in Ideas/ (not checked).
    owner: "a person, by the template and checker in docs/runbooks/obsidian-idea-notes.md",
    folder: "Ideas",
    identity: "the title property",
    sample: "docs/standards/vault-samples/idea-note.md",
    tests: "scripts/ideas/idea-notes.test.mjs",
  },
  {
    id: "brain-reference-shape",
    role: "shaper",
    owner: "functions/src/lib/brain/sources.js referenceOf(), indexing.js, handler-actions.js syncReferences()",
    folder: null,
    identity: "sourceKey(container, id)",
    sample: null,
    tests: "functions/src/lib/brain/brain.test.js, vault-registry.test.js",
  },
  {
    id: "hermes-vault-skill",
    role: "external",
    owner: "the local Hermes vault skill, outside this repository",
    folder: "Hermes/Inbox, Hermes/<Project>",
    identity: "its own properties (not read here)",
    sample: "docs/standards/vault-samples/hermes-inbox-note.md",
    tests: null,
  },
]);

// ---------------------------------------------------------------- names

const CONTROL = /[\u0000-\u001f\u007f]/g;
const DEVICE_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** One line of plain text: Unicode-normalised, no control characters, single spaces. */
export function cleanTitle(raw) {
  return String(raw ?? "")
    .normalize("NFC")
    .replace(CONTROL, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The title with every character a file name cannot hold on Windows, macOS
 * or Linux, or that breaks an Obsidian [[link]], swapped for a safe one. A
 * colon reads as a dash; a question mark is dropped (the title property keeps it).
 */
export function safeName(raw) {
  const name = cleanTitle(raw)
    .replace(/\s*:\s*/g, " - ")
    .replace(/[/\\|]/g, "-")
    .replace(/"/g, "'")
    .replace(/[<>?*#^[\]]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[.\s-]+/, "")
    .replace(/[.\s]+$/, "");
  return DEVICE_NAMES.test(name) ? `${name} note` : name;
}

const CLAUSE_END = /[.;:!?–—](?=\s)|\s-\s|,(?=\s)/g;

/**
 * Shorten a title to at most `max` characters for a file name. It cuts at the
 * last clause break (a full stop, colon, semicolon, dash or comma followed by
 * a space) that keeps at least 40% of the room, else at the last space, and
 * cuts inside a word only when the title has no space to cut at (one very
 * long word, or a script written without spaces).
 */
export function shortTitle(raw, max = MAX_NAME) {
  const title = cleanTitle(raw);
  const chars = Array.from(title);
  if (chars.length <= max) return title;
  const room = chars.slice(0, max).join("");
  // The character just past the room: a space there means the room ends on a whole word.
  if (/\s/.test(chars[max])) return tidyEnd(room);
  let clause = -1;
  for (const match of room.matchAll(CLAUSE_END))
    if (match.index >= max * 0.4) clause = match.index;
  if (clause > 0) return tidyEnd(room.slice(0, clause));
  const space = room.lastIndexOf(" ");
  if (space > 0) return tidyEnd(room.slice(0, space));
  return tidyEnd(room);
}

const tidyEnd = (text) => text.replace(/[\s,;:–—-]+$/, "").replace(/[.\s]+$/, "");

/** The person-readable file name (without `.md`) for a title. Never empty. */
export function humanName(title, max = MAX_NAME) {
  return shortTitle(safeName(title), max) || "Untitled";
}

// ---------------------------------------------------------------- dates

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dateParts(value) {
  const text = value instanceof Date ? value.toISOString() : typeof value === "string" ? value.trim() : "";
  const match = text.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (!match || Number.isNaN(Date.parse(text))) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), match[3] ? Number(match[3]) : null];
  if (month < 1 || month > 12 || year < 1990 || year > 2200) return null;
  // Date.parse accepts "2026-02-31" and rolls it into March, so the day is
  // checked against the month's real length: a day that does not exist means
  // the date cannot be trusted, and the reference goes to Undated.
  if (day !== null && (day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate())) return null;
  return { year, month, day };
}

/**
 * The month folder for a stable date (when a thing was made or published,
 * never when it was last edited): `YYYY-MM`, or `Undated` when there is no
 * date or it cannot be read.
 */
export function monthFolder(datedAt) {
  const parts = dateParts(datedAt);
  return parts ? `${parts.year}-${String(parts.month).padStart(2, "0")}` : UNDATED;
}

/** "13 Dec", the day as a person says it, for telling two same-named references apart. */
function dayLabel(datedAt) {
  const parts = dateParts(datedAt);
  return parts?.day ? `${parts.day} ${MONTHS[parts.month - 1]}` : null;
}

// ---------------------------------------------------------------- tags

/**
 * Site tags → controlled topic tags. Answers the tags kept (at most `max`)
 * and the ones that have no verified alias, for the preview report. A tag
 * with no alias is dropped, never invented.
 */
export function topicTagsOf(siteTags, max = MAX_TAGS.reference) {
  const tags = [];
  const unmapped = [];
  for (const raw of Array.isArray(siteTags) ? siteTags : []) {
    if (typeof raw !== "string") continue;
    const key = raw.trim().replace(/^#/, "").toLowerCase().replace(/\s+/g, " ");
    if (!key) continue;
    const tag = TAG_ALIASES[key];
    if (!tag) unmapped.push(raw.trim());
    else if (!tags.includes(tag)) tags.push(tag);
  }
  return { tags: tags.slice(0, max), unmapped };
}

/** True when a tag is on the controlled list. */
export const isTopicTag = (tag) => TOPIC_TAGS.includes(tag);

// ---------------------------------------------------------------- paths

/**
 * The path for a site reference the plugin has never written.
 *
 * `item` carries `title`, `source.container`, and `datedAt` (a stable date,
 * or null). `taken` is every path already in use in the vault or pinned in
 * plugin state; it is compared without regard to case, because Windows and
 * macOS treat `Note.md` and `note.md` as one file.
 *
 * A clash is settled without a hash: the source and month folders first,
 * then the day, then the status, then a small number, `(2)`, `(3)`. The path
 * is worked out once; the caller pins it, and a later title change on the
 * site changes only the `title` property.
 */
export function referencePath(item, taken = []) {
  const label = SOURCE_LABELS[item?.source?.container];
  if (!label)
    throw new Error("This source has no folder in the vault convention yet. Add it to SOURCE_LABELS first.");
  const folder = `${PURPOSE_FOLDERS.reference}/${label}/${monthFolder(item.datedAt)}`;
  const used = new Set([...taken].map((path) => path.toLowerCase()));
  const base = referenceName(item.title, item.source.container);
  const facts = [dayLabel(item.datedAt), safeName(item.status || "")].filter(Boolean);
  const candidates = [base, ...facts.map((fact) => `${base} (${fact})`)];
  for (let n = 2; candidates.length < 1000; n++) candidates.push(`${base} (${n})`);
  for (const name of candidates) {
    const path = `${folder}/${name}.md`;
    if (!used.has(path.toLowerCase())) return path;
  }
  throw new Error("Too many references share this title in one month.");
}

/**
 * What a generated reference is called when its title holds nothing a person
 * wrote (a recording named only by its timestamp, say). The full title is
 * still kept in the `title` property.
 */
export const UNTITLED_BY_SOURCE = Object.freeze({
  content: "Untitled site piece",
  frameworks: "Untitled framework",
  designs: "Untitled design",
  newsletters: "Untitled newsletter",
  social_posts: "Untitled social post",
  recordings: "Untitled recording",
  podcast_transcripts: "Untitled transcript",
});

// Parts of a generated title that a machine added, not a person. Only these
// are taken out; the words a person wrote are left exactly as they were, and
// nothing is guessed (a slug's hyphens stay hyphens).
const MACHINE_PREFIX = /^blog-(?=\S)/i;
const MACHINE_SUFFIX = /\s*--(?:ref_[0-9a-f]+|(?=[0-9a-z_-]*\d)[0-9a-z_-]{8,})$/i;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const HASH_TOKEN = /(?<![0-9a-z])(?:ref_)?[0-9a-f]{12,}(?![0-9a-z])/gi;
// A date, with the time a recorder adds after it ("2026-04-30 11-05-53",
// "2026-04-30T11:05:53Z"). The date lives in the month folder and properties.
const DATE_TOKEN =
  /\b(?:19|20)\d{2}-\d{2}(?:-\d{2})?(?:[ T_]\d{1,2}[-:.h]\d{2}(?:[-:.]\d{2})?(?:\.\d+)?Z?)?\b/gi;

/**
 * The file name (without `.md`) for a generated reference: the title with
 * machine-added parts (a `blog-` prefix, a `--ref_<hash>` or `--<id>` suffix,
 * a hash, an id, a date or timestamp) taken out, then made safe and short.
 * When nothing a person wrote is left, the source's untitled name.
 */
export function referenceName(title, container) {
  let text = cleanTitle(title);
  for (let before = null; before !== text; ) {
    before = text;
    text = text.replace(MACHINE_PREFIX, "").replace(MACHINE_SUFFIX, "").trim();
  }
  text = text
    .replace(UUID, " ")
    .replace(HASH_TOKEN, " ")
    .replace(DATE_TOKEN, " ")
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-_–—,;:.]+|[\s\-_–—,;:]+$/g, "");
  const name = /[\p{L}\p{N}]/u.test(text) ? shortTitle(safeName(text)) : "";
  return name && nameProblems(name).length === 0 ? name : UNTITLED_BY_SOURCE[container] || "Untitled";
}

/** Hermes's agent work: `Hermes/Inbox/<title>.md`, or `Hermes/<Project>/<title>.md`. */
export function hermesPath(title, project = null) {
  const folder = project ? `${PURPOSE_FOLDERS.hermes}/${humanName(project)}` : PURPOSE_FOLDERS.hermesInbox;
  return `${folder}/${humanName(title)}.md`;
}

// ---------------------------------------------------------------- body

/** True when text opens with structured data (a JSON object or list) rather than prose. */
export function opensWithRawData(text) {
  const start = String(text ?? "").trimStart();
  if (!/^[[{]/.test(start)) return false;
  if (/^\[\[/.test(start)) return false; // an Obsidian [[link]] is prose
  if (/^[[{]\s*["{[\]}]/.test(start)) return true;
  // A list of numbers, true, false or null that was cut off ("[1,2,3"): a
  // value followed by a comma, or a closed list that is the whole text.
  if (/^\[\s*(?:-?\d+(?:\.\d+)?(?:e[+-]?\d+)?|true|false|null)\s*(?:,|\]\s*$)/i.test(start)) return true;
  try {
    JSON.parse(start);
    return true;
  } catch {
    return false;
  }
}

/** The first paragraph a person would read: not a heading, code, table or structured data. */
export function firstCleanParagraph(text, max = 600) {
  for (const block of String(text ?? "").split(/\r?\n\s*\r?\n/)) {
    const trimmed = block.trim();
    if (!/\p{L}/u.test(trimmed)) continue;
    if (/^(#|```|~~~|\||>|---|<)/.test(trimmed) || opensWithRawData(trimmed)) continue;
    return shortTitle(trimmed.replace(/\s+/g, " "), max);
  }
  return "";
}

/** The text without its first paragraph, when that paragraph is exactly `lead`. */
function withoutLead(text, lead) {
  if (!lead) return text;
  const [first, ...rest] = text.split(/\r?\n\s*\r?\n/);
  return first.trim().replace(/\s+/g, " ") === lead ? rest.join("\n\n").trim() : text;
}

const RAW_NOTE =
  "_The source text is stored as structured data and has not been cleaned into prose yet, so it is left out of this note. Open the source link to read it._";

/**
 * A site reference as a note: its properties and its body. The body opens
 * with what the thing is (the site's summary, or the first clean paragraph),
 * then where it came from, then the source text under "Source notes".
 * Structured data never opens the note and, by default, is left out. Nothing
 * is invented: no "why it matters" until someone has actually assessed it.
 *
 * `site` is the address the `href` is relative to.
 */
export function encodeReference(item, site = "https://hybridcloudworks.com") {
  const container = item.source?.container;
  const label = SOURCE_LABELS[container] || container || "Unknown source";
  const raw = item.bodyFormat === "raw" || opensWithRawData(item.body);
  const summary = cleanTitle(item.summary);
  const opening = summary && !opensWithRawData(summary) ? summary : raw ? "" : firstCleanParagraph(item.body);
  const { tags } = topicTagsOf(item.tags, MAX_TAGS.reference);
  const url = item.href ? `${site}${item.href}` : null;
  const properties = {
    title: cleanTitle(item.title),
    tags,
    hcw_id: item.id,
    hcw_type: "reference",
    hcw_source_label: label,
    ...(url && { hcw_source: url }),
    ...(item.status && { hcw_status: cleanTitle(item.status) }),
    hcw_dated: monthFolder(item.datedAt) === UNDATED ? null : item.datedAt,
    ...(item.updatedAt && { hcw_updated: item.updatedAt }),
    hcw_reference_truncated: item.truncated === true,
    hcw_convention: CONVENTION_VERSION,
  };
  const when = monthFolder(item.datedAt) === UNDATED ? "Undated" : String(item.datedAt).slice(0, 10);
  const lines = [];
  if (opening) lines.push(opening, "");
  lines.push(`Source: ${url ? `[${label}](${url})` : label} · ${when}`);
  // When the opening is the body's own first paragraph, it is not repeated below.
  const notes = raw ? RAW_NOTE : withoutLead(String(item.body ?? "").trim(), summary ? "" : opening);
  if (notes) lines.push("", "## Source notes", "", notes);
  if (!raw && item.truncated) lines.push("", "_The source is longer than the part kept here._");
  return { properties, body: `${lines.join("\n")}\n` };
}

/**
 * Front matter as YAML, for a caller without Obsidian's stringifyYaml (the
 * scripts and the samples). Strings are double-quoted (valid YAML), lists are
 * one item a line.
 */
export function frontMatterOf(properties) {
  const value = (v) => (v === null || v === undefined ? "null" : typeof v === "string" ? JSON.stringify(v) : String(v));
  const lines = ["---"];
  for (const [key, v] of Object.entries(properties)) {
    if (Array.isArray(v)) {
      if (v.length === 0) lines.push(`${key}: []`);
      else lines.push(`${key}:`, ...v.map((x) => `  - ${value(x)}`));
    } else lines.push(`${key}: ${value(v)}`);
  }
  lines.push("---");
  return `${lines.join("\n")}\n`;
}

// ---------------------------------------------------------------- checks

const HASHLIKE = /(?:^|[^0-9a-z])(?:ref_)?[0-9a-f]{12,}(?:$|[^0-9a-z])|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|--(?=[0-9a-z_-]*\d)[0-9a-z_-]{8,}$/i;
const DATELIKE = /\b(?:19|20)\d{2}-\d{2}(?:-\d{2})?\b/;

/**
 * What is wrong with a file name (without `.md`) under this convention, as
 * plain sentences; empty when nothing is. The idea checker and the tests use
 * it; it never renames anything.
 */
export function nameProblems(name, { max = MAX_NAME, orderMatters = false } = {}) {
  const problems = [];
  if (!cleanTitle(name)) return ["the name is empty"];
  if (HASHLIKE.test(name)) problems.push("the name holds a hash or id; keep that in the hcw_id property");
  if (!orderMatters && DATELIKE.test(name)) problems.push("the name holds a date; keep dates in the properties");
  if (/^blog-/i.test(name)) problems.push("the name starts with blog-; the type belongs in the properties");
  if (Array.from(name).length > max + 12) problems.push(`the name is longer than about ${max} characters`);
  if (/[.\s]$/.test(name)) problems.push("the name ends with a dot or space, which Windows cannot keep");
  if (/[<>:"/\\|?*#^[\]\u0000-\u001f]/.test(name)) problems.push("the name holds a character a file name or link cannot");
  return problems;
}

/** What is wrong with a reference note's path and properties; empty when nothing is. */
export function referenceProblems(path, properties, body) {
  const problems = [];
  const parts = String(path).split("/");
  const labels = Object.values(SOURCE_LABELS);
  if (
    parts.length !== 4 ||
    parts[0] !== PURPOSE_FOLDERS.reference ||
    !labels.includes(parts[1]) ||
    !(parts[2] === UNDATED || /^\d{4}-\d{2}$/.test(parts[2])) ||
    !parts[3].endsWith(".md")
  )
    problems.push("the path is not Reference/<Source>/<YYYY-MM or Undated>/<name>.md");
  else problems.push(...nameProblems(parts[3].slice(0, -3)));
  if (!properties?.hcw_id) problems.push("the hcw_id property is missing");
  if (!properties?.hcw_source_label) problems.push("the source property is missing");
  const tags = Array.isArray(properties?.tags) ? properties.tags : [];
  if (tags.length > MAX_TAGS.reference) problems.push(`more than ${MAX_TAGS.reference} tags`);
  for (const tag of tags) if (!isTopicTag(tag)) problems.push(`the tag "${tag}" is not on the controlled list`);
  if (opensWithRawData(body)) problems.push("the note opens with structured data, not prose");
  return problems;
}

/**
 * A dry run for a set of references: where each would go, and what needs a
 * person's eye (clashes, undated items, unmapped tags, blockers). It moves
 * nothing; it is the report shape a later, separately approved clean-up
 * reads before it touches a file.
 */
export function previewReport(items, taken = []) {
  const used = [...taken];
  const report = { version: CONVENTION_VERSION, planned: [], collisions: [], undated: [], unmappedTags: [], blockers: [] };
  for (const item of items) {
    try {
      const path = referencePath(item, used);
      used.push(path);
      const base = referenceName(item.title, item.source?.container);
      if (!path.endsWith(`/${base}.md`)) report.collisions.push({ id: item.id, path, wanted: base });
      if (monthFolder(item.datedAt) === UNDATED) report.undated.push(item.id);
      const { tags, unmapped } = topicTagsOf(item.tags);
      if (unmapped.length) report.unmappedTags.push({ id: item.id, tags: unmapped });
      report.planned.push({ id: item.id, path, tags });
    } catch (error) {
      report.blockers.push({ id: item.id, reason: error.message });
    }
  }
  return report;
}
