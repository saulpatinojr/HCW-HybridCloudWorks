/** The idea-note format: the types, formats, statuses, keys and limits a note is held to (idea-notes.mjs). */

export const IDEA_TYPES = Object.freeze([
  'blog',
  'framework',
  'architecture',
  'coder_corner',
  'interview',
]);
export const IDEA_FORMATS = Object.freeze([
  'how-to',
  'build-log',
  'article',
  'video',
  'podcast',
  'newsletter',
]);
export const IDEA_STATUSES = Object.freeze(['idea', 'outlined', 'drafted', 'published', 'parked']);

/** The formats a blog draft can be: the template's two tracks (docs/content/blog-template.md). */
export const FORMAT_TO_TRACK = Object.freeze({ 'how-to': 'how-to', 'build-log': 'build-log' });

/** The limits the import enforces (repo-draft.js), plus the ones this format adds. */
export const LIMITS = Object.freeze({
  title: 300,
  subtitle: 500,
  tags: 12,
  tag: 40,
  theme: 40,
  part: 20,
});

/** The statuses from which an idea must have something written under its properties. */
export const NEEDS_BODY = Object.freeze(['outlined', 'drafted', 'published']);

export const KNOWN_KEYS = Object.freeze([
  'type',
  'theme',
  'format',
  'status',
  'title',
  'subtitle',
  'tags',
  'reading',
  'part',
  'date',
]);

/** Lower-case words joined by hyphens: the shape of a theme, a tag and a draft's file name. */
export const WORDS = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * A vault topic tag in an idea note: `topic/` and then lower-case words joined
 * by hyphens. Whether it is on the controlled list is a warning, not an
 * error; the list is TOPIC_TAGS in the vault convention
 * (docs/standards/vault-convention.md, "Tags").
 */
export const TOPIC_TAG_SHAPE = /^topic\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * The longest `slug` a draft carries: the old lower-case, hyphenated file
 * name, now kept as a property (the file name itself is the plain title).
 */
export const MAX_NAME_CHARS = 80;

/** The status a promoted draft is written with. The idea's own status is the owner's to change. */
export const DRAFT_STATUS = 'drafted';

export const BLOCKED_FENCES = Object.freeze(['dataview', 'dataviewjs', 'tasks', 'query']);
