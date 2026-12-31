/** The list of generated notes (#2476, Part B, step one). Every note here is made up; nothing reads a real vault. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encodeReference, frontMatterOf } from '../../obsidian-plugin/src/vault-convention.js';
import { reasonOf, runInventory, summaryOf } from './inventory-vault.mjs';
import { STUB_WORDS } from './vault-inventory.mjs';

const NOW = new Date('2026-12-31T12:00:00.000Z');
const LONG = 'Example words about a made up topic. '.repeat(30);
let base;
let vault;
let out;

const put = (path, text) => {
  const full = join(vault, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
};
/** A reference exactly as the plugin writes one. */
const reference = (path, { title, body = LONG, status = 'drafting', container = 'content', id = `ref_${path}`, ...more }) => {
  const note = encodeReference({ id, title, body, status, source: { container }, href: '/x', ...more });
  put(path, `${frontMatterOf(note.properties)}${note.body}`);
};
const note = (path, properties, body = LONG) => put(path, `${frontMatterOf(properties)}${body}`);
const run = () => runInventory({ vault, out, now: NOW });
const suggestions = ({ manifest }) =>
  Object.fromEntries(manifest.entries.map(({ path, suggested, reason, mergeInto }) => [path, [suggested, reason, mergeInto]]));

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'inventory-2476-'));
  vault = join(base, 'vault');
  out = join(base, 'lists');
  mkdirSync(vault);
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

describe('the suggested category', () => {
  it('reads each kind of generated note as the owner ruled', () => {
    reference('Reference/Site content/Stub.md', { title: 'Example stub', body: 'One line that points at the site.' });
    reference('Reference/Site content/Guide.md', { title: 'Example guide' });
    reference('Reference/Site content/Live.md', { title: 'Example live piece', status: 'published' });
    reference('Reference/Site content/Feed.md', { title: 'Example feed item', status: 'ingested' });
    reference('Reference/Site content/News.md', { title: 'Example service is now generally available' });
    reference('Reference/Site content/Data.md', { title: 'Example data', body: '{"a": 1}' });
    reference('Reference/Social posts/Post.md', { title: 'Example post', container: 'social_posts' });
    reference('Reference/Transcripts/Talk.md', { title: 'Example talk', container: 'podcast_transcripts' });
    expect(suggestions(run())).toEqual({
      'Reference/Site content/Data.md': ['reference-only', 'data', null],
      'Reference/Site content/Feed.md': ['reference-only', 'imported', null],
      'Reference/Site content/Guide.md': ['rewrite', 'full', null],
      'Reference/Site content/Live.md': ['reference-only', 'published', null],
      'Reference/Site content/News.md': ['reference-only', 'news', null],
      'Reference/Site content/Stub.md': ['retire', 'stub', null],
      'Reference/Social posts/Post.md': ['voice-sample', 'your-post', null],
      'Reference/Transcripts/Talk.md': ['reference-only', 'recording', null],
    });
  });

  it('keeps one of several copies: the draft first, then the newer folder', () => {
    reference('Reference/Site content/Item.md', { title: 'Example item', id: 'ref_same' });
    note('HCW/Site/Item--ref_same.md', { title: 'Example item, older title', hcw_id: 'ref_same', hcw_type: 'reference' }, `${LONG}${LONG}`);
    note('HCW/Notes/Piece--1.md', { title: 'Example  Piece!', hcw_id: 'n1' });
    note('Drafts/Example piece.md', { title: 'Example piece', hcw_id: 'd1' });
    expect(suggestions(run())).toEqual({
      'HCW/Notes/Piece--1.md': ['merge', 'same-title', 'Drafts/Example piece.md'],
      'HCW/Site/Item--ref_same.md': ['merge', 'same-item', 'Reference/Site content/Item.md'],
      'Reference/Site content/Item.md': ['rewrite', 'full', null],
    });
  });

  it('never merges a full note into a stub, and counts only a note\'s own words', () => {
    reference('Reference/Site content/Item.md', { title: 'Example item', id: 'ref_same', body: 'word '.repeat(STUB_WORDS) });
    note('HCW/Site/Item--ref_same.md', { title: 'Example item', hcw_id: 'ref_same' });
    const found = run();
    expect(suggestions(found)).toEqual({
      'HCW/Site/Item--ref_same.md': ['rewrite', 'full', null],
      'Reference/Site content/Item.md': ['retire', 'stub', null],
    });
    expect(found.manifest.entries[1].words).toBe(STUB_WORDS);
  });
});

