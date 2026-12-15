/**
 * The draft that scripts/ideas/promote-idea.mjs writes (into the owner's private
 * vault, then uploaded on Admin > Drafts) is read by the server's markdown
 * reader (repo-draft.js, and drafts-markdown.js, which the upload route uses),
 * and the limits the idea-note format states are the reader's own.
 *
 * Nothing here writes a file, and in particular nothing writes into
 * docs/content: the draft stays text in memory.
 *
 * WHY THIS LIVES IN functions/. The promote script is dependency-free and
 * lives in scripts/; the import pulls in the Cosmos client, which only this
 * package installs. A test here can hold the two to each other, and fails when
 * either side moves: a title limit changed in repo-draft.js, a content type
 * added to the publisher, a draft path rule tightened. CI's `functions` row
 * watches scripts/ideas/idea-notes.mjs for exactly that reason.
 */
import { describe, it, expect } from 'vitest';
import {
  IDEA_TYPES,
  LIMITS,
  checkNote,
  planPromotion,
} from '../../../../scripts/ideas/idea-notes.mjs';
import {
  MAX_SUBTITLE_CHARS,
  MAX_TAG_CHARS,
  MAX_TAGS,
  MAX_TITLE_CHARS,
  checkRepoDraftPath,
  parseRepoDraft,
} from './repo-draft.js';
import { parseMarkdownDraft } from './drafts-markdown.js';
import { SUPPORTED_PUBLISH_TARGETS } from './publish-targets.js';

const WHEN = () => new Date('2026-10-24T12:00:00Z');

const promote = (properties, body, name = 'An idea.md', options = {}) => {
  const text = `---\n${properties.join('\n')}\n---\n${body}`;
  const { issues, note } = checkNote(name, text);
  expect(issues).toEqual([]);
  const plan = planPromotion(note, { now: WHEN, ...options });
  expect(plan.ok).toBe(true);
  return plan;
};

const BASE = ['type: blog', 'theme: landing-zones', 'format: how-to', 'status: outlined'];

describe('what promote-idea writes is a draft the import accepts', () => {
  it('reads back every field a full note carried', () => {
    const plan = promote(
      [
        ...BASE,
        'title: Landing zones for small teams',
        'subtitle: What to build first, and what to leave out.',
        'tags:',
        '  - azure',
        '  - terraform',
        'reading: 12',
        'part: 1 of 2',
        'date: 2026-10-01',
      ],
      'Intro paragraph.\n\n## First step\n\nDo it.\n'
    );
    const parsed = parseRepoDraft(plan.text);
    expect(parsed.ok).toBe(true);
    expect(parsed.draft).toMatchObject({
      title: 'Landing zones for small teams',
      subtitle: 'What to build first, and what to leave out.',
      date: '2026-10-01',
      track: 'how-to',
      part: '1 of 2',
      tags: ['azure', 'terraform'],
      reading: 12,
    });
    expect(parsed.warnings ?? parsed.draft.warnings ?? []).toEqual([]);
  });

  it('is accepted by the Admin Drafts upload reader, with the same fields the repository reader gives', () => {
    const plan = promote(
      [...BASE, 'title: Landing zones for small teams', 'tags: [azure, terraform]', 'reading: 12', 'part: 1 of 2'],
      'Intro paragraph.\n\n## First step\n\nDo it.\n'
    );
    const uploaded = parseMarkdownDraft(plan.text);
    expect(uploaded.ok).toBe(true);
    expect(uploaded.fields).toMatchObject({
      title: 'Landing zones for small teams',
      track: 'how-to',
      part: '1 of 2',
      tags: ['azure', 'terraform'],
      reading: 12,
    });
    expect(uploaded.warnings).toEqual([]);
    const { draft } = parseRepoDraft(plan.text);
    expect(uploaded.fields.body).toBe(draft.body);
  });

  it('reads back a title the reader could misread: a colon, a hash, a leading quote', () => {
    // [how the title is written in the note, the title it means]
    for (const [written, title] of [
      ['Landing zones: why not?', 'Landing zones: why not?'],
      ['"Cost # not a comment"', 'Cost # not a comment'],
      ['\'"Quoted" at the start\'', '"Quoted" at the start'],
      ["Don't trust the default", "Don't trust the default"],
      ['Ends with a quote"', 'Ends with a quote"'],
    ]) {
      const plan = promote([...BASE, `title: ${written}`], 'Body.\n');
      expect(parseRepoDraft(plan.text).draft.title).toBe(title);
    }
  });

  it('takes the track from the format, and fills the date when the note has none', () => {
    const plan = promote(
      ['type: blog', 'theme: t', 'format: build-log', 'status: outlined'],
      'Body.\n'
    );
    const { draft } = parseRepoDraft(plan.text);
    expect(draft.track).toBe('build-log');
    expect(draft.date).toBe('2026-10-24');
  });

  it('keeps the whole note body as the article', () => {
    const body = '# Heading\n\nA paragraph with a [link](https://example.com).\n\n```bash\nif [[ -f x ]]; then echo ok; fi\n```\n';
    const plan = promote(BASE, body);
    expect(plan.text.endsWith(`${body.trimEnd()}\n`)).toBe(true);
  });
});

