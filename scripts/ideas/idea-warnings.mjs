/**
 * idea-warnings.mjs — what in an idea note goes against the vault convention
 * (docs/standards/vault-convention.md) without making the note unusable.
 *
 * These are warnings, never errors: an idea note is named and tagged by a
 * person, and nothing here renames or changes it. The checker prints them so
 * the person can tidy the note when they choose. Two kinds:
 *
 *   - the file name holds something the convention keeps in the properties
 *     (a hash, an id, a date, a `blog-` prefix), or a character a file name
 *     or an Obsidian link cannot hold;
 *   - a tag that is neither on the controlled topic list nor one of its
 *     aliases (the same list the Second Brain uses for references).
 *
 * The rules themselves are not written here: they are the convention's own
 * code, imported from obsidian-plugin/src/vault-convention.js, so the plugin,
 * these scripts and the server's tests cannot drift apart.
 */
import { MAX_TAGS, isTopicTag, nameProblems, topicTagsOf } from '../../obsidian-plugin/src/vault-convention.js';

const SEE = 'see docs/standards/vault-convention.md';

/** Warnings about a note's file name (with or without `.md`). */
export function nameWarnings(fileName) {
  const stem = String(fileName ?? '').replace(/\.md$/i, '');
  if (!stem.trim()) return [];
  return nameProblems(stem).map(
    (problem) => `file name: ${problem} (${SEE}, "File names"; a warning only, nothing is renamed)`
  );
}

/** Warnings about a note's tags: each one off the controlled list and its aliases, and too many topics. */
export function tagWarnings(tags) {
  const warnings = [];
  for (const tag of tags) {
    if (tag.startsWith('topic/')) {
      if (!isTopicTag(tag)) warnings.push(`tag "${tag}" is not on the vault's topic list (${SEE}, "Tags")`);
    } else if (topicTagsOf([tag]).tags.length === 0) {
      warnings.push(
        `tag "${tag}" is not a vault topic or one of its aliases (${SEE}, "Tags"); a promoted draft still gives it to the site as written`
      );
    }
  }
  const topics = topicTagsOf(tags, Number.POSITIVE_INFINITY).tags;
  if (topics.length > MAX_TAGS.note) {
    warnings.push(`${topics.length} vault topics; the convention keeps a note to at most ${MAX_TAGS.note} (${SEE}, "Tags")`);
  }
  return warnings;
}