describe('what stays private', () => {
  it('counts outreach notes without naming them, and never opens another folder', () => {
    reference('Reference/Site content/Guide.md', { title: 'Example guide' });
    note('HCW/Notes/Letter--1.md', { title: 'Example letter', type: 'outreach' });
    note('HCW/Notes/Other--2.md', { title: 'Example secret', tags: ['private'] });
    note('Outreach/Example company.md', { title: 'Example company' });
    note('Ideas/Example idea.md', { title: 'Example idea' });
    const result = run();
    expect(result.manifest.leftOutAsPrivate).toBe(2);
    expect(result.manifest.entries.map((entry) => entry.path)).toEqual(['Reference/Site content/Guide.md']);
    for (const file of result.files) expect(readFileSync(file, 'utf8')).not.toMatch(/letter|secret|company|idea/i);
  });

  it.each([
    ['one tag as text', '---\ntags: outreach\n---\n'],
    ['tags as text with commas', '---\ntags: a, outreach\n---\n'],
    ['tags in brackets under a capital letter', '---\nTags: [private]\n---\n'],
    ['a list of tags', '---\ntags:\n  - a\n  - "#private"\n---\n'],
    ['the property tag', '---\ntag: private\n---\n'],
    ['a nested tag', '---\ntags:\n  - work/outreach\n---\n'],
    ['private: true', '---\nprivate: true\n---\n'],
    ['private with no value', '---\nprivate:\n---\n'],
    ['a category', '---\ncategory: Outreach\n---\n'],
    ['a value on the next line', '---\ntype: >\n  outreach\n---\n'],
    ['Windows line ends and a byte order mark', '\uFEFF---\r\ntype: Private\r\n---\r\n'],
    ['properties that are never closed', '---\ntitle: Zebrafinch\n'],
    ['a tag in the text', 'Some words #private here.\n'],
    ['a nested tag in the text', '#work/outreach\n'],
  ])('leaves out a note with %s', (_what, head) => {
    reference('Reference/Site content/Guide.md', { title: 'Example guide' });
    put('HCW/Notes/Zebrafinch.md', `${head}${LONG}`);
    const { manifest, files } = run();
    expect(manifest).toMatchObject({ leftOutAsPrivate: 1, leftOutUnread: 0 });
    for (const file of files) expect(readFileSync(file, 'utf8')).not.toMatch(/zebrafinch/i);
  });

  it.each(['Outreach', 'Private', 'private-letters', '2026 Outreach'])('leaves out a note in a folder named %s', (folder) => {
    reference('Reference/Site content/Guide.md', { title: 'Example guide' });
    note(`HCW/Notes/${folder}/Zebrafinch.md`, { title: 'Zebrafinch' });
    expect(run().manifest).toMatchObject({ leftOutAsPrivate: 1, entries: [{ title: 'Example guide' }] });
  });

  it('still lists a note that is only about something with the word in its name', () => {
    put('HCW/Notes/A.md', `---\ntitle: Azure Private Link\nprivate: false\ntags: [topic/networking]\n---\nA private endpoint, #PrivateLink, page.md#private.\n${LONG}`);
    expect(run().manifest).toMatchObject({ leftOutAsPrivate: 0, entries: [{ title: 'Azure Private Link' }] });
  });

  it('names no private draft as the place a copy goes to', () => {
    note('HCW/Notes/Piece.md', { title: 'Example piece' });
    put('Drafts/Example piece.md', `---\ntitle: Example piece\nprivate: true\n---\n${LONG}`);
    expect(suggestions(run())).toEqual({ 'HCW/Notes/Piece.md': ['rewrite', 'full', null] });
  });

  it('counts a file too large to check, and does not name it', () => {
    reference('Reference/Site content/Guide.md', { title: 'Example guide' });
    put('HCW/Notes/Zebrafinch.md', 'x'.repeat(1024 * 1024 + 1));
    const result = run();
    expect(result.manifest).toMatchObject({ leftOutAsPrivate: 0, leftOutUnread: 1 });
    for (const text of [summaryOf(result), ...result.files.map((file) => readFileSync(file, 'utf8'))]) expect(text).not.toMatch(/zebrafinch/i);
  });

  it('says why it stopped without the text of a system error or of the command line', () => {
    expect(reasonOf(Object.assign(new Error("EPERM: open 'C:\\Zebrafinch.md'"), { code: 'EPERM' }))).toBe('something could not be read or written (EPERM)');
    expect(reasonOf(Object.assign(new Error("Unexpected argument 'Zebrafinch'"), { code: 'ERR_PARSE_ARGS_UNEXPECTED_POSITIONAL' }))).not.toMatch(/zebrafinch/i);
    expect(reasonOf(new Error('Zebrafinch'))).not.toMatch(/zebrafinch/i);
  });

  it('shows counts in the terminal, never a title or a path of a note', () => {
    reference('Reference/Site content/Guide.md', { title: 'Zebrafinch guide' });
    const shown = summaryOf(run());
    expect(shown).toContain('1  Rewrite');
    expect(shown).not.toMatch(/zebrafinch|Guide\.md/i);
  });
});

