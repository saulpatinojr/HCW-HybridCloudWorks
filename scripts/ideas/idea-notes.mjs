/**
 * idea-notes.mjs — the format of an idea note, the check that holds a folder of
 * them to it, and the one-way step that turns an outlined idea into a blog draft.
 *
 * WHAT THIS IS FOR. The owner keeps a second brain in Obsidian, outside this
 * repository: ideas for content, grouped by theme, each with a type, a format
 * and a status. The repository is public, so the notes never come here. What
 * does come here is this code, which reads a note that someone hands it and
 * never writes to the vault's notes. The one thing it produces is a draft
 * article, named by its plain title (`Landing zones for small teams.md`, no
 * `blog-` prefix, date or id), which promote-idea.mjs saves in the vault's own
 * Drafts folder (never in this repository) to be uploaded on Admin > Drafts.
 * How vault files are named and tagged is the vault convention,
 * docs/standards/vault-convention.md; this file uses its code and does not
 * restate its rules. The draft
 * is in the shape the server's markdown reader takes
 * (functions/src/lib/cms/repo-draft.js, parseRepoDraft), so a promoted idea is
 * a copy of the same words rather than a translation.
 *
 * THE FORMAT, in an Obsidian note's Properties (YAML between two `---` lines):
 *
 *   type     what it becomes: blog, framework, architecture or coder_corner
 *            (the content types the publisher supports; news comes from feeds)
 *   theme    the group it belongs to: lower-case words joined by hyphens
 *   format   how it is told: how-to, build-log, article, video, podcast, newsletter
 *   status   where it is: idea, outlined, drafted, published or parked
 *
 * and, all optional: title (the file name when absent), subtitle, tags,
 * reading (minutes), part ("1 of 2") and date (YYYY-MM-DD).
 *
 * WHY THE PROPERTIES ARE READ BY HAND. Obsidian writes lists in the block form
 * (`tags:` then `  - azure`), and the import's own reader takes only the inline
 * form (`tags: [azure]`). The reader here takes both, and nothing else it does
 * not need: no YAML library, so the scripts package gains no dependency. Keys
 * it does not know (`aliases`, `cssclasses`, whatever a plugin adds) are left
 * alone.
 *
 * WHAT PROMOTING REFUSES, and why. A note body becomes an article that will be
 * published. The check cannot know what is private, but it can refuse what
 * can only be private notes or only work in Obsidian: [[wikilinks]] and
 * ![[embeds]] to other notes, %% comments %%, and Dataview or Tasks query
 * blocks. Anything else in the body is carried over as written, so the draft
 * has to be read before it is uploaded; the runbook says so.
 *
 * Dependency-free on purpose (node: only, plus the vault convention's own
 * code, which is plain JavaScript that imports only its own sibling files): a functions
 * test imports this file to prove that what it writes passes the real import.
 */
import { BLOCKED_FENCES, DRAFT_STATUS, FORMAT_TO_TRACK, IDEA_FORMATS, IDEA_STATUSES, IDEA_TYPES, KNOWN_KEYS, MAX_NAME_CHARS, NEEDS_BODY } from './idea-rules.mjs';
import { isCalendarDate, parseNote } from './idea-front-matter.mjs';
import { oneOfValue, optionalOf, readingOf, subtitleOf, tagsOf, themeOf, titleOf } from './idea-fields.mjs';
import { nameWarnings, tagWarnings } from './idea-warnings.mjs';
import { DRAFT_TOPICS_PROPERTY, MAX_TAGS, freeName, nameProblems, plainName, topicTagsOf } from '../../obsidian-plugin/src/vault-convention.js';
// The parts below now live in their own files; they are exported from here too, so callers keep their imports.
export { IDEA_TYPES, IDEA_FORMATS, IDEA_STATUSES, FORMAT_TO_TRACK, LIMITS } from './idea-rules.mjs';
export { parseNote } from './idea-front-matter.mjs';

/**
 * Hold one note to the format.
 *
 * @param {string} name the file name, e.g. `landing zones for small teams.md`
 * @param {string} text the file's content
 * @returns {{ issues: Array<{ line: number | null, field: string | null, message: string }>,
 *   warnings: Array<{ line: number | null, field: string | null, message: string }>, note: object | null }}
 *   `note` is the normalised idea when there are no issues, and null otherwise.
 *   `warnings` are the vault convention's points about the file name and the
 *   tags (idea-warnings.mjs); they never stop a note being used.
 */
