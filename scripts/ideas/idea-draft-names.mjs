/**
 * How a promoted draft is named and how an idea's tags are split between the
 * site and the vault (#2177). Split out of idea-notes.mjs, which calls both
 * from planPromotion. The naming and tag rules themselves are the vault
 * convention's (obsidian-plugin/src/vault-convention.js), so they are not
 * copied here. Dependency-free, like idea-notes.mjs.
 */
import { DRAFT_STATUS } from './idea-rules.mjs';
import { DRAFT_TOPICS_PROPERTY, MAX_TAGS, freeName, nameProblems, plainName, topicTagsOf } from '../../obsidian-plugin/src/vault-convention.js';

/**
 * The draft's file name (without `.md`): `{ chosen, notes }`, or `{ reason }`
 * when there is none. A given name that is already taken is a reason, not a
 * clash to settle, because the person chose it.
 */
export function chooseName(note, { name, date, takenNames }) {
  const taken = new Set(takenNames.map((one) => fold(one)));
  return name === undefined ? nameFromTitle(note.title, date, takenNames) : givenName(name, taken);
}

/** Names compared in one Unicode form and without case, as macOS and Windows file systems do. */
const fold = (name) => String(name).normalize('NFC').toLowerCase();

/** A name the person gave with --name: used as written, or refused with the reason. */
function givenName(name, taken) {
  const given = String(name).replace(/\.md$/i, '').trim();
  const problems = nameProblems(given);
  let reason = null;
  if (problems.length > 0) reason = `--name "${name}": ${problems.join('; ')}`;
  else if (taken.has(fold(given))) {
    reason = `"${given}.md" is already in the Drafts folder, and this script never overwrites; pick another --name`;
  }
  return reason ? { reason } : { chosen: given, notes: [] };
}

/** A name worked out from the title, moved aside from any name already in the folder. */
function nameFromTitle(title, date, takenNames) {
  const base = plainName(title);
  if (!base) {
    return { reason: 'the title gives no usable file name (nothing a person wrote is left once dates and ids are taken out); pass --name' };
  }
  let chosen;
  try {
    chosen = freeName(base, { datedAt: date, status: DRAFT_STATUS }, takenNames);
  } catch {
    // freeName gives up after 1000 clashes; say so plainly instead of a stack trace.
    return { reason: `too many drafts are already named "${base}"; pass --name` };
  }
  const notes =
    chosen === base
      ? []
      : [
          `"${base}.md" is already in the Drafts folder, so this draft is "${chosen}.md". ` +
            'The Drafts page tells drafts apart by their title, not their file name: if both are the same article, ' +
            'upload only one; if they are different articles, give one a different title.',
        ];
  return { chosen, notes };
}

/**
 * The idea's tags split into what the site gets and what the vault keeps.
 * `site`: every tag that is not a `topic/` tag, exactly as written. `topics`:
 * the vault topics the convention's alias list gives for all of them.
 */
export function splitTags(ideaTags) {
  const site = ideaTags.filter((tag) => !tag.startsWith('topic/'));
  const keptOff = ideaTags.filter((tag) => tag.startsWith('topic/'));
  // Read every topic first, so the ones past the limit can be named, not lost silently.
  const { tags: allTopics, unmapped } = topicTagsOf(ideaTags, Infinity);
  const topics = allTopics.slice(0, MAX_TAGS.note);
  const dropped = allTopics.slice(MAX_TAGS.note);
  const notes = [];
  if (keptOff.length > 0) {
    notes.push(
      `${keptOff.join(', ')} kept off the draft's site tags, because a vault topic is never published ` +
        `(up to ${MAX_TAGS.note} of the ones on the topic list are in its ${DRAFT_TOPICS_PROPERTY} property); ` +
        'add a plain site tag to the idea, or on the Drafts page, if the site should have one'
    );
  }
  if (dropped.length > 0) {
    notes.push(
      `${dropped.join(', ')} left out of ${DRAFT_TOPICS_PROPERTY}: a note keeps at most ${MAX_TAGS.note} vault topics; ` +
        'add them by hand if they matter more than the first ones'
    );
  }
  if (unmapped.length > 0) {
    notes.push(
      `no vault topic for ${unmapped.join(', ')}: not on the topic list or its aliases (docs/standards/vault-convention.md, "Tags"); ` +
        (unmapped.some((tag) => tag.startsWith('topic/'))
          ? 'a plain site tag is still given to the site as written, but a topic/ tag stays off the site and is in no property, so add it by hand if it matters'
          : 'site tags are still given to the site as written')
    );
  }
  return { site, topics, notes };
}
