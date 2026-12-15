/**
 * The idea scripts follow the vault convention (docs/standards/vault-convention.md,
 * #2177): a promoted draft is named by its plain title, a clash is settled by
 * the convention's rule, the draft's site tags reach the site exactly as
 * written, a vault topic never lands in them, and the checker warns (never
 * fails, never renames) on names and tags the convention would not use.
 *
 * Every note and title here is made up. Nothing reads a real vault.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkNote, planPromotion } from './idea-notes.mjs';
import { DRAFT_TOPICS_PROPERTY, TOPIC_TAGS } from '../../obsidian-plugin/src/vault-convention.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const SAMPLES = join(HERE, '..', '..', 'docs', 'standards', 'vault-samples');
const WHEN = () => new Date('2026-10-24T12:00:00Z');
const GOOD = ['type: blog', 'theme: example-theme', 'format: how-to', 'status: outlined'];
const text = (properties, body = 'An outline.\n') => `---\n${properties.join('\n')}\n---\n${body}`;

/** The normalised idea, from a note that has no errors. */
const idea = (properties = GOOD, name = 'An example idea.md') => {
  const { issues, note } = checkNote(name, text(properties));
  expect(issues).toEqual([]);
  return note;
};
const promote = (properties, options = {}) => {
  const plan = planPromotion(idea(properties), { now: WHEN, ...options });
  expect(plan.ok, JSON.stringify(plan.reasons)).toBe(true);
  return plan;
};
const withTitle = (title) => [...GOOD, `title: ${JSON.stringify(title)}`];
/** The draft's front-matter line for `key`, or undefined. */
const line = (plan, key) => plan.text.split('\n').find((entry) => entry.startsWith(`${key}:`));

describe('a promoted draft is named by its plain title', () => {
  it.each([
    ['a plain title keeps its words and capitals', 'Why a small Azure lab costs less', 'Why a small Azure lab costs less'],
    ['a blog- prefix is taken off', 'blog-Example notes on cost', 'Example notes on cost'],
    ['a date is taken off', 'Example notes on cost 2026-03-14', 'Example notes on cost'],
    ['a timestamp is taken off', 'Example call 2026-04-30 11-05-53', 'Example call'],
    ['a hash suffix is taken off', 'Why tags drift--ref_0123456789abcdef0123', 'Why tags drift'],
    ['an id is taken off', 'Example plan 00000000-0000-0000-0000-000000000001', 'Example plan'],
    ['all of them at once', 'blog-Example plan 2026-03-14--0123456789abcdef', 'Example plan'],
  ])('%s', (_label, title, name) => {
    const plan = promote(withTitle(title));
    expect(plan.fileName).toBe(`${name}.md`);
    // The full title is kept as written, in the title property.
    expect(line(plan, 'title')).toBe(`title: ${title}`);
  });

  it.each([
    ['a colon and a question mark', 'Landing zones: why not?', 'Landing zones - why not'],
    ['slashes, brackets and stars', 'Pick a path/folder [first] or *not*', 'Pick a path-folder first or not'],
    ['a trailing dot and spaces', 'Ends with a dot. ', 'Ends with a dot'],
    ['a Windows device name', 'CON', 'CON note'],
    ['a leading dot', '.hidden example', 'hidden example'],
  ])('makes a name Windows can keep: %s', (_label, title, name) => {
    expect(promote(withTitle(title)).fileName).toBe(`${name}.md`);
  });

  it('cuts a long title at a word, not in the middle of one', () => {
    const title = 'An example title that keeps going well past the length a person would want for a file name';
    const { name } = promote(withTitle(title));
    expect(Array.from(name).length).toBeLessThanOrEqual(70);
    expect(title.startsWith(name)).toBe(true);
    expect(title[name.length]).toBe(' ');
  });

  it('keeps the old short name as the slug property, never in the file name', () => {
    const plan = promote(withTitle('Landing zones: why not?'));
    expect(line(plan, 'slug')).toBe('slug: landing-zones-why-not');
    expect(plan.fileName.startsWith('blog-')).toBe(false);
    expect(line(plan, 'status')).toBe('status: drafted');
    expect(line(plan, 'theme')).toBe('theme: example-theme');
  });
});

describe('identical titles get the convention’s clash rule, never a hash', () => {
  const base = 'An example idea';
  const props = [...GOOD, 'date: 2026-03-14'];

  it('the day first, then the status, then a number', () => {
    expect(promote(props, { takenNames: [base] }).fileName).toBe(`${base} (14 Mar).md`);
    expect(promote(props, { takenNames: [base, `${base} (14 Mar)`] }).fileName).toBe(`${base} (drafted).md`);
    expect(promote(props, { takenNames: [base, `${base} (14 Mar)`, `${base} (drafted)`] }).fileName).toBe(`${base} (2).md`);
  });

  it('compares names without regard to case, as Windows and macOS do', () => {
    expect(promote(props, { takenNames: ['AN EXAMPLE IDEA'] }).fileName).toBe(`${base} (14 Mar).md`);
  });

  it('says what it did, and that the Drafts page goes by title', () => {
    const { notes } = promote(props, { takenNames: [base] });
    expect(notes[0]).toContain('is already in the Drafts folder');
    expect(notes[0]).toContain('by their title');
  });

  it('never changes a name the person chose: taken is a reason to stop', () => {
    const plan = planPromotion(idea(props), { name: 'My chosen name', takenNames: ['my chosen name'] });
    expect(plan.ok).toBe(false);
    expect(plan.reasons[0]).toContain('never overwrites');
  });
});