describe('the format states the import’s own limits', () => {
  it('matches the title, subtitle and tag limits in repo-draft.js', () => {
    expect(LIMITS.title).toBe(MAX_TITLE_CHARS);
    expect(LIMITS.subtitle).toBe(MAX_SUBTITLE_CHARS);
    expect(LIMITS.tags).toBe(MAX_TAGS);
    expect(LIMITS.tag).toBe(MAX_TAG_CHARS);
  });

  it('offers the content types the publisher supports, and no others', () => {
    expect([...IDEA_TYPES].sort()).toEqual([...SUPPORTED_PUBLISH_TARGETS].sort());
  });

  it('names the draft by its plain title; the upload never sees the file name', () => {
    // The upload sends only { markdown, origin } (frontend useMarkdownDrafts.js),
    // so the old repository import's blog- path rule (checkRepoDraftPath) no
    // longer applies to a promoted draft, and the plain name is not a path it takes.
    const plan = promote([...BASE, 'title: Landing zones for small teams'], 'Body.\n');
    expect(plan.fileName).toBe('Landing zones for small teams.md');
    expect(checkRepoDraftPath(`docs/content/${plan.fileName}`).ok).toBe(false);
    expect(parseMarkdownDraft(plan.text).ok).toBe(true);
  });
});

describe('the vault-only properties never reach the site (vault convention, #2177)', () => {
  const FIELDS = ['title', 'subtitle', 'date', 'track', 'part', 'tags', 'reading', 'body'];

  it('the upload reads its seven properties and the body, and ignores slug, theme, status and vault_topics', () => {
    const plan = promote(
      [...BASE, 'title: An example draft', 'tags:', '  - topic/finops', '  - azure', '  - example-tag'],
      'Body.\n'
    );
    expect(plan.text).toContain('\nslug: an-example-draft\n');
    expect(plan.text).toContain('\nstatus: drafted\n');
    expect(plan.text).toContain('\nvault_topics: [topic/finops, topic/azure]\n');
    const uploaded = parseMarkdownDraft(plan.text);
    expect(uploaded.ok).toBe(true);
    expect(Object.keys(uploaded.fields).sort()).toEqual([...FIELDS].sort());
    expect(uploaded.warnings).toEqual([]);
    expect(uploaded.fields.title).toBe('An example draft');
  });

  it('gives the site the site tags exactly as written, and no topic/ tag', () => {
    const plan = promote([...BASE, 'title: An example draft', 'tags: [topic/finops, terraform, azure, topic/data]'], 'Body.\n');
    const { fields } = parseMarkdownDraft(plan.text);
    expect(fields.tags).toEqual(['terraform', 'azure']);
    expect(fields.tags.some((tag) => tag.startsWith('topic/'))).toBe(false);
    expect(parseRepoDraft(plan.text).draft.tags).toEqual(['terraform', 'azure']);
  });

  it('an idea with only vault topics gives the site no tags at all', () => {
    const plan = promote([...BASE, 'title: An example draft', 'tags: [topic/finops]'], 'Body.\n');
    expect(parseMarkdownDraft(plan.text).fields.tags).toEqual([]);
  });
});
