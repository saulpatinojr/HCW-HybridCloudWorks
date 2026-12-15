// vault-convention-data.js: the lists the vault convention is built on
// (folders, source labels, controlled tags, limits and the creator registry).
// Import them from vault-convention.js, which re-exports everything; this
// file exists only to keep each part of the rules small enough to read.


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

/**
 * The property on a promoted draft that holds its vault topic tags. A draft's
 * own `tags` property is for the site: the Drafts upload publishes it as
 * written, so a `topic/` tag never goes there. The upload reads only seven
 * named properties (title, subtitle, date, track, part, tags, reading) and
 * ignores this one, which a functions test proves.
 */
export const DRAFT_TOPICS_PROPERTY = "vault_topics";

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
    tests:
      "scripts/ideas/idea-notes.test.mjs, scripts/ideas/idea-vault-convention.test.mjs, functions/src/lib/cms/idea-promotion.test.js",
    names: "Drafts/<plain title>.md; slug, theme, status and vault_topics in the properties; site tags only in tags",
  },
  {
    id: "idea-notes",
    role: "human",
    // The runbook's convention, not a claim about who made the files already in Ideas/ (not checked).
    owner: "a person, by the template and checker in docs/runbooks/obsidian-idea-notes.md",
    folder: "Ideas",
    identity: "the title property",
    sample: "docs/standards/vault-samples/idea-note.md",
    tests: "scripts/ideas/idea-notes.test.mjs, scripts/ideas/idea-vault-convention.test.mjs (warnings only)",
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


/** A source's own entry in one of the lists above, or null. "constructor" and the like are not looked up on Object.prototype. */
const ownEntry = (list, container) =>
  typeof container === "string" && Object.hasOwn(list, container) ? list[container] : null;

/** The vault folder for a Second Brain source, or null when the source has none yet. */
export const sourceLabelOf = (container) => ownEntry(SOURCE_LABELS, container);

/** The untitled name for a source's reference, or null when the source has none. */
export const untitledNameOf = (container) => ownEntry(UNTITLED_BY_SOURCE, container);