describe('site tags and vault topics stay apart', () => {
  it('gives the site exactly the tags the idea had, in the same order', () => {
    const plan = promote([...GOOD, 'tags: [terraform, azure, hybrid-cloud, example-tag]']);
    expect(line(plan, 'tags')).toBe('tags: [terraform, azure, hybrid-cloud, example-tag]');
  });

  it('never writes a topic/ tag into the draft’s tags, and keeps topics in their own property', () => {
    const plan = promote([...GOOD, 'tags:', '  - topic/finops', '  - azure', '  - topic/data']);
    expect(line(plan, 'tags')).toBe('tags: [azure]');
    expect(line(plan, DRAFT_TOPICS_PROPERTY)).toBe(`${DRAFT_TOPICS_PROPERTY}: [topic/finops, topic/azure, topic/data]`);
    expect(plan.notes.join('\n')).toContain('topic/finops, topic/data kept off the draft');
  });

  it('writes no tags line at all when every tag is a vault topic', () => {
    const plan = promote([...GOOD, 'tags: [topic/finops]']);
    expect(line(plan, 'tags')).toBeUndefined();
  });

  it('derives a topic only through the alias list, and reports the rest instead of guessing', () => {
    const plan = promote([...GOOD, 'tags: [kubernetes, aks, example-tag]']);
    expect(line(plan, DRAFT_TOPICS_PROPERTY)).toBe(`${DRAFT_TOPICS_PROPERTY}: [topic/kubernetes]`);
    expect(plan.notes.join('\n')).toContain('no vault topic for aks, example-tag');
    for (const topic of line(plan, DRAFT_TOPICS_PROPERTY).match(/topic\/[a-z-]+/g)) expect(TOPIC_TAGS).toContain(topic);
  });

  it('writes no topics property when nothing maps', () => {
    expect(line(promote([...GOOD, 'tags: [example-tag]']), DRAFT_TOPICS_PROPERTY)).toBeUndefined();
  });
});

describe('the checker warns on names and tags, and never fails a note for them', () => {
  it.each([
    ['a hash', 'Example idea--0123456789abcdef.md', 'hash or id'],
    ['an id', 'Example idea 00000000-0000-0000-0000-000000000001.md', 'hash or id'],
    ['a date', '2026-03-14 Example idea.md', 'holds a date'],
    ['the blog- prefix', 'blog-example-idea.md', 'starts with blog-'],
  ])('warns on a file name holding %s', (_label, name, words) => {
    const { issues, warnings, note } = checkNote(name, text(GOOD));
    expect(issues).toEqual([]);
    expect(note).not.toBeNull();
    expect(warnings.map((warning) => warning.message).join('\n')).toContain(words);
  });

  it('gives no warning for a plain name and controlled tags', () => {
    const { warnings } = checkNote('An example idea.md', text([...GOOD, 'tags: [topic/azure, finops]']));
    expect(warnings).toEqual([]);
  });

  it('warns on a tag off the topic list and its aliases, with the tags line', () => {
    const { issues, warnings } = checkNote('An example idea.md', text([...GOOD, 'tags: [topic/example, example-tag, azure]']));
    expect(issues).toEqual([]);
    expect(warnings).toEqual([
      expect.objectContaining({ line: 6, message: expect.stringContaining('"topic/example" is not on the vault\'s topic list') }),
      expect.objectContaining({ line: 6, message: expect.stringContaining('"example-tag" is not a vault topic or one of its aliases') }),
    ]);
  });

  it('warns on more than five vault topics', () => {
    const tags = 'tags: [topic/azure, topic/aws, topic/gcp, topic/ai, topic/data, topic/docker]';
    const { warnings } = checkNote('An example idea.md', text([...GOOD, tags]));
    expect(warnings.map((warning) => warning.message).join('\n')).toContain('6 vault topics');
  });

  it('still refuses a tag that is neither shape', () => {
    const { issues } = checkNote('An example idea.md', text([...GOOD, 'tags: [Topic/Azure]']));
    expect(issues[0].message).toContain('or a topic tag such as topic/azure');
  });

  describe('run for real', () => {
    let dir;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'hcw-idea-warn-'));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('prints warnings, exits 0, and renames nothing', () => {
      const path = join(dir, 'blog-example-idea 2026-03-14.md');
      writeFileSync(path, text([...GOOD, 'tags: [example-tag]']));
      const stdout = execFileSync(process.execPath, [join(HERE, 'check-idea-notes.mjs'), dir], { encoding: 'utf8' });
      expect(stdout).toContain('blog-example-idea 2026-03-14.md\n  warning: file name:');
      expect(stdout).toContain('warning: line 6: tag "example-tag"');
      expect(stdout).toContain('1 notes checked, all fine.');
      expect(stdout).toContain('1 notes with warnings');
      expect(readFileSync(path, 'utf8')).toBe(text([...GOOD, 'tags: [example-tag]']));
    });
  });
});

describe('the sample notes on the convention page match what the scripts do', () => {
  const sample = (name) => readFileSync(join(SAMPLES, name), 'utf8');

  it('the idea sample passes the checker with no warning, and promotes to the draft sample’s name', () => {
    const { issues, warnings, note } = checkNote('What a small lab teaches about cloud costs.md', sample('idea-note.md'));
    expect(issues).toEqual([]);
    expect(warnings).toEqual([]);
    const plan = planPromotion(note, { now: WHEN });
    expect(plan.ok).toBe(true);
    expect(sample('README.md')).toContain(`| \`draft-from-idea.md\` | \`Drafts/${plan.fileName}\` |`);
    // The draft sample is the script's own output for the idea sample, apart from its body.
    expect(sample('draft-from-idea.md').split('\n---\n')[0]).toBe(plan.text.split('\n---\n')[0]);
  });
});