describe('what it writes', () => {
  it('changes nothing in the vault, and starts the manifest the later steps fill in', () => {
    reference('Reference/Site content/Guide.md', { title: 'Example guide' });
    const file = join(vault, 'Reference/Site content/Guide.md');
    const asItStands = () => [readFileSync(file, 'utf8'), readdirSync(vault, { recursive: true })];
    const before = asItStands();
    const { files } = run();
    expect(asItStands()).toEqual(before);
    expect(readdirSync(out).sort()).toEqual(['categories-2026-12-31.md', 'manifest-2026-12-31.json']);
    expect(JSON.parse(readFileSync(files[0], 'utf8')).entries[0]).toMatchObject({ approved: null, state: 'not-started', updatedPath: null });
    expect(readFileSync(files[1], 'utf8')).toContain('- Example guide');
  });

  it('never writes over a manifest', () => {
    reference('Reference/Site content/Guide.md', { title: 'Example guide' });
    const { files } = run();
    writeFileSync(files[0], 'kept');
    expect(run).toThrow('not written over');
    expect(readFileSync(files[0], 'utf8')).toBe('kept');
  });

  it('refuses a folder inside any git repository or the vault', () => {
    reference('Reference/Site content/Guide.md', { title: 'Example guide' });
    const repo = join(base, 'repo');
    mkdirSync(repo);
    expect(() => runInventory({ vault, out: join(repo, 'docs'), repoRoot: repo })).toThrow('public');
    // Any other repository too, and a worktree, whose .git is a file.
    for (const [name, make] of [['other', (git) => mkdirSync(git)], ['worktree', (git) => writeFileSync(git, 'gitdir: x')]]) {
      mkdirSync(join(base, name));
      make(join(base, name, '.git'));
      expect(() => runInventory({ vault, out: join(base, name, 'a/b') })).toThrow('git repository');
      expect(readdirSync(join(base, name))).toEqual(['.git']);
    }
    expect(() => runInventory({ vault, out: join(vault, 'lists') })).toThrow('inside the vault');
    expect(readdirSync(repo)).toEqual([]);
  });

  it('says so when the folder is not the vault', () => {
    expect(run).toThrow('no generated notes');
    const script = join(dirname(fileURLToPath(import.meta.url)), 'inventory-vault.mjs');
    const env = { ...process.env, HCW_VAULT: '' };
    expect(() => execFileSync(process.execPath, [script], { env, stdio: 'pipe' })).toThrow(expect.objectContaining({ status: 2 }));
  });
});