export function checkNote(name, text) {
  const parsed = parseNote(text);
  const issues = [];
  const add = (message, field = null, line = null) => issues.push({ line, field, message });
  const warnings = nameWarnings(name).map((message) => ({ line: null, field: null, message }));

  if (!parsed.fields) {
    add(
      parsed.unclosed
        ? 'the properties block opens with --- but never closes with ---'
        : 'the note has no properties: it must start with a --- line, then type, theme, format and status, then a closing --- line',
      null,
      1
    );
    return { issues, warnings, note: null };
  }
  for (const problem of parsed.problems) add(problem.message, problem.field, problem.line);

  for (const field of parsed.fields.values()) {
    const lower = field.key.toLowerCase();
    if (field.key !== lower && KNOWN_KEYS.includes(lower)) {
      add(`write "${field.key}" in lower case, as "${lower}"`, field.key, field.line);
    }
  }

  const ctx = { fields: parsed.fields, add };
  const type = oneOfValue(ctx, 'type', IDEA_TYPES);
  const format = oneOfValue(ctx, 'format', IDEA_FORMATS);
  const status = oneOfValue(ctx, 'status', IDEA_STATUSES);
  const theme = themeOf(ctx);
  const title = titleOf(ctx, name);
  const subtitle = subtitleOf(ctx);
  const tags = tagsOf(ctx);
  const tagLine = parsed.fields.get('tags')?.line ?? null;
  warnings.push(...tagWarnings(tags).map((message) => ({ line: tagLine, field: 'tags', message })));
  const reading = readingOf(ctx);
  const part = optionalOf(ctx, 'part', (value) => /^\d{1,2} of \d{1,2}$/.test(value), (value) => `part: "${value}" must be written like "1 of 2"`);
  const date = optionalOf(ctx, 'date', isCalendarDate, (value) => `date: "${value}" must be a real date written YYYY-MM-DD`);

  const body = parsed.body.replace(/^\n+/, '').trimEnd();
  if (status !== null && NEEDS_BODY.includes(status) && !body.trim()) {
    add(
      `status is "${status}" but nothing is written under the properties; add the outline, or set the status back to idea`,
      'status',
      parsed.fields.get('status').line
    );
  }

  if (issues.length > 0) return { issues, warnings, note: null };
  return {
    issues,
    warnings,
    note: {
      title,
      subtitle,
      type,
      theme,
      format,
      status,
      tags,
      reading,
      part: part || null,
      date: date || null,
      body,
      bodyLine: parsed.bodyLine,
    },
  };
}

/**
 * What in a note body can only be private notes or only work in Obsidian.
 * Fenced code is skipped (a shell example may hold `[[ -f x ]]`), and so is
 * inline code.
 *
 * @returns {Array<{ line: number, what: string }>}
 */
export function findObsidianOnly(body, bodyLine = 1) {
  const found = [];
  let fence = null;
  const lines = String(body ?? '').split('\n');
  lines.forEach((text, offset) => {
    const line = bodyLine + offset;
    const opening = /^\s*(`{3,}|~{3,})\s*([\w-]*)/.exec(text);
    if (opening) {
      if (fence === null) {
        fence = opening[1][0];
        if (BLOCKED_FENCES.includes(opening[2].toLowerCase())) {
          found.push({
            line,
            what: `a ${opening[2]} block, which only Obsidian can run`,
          });
        }
      } else if (opening[1][0] === fence && !opening[2]) {
        fence = null;
      }
      return;
    }
    if (fence !== null) return;
    const prose = text.replace(/`[^`]*`/g, '');
    if (prose.includes('[[')) {
      found.push({
        line,
        what: 'a [[wikilink]] or ![[embed]] to another note, which would show as plain brackets on the site',
      });
    }
    if (prose.includes('%%')) {
      found.push({ line, what: 'an Obsidian %% comment %%, which is a private note to yourself' });
    }
  });
  return found;
}

/** What makes a value unsafe to write unquoted: a leading YAML indicator, a closing quote, `: `, ` #` or a final colon. */
const NEEDS_QUOTES = [
  (text) => /^[\-?:,[\]{}#&*!|>'"%@`]/.test(text),
  (text) => /['"]$/.test(text),
  (text) => text.includes(': '),
  (text) => text.includes(' #'),
  (text) => text.endsWith(':'),
];

/**
 * A value for a front-matter line that the import's reader gives back as written,
 * or null when none exists. The reader (repo-draft.js `readScalar`) ends a quoted
 * value at the next quote of the same kind and cuts an unquoted one at ` #`.
 */
export function frontMatterValue(value) {
  const text = String(value);
  if (!NEEDS_QUOTES.some((needs) => needs(text))) return text;
  if (!text.includes('"')) return `"${text}"`;
  if (!text.includes("'")) return `'${text}'`;
  return null;
}


/**
 * `Landing zones: why not?` → `landing-zones-why-not`. This was the draft's
 * file name (after `blog-`); it is now only the draft's `slug` property, so
 * the draft can still be found by the short name it used to have. The site
 * does not read it: a first publish gives every page its own address.
 */
export function draftName(title) {
  return String(title)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_NAME_CHARS)
    .replace(/-+$/g, '');
}

/**
 * Turn an outlined idea into the text of a blog draft, or say why it cannot be.
 * Pure: it writes nothing.
 *
 * The file name is the plain title, by the vault convention's own code
 * (plainName): no `blog-` prefix, date, hash or id, and the person's own
 * capitals kept. When a file in Drafts already has that name (compared without
 * regard to case), the convention's clash rule picks the next one: the day,
 * then the status, then `(2)`. A name given with --name is used as given, or
 * refused; it is never changed.
 *
 * The draft's `tags` are site tags: the Drafts upload publishes them exactly
 * as written, so they are the idea's own tags minus any `topic/` tag, as
 * before this convention. Vault topics go in `vault_topics`, which the upload
 * never reads, and only through the convention's alias list; a tag with no
 * alias is reported in `notes`, never guessed.
 *
 * @param {object} note the `note` that checkNote returned
 * @param {{ name?: string, now?: () => Date, takenNames?: string[] }} [options]
 *   `name` replaces the file name taken from the title (a plain name, with or
 *   without `.md`). `takenNames` are the names (without `.md`) already in the
 *   vault's Drafts folder.
 * @returns {{ ok: true, name: string, fileName: string, text: string, notes: string[] } | { ok: false, reasons: string[] }}
 */
export function planPromotion(note, { name, now = () => new Date(), takenNames = [] } = {}) {
  const reasons = [...notPromotable(note)];
  const track = FORMAT_TO_TRACK[note.format];

  const title = frontMatterValue(note.title);
  if (title === null) reasons.push('the title holds both kinds of quote mark; reword it');
  const subtitle = note.subtitle ? frontMatterValue(note.subtitle) : '';
  if (subtitle === null) reasons.push('the subtitle holds both kinds of quote mark; reword it');

  const date = note.date ?? now().toISOString().slice(0, 10);
  const naming = chooseName(note, { name, date, takenNames });
  if (naming.reason) reasons.push(naming.reason);
  if (reasons.length > 0) return { ok: false, reasons };

  const tags = splitTags(note.tags);
  const notes = [...naming.notes, ...tags.notes];
  return {
    ok: true,
    name: naming.chosen,
    fileName: `${naming.chosen}.md`,
    text: draftText(note, { title, subtitle, track, date, tags }),
    notes,
  };
}

/** Why the note is not an outlined blog idea that can be published as written. */
function notPromotable(note) {
  const reasons = [];
  if (note.status !== 'outlined') {
    reasons.push(`status is "${note.status}"; only an outlined idea is promoted`);
  }
  if (note.type !== 'blog') {
    reasons.push(`type is "${note.type}"; only blog articles become drafts`);
  }
  if (!FORMAT_TO_TRACK[note.format]) {
    reasons.push(`format is "${note.format}"; a blog draft is a how-to or a build-log`);
  }
  for (const hit of findObsidianOnly(note.body, note.bodyLine)) {
    reasons.push(`line ${hit.line}: ${hit.what}; remove or rewrite it`);
  }
  return reasons;
}

/**
 * The draft's file name (without `.md`): `{ chosen, notes }`, or `{ reason }`
 * when there is none. A given name that is already taken is a reason, not a
 * clash to settle, because the person chose it.
 */
function chooseName(note, { name, date, takenNames }) {
  const taken = new Set(takenNames.map((taken) => String(taken).normalize('NFC').toLowerCase()));
  if (name !== undefined) {
    const given = String(name).replace(/\.md$/i, '').trim();
    const problems = nameProblems(given);
    if (problems.length > 0) return { reason: `--name "${name}": ${problems.join('; ')}` };
    if (taken.has(given.normalize('NFC').toLowerCase())) {
      return { reason: `"${given}.md" is already in the Drafts folder, and this script never overwrites; pick another --name` };
    }
    return { chosen: given, notes: [] };
  }
  const base = plainName(note.title);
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
  if (chosen === base) return { chosen, notes: [] };
  return {
    chosen,
    notes: [
      `"${base}.md" is already in the Drafts folder, so this draft is "${chosen}.md". ` +
        'The Drafts page tells drafts apart by their title, not their file name: if both are the same article, ' +
        'upload only one; if they are different articles, give one a different title.',
    ],
  };
}

/**
 * The idea's tags split into what the site gets and what the vault keeps.
 * `site`: every tag that is not a `topic/` tag, exactly as written. `topics`:
 * the vault topics the convention's alias list gives for all of them.
 */
function splitTags(ideaTags) {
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
        'site tags are still given to the site as written'
    );
  }
  return { site, topics, notes };
}

/**
 * The draft: its front matter, then the note's body. The first seven keys are
 * the ones the Drafts upload reads (repo-draft.js parseRepoDraft); the rest
 * are for the vault only, and the upload ignores them.
 */
function draftText(note, { title, subtitle, track, date, tags }) {
  const lines = ['---', `title: ${title}`];
  if (note.subtitle) lines.push(`subtitle: ${subtitle}`);
  lines.push(`date: ${date}`);
  lines.push(`track: ${track}`);
  if (note.part) lines.push(`part: ${note.part}`);
  if (tags.site.length > 0) lines.push(`tags: [${tags.site.join(', ')}]`);
  if (note.reading) lines.push(`reading: ${note.reading}`);
  const slug = draftName(note.title);
  if (slug) lines.push(`slug: ${slug}`);
  lines.push(`theme: ${note.theme}`);
  lines.push(`status: ${DRAFT_STATUS}`);
  if (tags.topics.length > 0) lines.push(`${DRAFT_TOPICS_PROPERTY}: [${tags.topics.join(', ')}]`);
  lines.push('---', '', note.body, '');
  return lines.join('\n');
}
