/**
 * Changelog entries as files (changelog.d/): the rules in lib/changelog-fragments.mjs, the command in
 * changelog-gather.mjs, and the step of the required policy check that runs it.
 *
 * Every repository here is a temporary one built by the test; the real changelog.d/ and CHANGELOG.md are
 * not read, so a pull request that only adds an entry does not need this file to run. For the same reason
 * the command is started as a program with --root, never imported: what it reads is then the temporary
 * repository's, and ci-filters.test.mjs has no read of this repository's own files to hold to a filter.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  SECTIONS,
  changelogEditProblems,
  countEntries,
  entryLines,
  fragmentProblems,
  gatherInto,
  isFragmentName,
  parseName,
  unreleasedPreview,
} from './lib/changelog-fragments.mjs';

const SCRIPT = path.join(import.meta.dirname, 'changelog-gather.mjs');

const CHANGELOG = [
  '# CHANGELOG',
  '',
  '## [Unreleased]',
  '',
  'Entries waiting to be gathered are in changelog.d/.',
  '',
  '### Added',
  '',
  '- **An older addition.** Its second sentence.',
  '  Its second line.',
  '',
  '### Fixed',
  '',
  '- **An older fix.**',
  '',
  '### Added',
  '',
  '- **A much older addition.**',
  '',
  '## Notes',
  '',
  'The end.',
  '',
].join('\n');

const entry = (title, more = '') => `- **${title}.** What changed, in plain words.\n${more}`;

describe('a fragment file name', () => {
  it('is a slug, a section and .md', () => {
    expect(parseName('fix-login-redirect.fixed.md')).toEqual({ slug: 'fix-login-redirect', section: 'fixed' });
    expect(parseName('2540-changelog-fragments.changed.md')).toEqual({ slug: '2540-changelog-fragments', section: 'changed' });
  });

  it.each(['Fix-Login.fixed.md', 'fix login.fixed.md', 'fixed.md', 'fix-login.fixed.txt', '-fix.fixed.md', 'a.b.fixed.md'])(
    'refuses %s',
    (name) => {
      expect(parseName(name)).toBeNull();
      expect(fragmentProblems(name, entry('A fix'))[0]).toMatch(/is not named <slug>\.<section>\.md/);
    }
  );

  it('refuses a section that is not one of the six, and names them', () => {
    expect(isFragmentName('fix-login.fix.md')).toBe(false);
    expect(fragmentProblems('fix-login.fix.md', entry('A fix'))).toEqual([
      'names the section "fix", which is not one of added, changed, deprecated, removed, fixed, security',
    ]);
  });

  it('takes each of the six sections', () => {
    for (const word of Object.keys(SECTIONS)) expect(fragmentProblems(`a-change.${word}.md`, entry('A change'))).toEqual([]);
  });
});

describe('a fragment body', () => {
  const problems = (text) => fragmentProblems('a-change.fixed.md', text);

  it('is one bullet with a bold lead, and its other lines start with two spaces', () => {
    expect(problems(entry('A fix', '  A second line.\n\n  A line after a blank one.\n'))).toEqual([]);
    expect(problems(entry('A fix').replace(/\n/g, '\r\n'))).toEqual([]);
  });

  it.each(['', '\n\n', '   \n'])('refuses an empty file (%j)', (text) => {
    expect(problems(text)).toEqual(['is empty']);
  });

  it('refuses two entries in one file', () => {
    expect(problems(`${entry('One')}${entry('Two')}`)).toEqual(['line 2 starts a second entry; one file holds one entry']);
  });

  it('refuses a first line that is not a bullet with a bold lead', () => {
    expect(problems('A sentence with no bullet.\n')[0]).toMatch(/must start with "- \*\*"/);
    expect(problems('- A bullet with no bold lead.\n')[0]).toMatch(/must start with "- \*\*"/);
  });

  it('refuses a bold first sentence that is never closed, on one line or over several', () => {
    const unclosed = 'opens its bold first sentence with "**" and never closes it; end that sentence with "**"';
    expect(problems('- **a\n')).toEqual([unclosed]);
    expect(problems('- **A fix that runs on\n  to a second line.\n')).toEqual([unclosed]);
    expect(problems('- **A fix that runs on\n  to a second line.** More.\n')).toEqual([]);
  });

  it('refuses a line that is not part of the entry', () => {
    expect(problems(`${entry('A fix')}### Fixed\n`)).toEqual([
      'line 2 is not part of the entry: every line after the first starts with two spaces',
    ]);
  });

  it.each(['<<<<<<< HEAD', '=======', '>>>>>>> main', '||||||| base'])('refuses a merge conflict marker (%s)', (marker) => {
    expect(problems(`${entry('A fix')}${marker}\n  More.\n`)).toEqual([
      'has a merge conflict marker on line 2; resolve the conflict first',
    ]);
  });

  it('gives its lines to the changelog with no blank line at either end and no trailing spaces', () => {
    expect(entryLines('\n- **A fix.**  \r\n  More. \n\n\n')).toEqual(['- **A fix.**', '  More.']);
  });
});

describe('gathering', () => {
  const fragments = [
    { name: 'b-second.added.md', text: entry('B addition') },
    { name: 'a-first.added.md', text: entry('A addition', '  With a second line.\n') },
    { name: 'a-fix.fixed.md', text: entry('A fix') },
  ];

  it('puts each entry at the top of its section in the newest group, by file name', () => {
    expect(gatherInto(CHANGELOG, fragments).split('\n').slice(6, 19)).toEqual([
      '### Added',
      '',
      '- **A addition.** What changed, in plain words.',
      '  With a second line.',
      '- **B addition.** What changed, in plain words.',
      '- **An older addition.** Its second sentence.',
      '  Its second line.',
      '',
      '### Fixed',
      '',
      '- **A fix.** What changed, in plain words.',
      '- **An older fix.**',
      '',
    ]);
  });

  it('leaves everything outside those places as it was', () => {
    const out = gatherInto(CHANGELOG, fragments).split('\n');
    const added = new Set(fragments.flatMap((fragment) => entryLines(fragment.text)));
    expect(out.filter((line) => !added.has(line)).join('\n')).toBe(CHANGELOG);
  });

  it('gives the same text whatever order the files were read in', () => {
    expect(gatherInto(CHANGELOG, [...fragments].reverse())).toBe(gatherInto(CHANGELOG, fragments));
  });

  it('changes nothing when no entry is waiting, so a second run is safe', () => {
    expect(gatherInto(CHANGELOG, [])).toBe(CHANGELOG);
    const once = gatherInto(CHANGELOG, fragments);
    expect(gatherInto(once, [])).toBe(once);
  });

  it('adds a section the newest group does not have at the end of that group, in the fixed order', () => {
    const out = gatherInto(CHANGELOG, [
      { name: 'z.security.md', text: entry('A security fix') },
      { name: 'y.removed.md', text: entry('A removal') },
    ]).split('\n');
    expect(out.slice(11, 24)).toEqual([
      '### Fixed',
      '',
      '- **An older fix.**',
      '',
      '### Removed',
      '',
      '- **A removal.** What changed, in plain words.',
      '',
      '### Security',
      '',
      '- **A security fix.** What changed, in plain words.',
      '',
      '### Added',
    ]);
  });

  it('works on a changelog whose Unreleased part is the end of the file and has no sections yet', () => {
    const bare = '# CHANGELOG\n\n## [Unreleased]\n';
    expect(gatherInto(bare, [{ name: 'a.added.md', text: entry('First') }])).toBe(
      '# CHANGELOG\n\n## [Unreleased]\n\n### Added\n\n- **First.** What changed, in plain words.\n'
    );
  });

  it('fills a section that has a heading and nothing under it', () => {
    const empty = '## [Unreleased]\n\n### Added\n\n### Fixed\n\n- **Old.**\n';
    expect(gatherInto(empty, [{ name: 'a.added.md', text: entry('First') }])).toBe(
      '## [Unreleased]\n\n### Added\n\n- **First.** What changed, in plain words.\n\n### Fixed\n\n- **Old.**\n'
    );
  });

  it('says so when the changelog has no Unreleased heading', () => {
    expect(() => gatherInto('# CHANGELOG\n', fragments)).toThrow(/no "## \[Unreleased\]" heading/);
  });

  it('previews the newest group only, with the waiting entries in it', () => {
    const preview = unreleasedPreview(CHANGELOG, fragments);
    expect(preview.startsWith('## [Unreleased]\n')).toBe(true);
    expect(preview).toContain('- **A fix.** What changed');
    expect(preview).not.toContain('A much older addition');
    expect(preview.endsWith('- **An older fix.**\n')).toBe(true);
  });
});

describe('an edit to CHANGELOG.md in a pull request', () => {
  const deleted = [{ name: 'a-fix.fixed.md', text: entry('A fix') }];
  const judge = (headChangelog, gone = []) => changelogEditProblems({ baseChangelog: CHANGELOG, headChangelog, deleted: gone });

  it('counts entries by their top-level bullets, whichever of the three marks they use', () => {
    expect(countEntries(CHANGELOG)).toBe(3);
    expect(countEntries('- one\n* two\n+ three\n  - nested\n-not a bullet\n**bold**\n')).toBe(3);
  });

  it.each(['* ', '+ '])('refuses an entry typed with the "%s" mark too', (mark) => {
    const typed = CHANGELOG.replace('### Fixed\n\n', `### Fixed\n\n${mark}**Typed by hand.**\n`);
    expect(judge(typed)).toEqual([expect.stringMatching(/gained 1 entry by hand/)]);
  });

  it('passes when the file did not change, with or without a fragment deleted (a revert)', () => {
    expect(judge(CHANGELOG)).toEqual([]);
    expect(judge(CHANGELOG, deleted)).toEqual([]);
  });

  it('passes the gather: the fragments are gone and the file is exactly what the gather writes', () => {
    expect(judge(gatherInto(CHANGELOG, deleted), deleted)).toEqual([]);
  });

  it('refuses a gather with a hand edit beside it', () => {
    const edited = gatherInto(CHANGELOG, deleted).replace('An older fix', 'An older fix, reworded');
    expect(judge(edited, deleted)[0]).toMatch(/is not what `node scripts\/changelog-gather\.mjs --gather` writes/);
  });

  it('refuses a fragment deleted and a different entry typed in its place', () => {
    const swapped = CHANGELOG.replace('### Fixed\n\n', '### Fixed\n\n- **Typed by hand.**\n');
    expect(judge(swapped, deleted)).toHaveLength(1);
  });

  it('refuses an entry added by hand, and says where it goes instead', () => {
    const typed = CHANGELOG.replace('### Fixed\n\n', '### Fixed\n\n- **Typed by hand.**\n');
    expect(judge(typed)).toEqual([expect.stringMatching(/gained 1 entry by hand\. Take it out .* changelog\.d\/<slug>\.<section>\.md/)]);
  });

  it('passes a correction that adds no entry: a typo, a note, a removed line', () => {
    expect(judge(CHANGELOG.replace('An older fix', 'An older fix, corrected'))).toEqual([]);
    expect(judge(CHANGELOG.replace('The end.', 'The end.\n\nA note.'))).toEqual([]);
    expect(judge(CHANGELOG.replace('- **A much older addition.**\n', ''))).toEqual([]);
  });
});

describe('the command', () => {
  const roots = [];
  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  /** A repository with a changelog, a README in changelog.d/ and the given fragment files, committed on main. */
  function repo(fragments = {}) {
    const root = mkdtempSync(path.join(tmpdir(), 'hcw-changelog-'));
    roots.push(root);
    mkdirSync(path.join(root, 'changelog.d'));
    writeFileSync(path.join(root, 'CHANGELOG.md'), CHANGELOG);
    writeFileSync(path.join(root, 'changelog.d', 'README.md'), '# How to add an entry\n');
    for (const [name, text] of Object.entries(fragments)) writeFileSync(path.join(root, 'changelog.d', name), text);
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    git('init', '-q', '-b', 'main');
    git('config', 'user.name', 'Fixture');
    git('config', 'user.email', 'fixture@example.com');
    git('config', 'core.autocrlf', 'false');
    git('config', 'commit.gpgsign', 'false');
    const commit = (message) => {
      git('add', '-A');
      git('commit', '-q', '-m', message);
    };
    commit('base');
    git('checkout', '-q', '-b', 'work');
    return { root, git, commit, file: (...parts) => path.join(root, ...parts) };
  }

  const run = (root, ...args) => spawnSync(process.execPath, [SCRIPT, '--root', root, ...args], { encoding: 'utf8' });

  it('reads every file but the README, and reports a folder as a problem', () => {
    const { root, file } = repo({ 'a.added.md': entry('A') });
    mkdirSync(file('changelog.d', 'added'));
    const result = run(root, '--check');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Changelog entries: 1 thing(s) to fix.');
    expect(result.stderr).toContain('- changelog.d/added is a folder; entries are files directly in changelog.d/');
  });

  it('passes a repository that has no changelog.d/ folder yet', () => {
    const { root, file } = repo();
    rmSync(file('changelog.d'), { recursive: true });
    const result = run(root, '--check');
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('OK: 0 changelog entries are waiting');
  });

  it('--check passes well-formed entries and says how many are waiting', () => {
    const { root } = repo({ 'a.added.md': entry('A'), 'b.fixed.md': entry('B') });
    const result = run(root, '--check');
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('OK: 2 changelog entries are waiting in changelog.d/');
  });

  it('--check fails on a bad entry and names the file and the fix', () => {
    const { root } = repo({ 'a.fix.md': entry('A'), 'b.fixed.md': '' });
    const result = run(root, '--check');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('- changelog.d/a.fix.md names the section "fix"');
    expect(result.stderr).toContain('- changelog.d/b.fixed.md is empty');
    expect(result.stderr).toContain('How to add an entry: changelog.d/README.md');
  });

  it('--check --base passes a branch that adds an entry file and leaves CHANGELOG.md alone', () => {
    const { root, file, commit } = repo();
    writeFileSync(file('changelog.d', 'new.added.md'), entry('New'));
    commit('add an entry');
    expect(run(root, '--check', '--base', 'main').status).toBe(0);
  });

  it('--check --base fails a branch that types an entry into CHANGELOG.md', () => {
    const { root, file, commit } = repo();
    writeFileSync(file('CHANGELOG.md'), CHANGELOG.replace('### Fixed\n\n', '### Fixed\n\n- **Typed by hand.**\n'));
    commit('hand edit');
    const result = run(root, '--check', '--base', 'main');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('CHANGELOG.md gained 1 entry by hand');
  });

  it('--check --base passes the gather commit, also after main gained an entry the branch does not have', () => {
    const { root, git, file, commit } = repo({ 'a.added.md': entry('A'), 'b.fixed.md': entry('B') });
    expect(run(root, '--gather').status).toBe(0);
    commit('gather');
    expect(run(root, '--check', '--base', 'main').status).toBe(0);
    git('checkout', '-q', 'main');
    writeFileSync(file('changelog.d', 'later.added.md'), entry('Later'));
    commit('a later entry on main');
    git('checkout', '-q', 'work');
    expect(run(root, '--check', '--base', 'main').status).toBe(0);
  });

  it('--check --base fails a gather that was edited by hand afterwards', () => {
    const { root, file, commit } = repo({ 'a.added.md': entry('A') });
    run(root, '--gather');
    writeFileSync(file('CHANGELOG.md'), readFileSync(file('CHANGELOG.md'), 'utf8').replace('An older fix', 'Reworded'));
    commit('gather and reword');
    const result = run(root, '--check', '--base', 'main');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('is not what `node scripts/changelog-gather.mjs --gather` writes');
  });

  it('--check --base passes a revert that only deletes an entry file', () => {
    const { root, file, commit } = repo({ 'a.added.md': entry('A') });
    rmSync(file('changelog.d', 'a.added.md'));
    commit('revert');
    expect(run(root, '--check', '--base', 'main').status).toBe(0);
  });

  describe('on a pull request, where the event names a base older than the one the test merge was built on', () => {
    const TYPED_ON_MAIN = CHANGELOG.replace('### Fixed\n\n', '### Fixed\n\n- **Typed on main by another pull request.**\n');
    const TYPED_HERE = CHANGELOG.replace('### Added\n\n', '### Added\n\n- **Typed by this pull request.**\n');

    /**
     * main moves by one commit that types an entry (as pull requests did before the switch), after the
     * event's base was recorded; then HEAD is made what GitHub checks out: the branch merged into main.
     */
    function testMerge(change) {
      const made = repo();
      const { git, file, commit } = made;
      const eventBase = git('rev-parse', 'main').trim();
      change(file);
      commit('the pull request');
      git('checkout', '-q', 'main');
      writeFileSync(file('CHANGELOG.md'), TYPED_ON_MAIN);
      commit('another pull request, merged meanwhile');
      git('checkout', '-q', '--detach', 'main');
      git('merge', '-q', '--no-ff', '-m', 'Merge work into main', 'work');
      return { ...made, eventBase };
    }

    it('passes a pull request that only adds an entry file, which the event\'s base would fail', () => {
      const { root, eventBase } = testMerge((file) => writeFileSync(file('changelog.d', 'new.added.md'), entry('New')));
      const result = run(root, '--check', '--base', 'test-merge');
      expect(result.status, result.stderr).toBe(0);
      const stale = run(root, '--check', '--base', eventBase);
      expect(stale.status).toBe(1);
      expect(stale.stderr).toContain('CHANGELOG.md gained 1 entry by hand');
    });

    it('still fails the same pull request when it types an entry into CHANGELOG.md', () => {
      const { root } = testMerge((file) => {
        writeFileSync(file('changelog.d', 'new.added.md'), entry('New'));
        writeFileSync(file('CHANGELOG.md'), TYPED_HERE);
      });
      const result = run(root, '--check', '--base', 'test-merge');
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('CHANGELOG.md gained 1 entry by hand');
    });

    it('exits 2 when the checked-out commit is not a merge of two', () => {
      const { root } = repo();
      const result = run(root, '--check', '--base', 'test-merge');
      expect(result.status).toBe(2);
      expect(result.stderr).toContain("needs the checked-out commit to be GitHub's test merge");
      expect(result.stderr).toContain('this one has 0');
    });
  });

  it('--check --base exits 2, not 0, when the base cannot be read', () => {
    const { root } = repo();
    const result = run(root, '--check', '--base', 'no-such-ref');
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('A check that cannot be made has not passed');
  });

  it('--gather moves the entries, deletes their files, keeps the README, and a second run changes nothing', () => {
    const { root, git, file } = repo({ 'b.added.md': entry('B'), 'a.added.md': entry('A'), 'c.security.md': entry('C') });
    const first = run(root, '--gather');
    expect(first.status, first.stderr).toBe(0);
    expect(first.stdout).toContain('Gathered 3 entries into CHANGELOG.md and deleted their files');
    expect(readdirSync(file('changelog.d'))).toEqual(['README.md']);
    const text = readFileSync(file('CHANGELOG.md'), 'utf8');
    expect(text).toContain('### Added\n\n- **A.** What changed, in plain words.\n- **B.** What changed, in plain words.\n- **An older addition.**');
    expect(text).toContain('### Security\n\n- **C.** What changed, in plain words.\n\n### Added\n\n- **A much older addition.**');
    expect(git('status', '--porcelain').split('\n').filter(Boolean).map((line) => line.slice(3)).sort()).toEqual([
      'CHANGELOG.md',
      'changelog.d/a.added.md',
      'changelog.d/b.added.md',
      'changelog.d/c.security.md',
    ]);
    const second = run(root, '--gather');
    expect(second.status).toBe(0);
    expect(second.stdout).toContain('Nothing to gather');
    expect(readFileSync(file('CHANGELOG.md'), 'utf8')).toBe(text);
  });

  it('--gather refuses, and writes nothing, when an entry has a conflict marker', () => {
    const { root, file } = repo({ 'a.added.md': entry('A'), 'b.added.md': `${entry('B')}=======\n` });
    const result = run(root, '--gather');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('changelog.d/b.added.md has a merge conflict marker on line 2');
    expect(readFileSync(file('CHANGELOG.md'), 'utf8')).toBe(CHANGELOG);
    expect(existsSync(file('changelog.d', 'a.added.md'))).toBe(true);
  });

  it('--print shows the newest group with the entries in it and writes nothing', () => {
    const { root, git } = repo({ 'a.fixed.md': entry('A') });
    const result = run(root, '--print');
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('### Fixed\n\n- **A.** What changed, in plain words.\n- **An older fix.**');
    expect(git('status', '--porcelain')).toBe('');
  });

  it('takes one action at a time, and --base only with --check', () => {
    const { root } = repo();
    for (const args of [[], ['--check', '--gather'], ['--print', '--gather']]) {
      const result = run(root, ...args);
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('usage:');
    }
    const withBase = run(root, '--print', '--base', 'main');
    expect(withBase.status).toBe(2);
    expect(withBase.stderr).toContain('--base goes with --check');
  });
});

describe('where the check stands', () => {
  const policy = readFileSync(path.join(import.meta.dirname, '..', '.github', 'workflows', 'repository-policy.yml'), 'utf8');

  it('is a step of the required policy check, on every pull request, after Node.js is set up', () => {
    const step = policy.match(/- name: Changelog entries are files in changelog\.d\n((?: {8}.*\n)+)/);
    expect(step, 'the step is gone from repository-policy.yml').not.toBeNull();
    expect(step[1]).toContain("if: github.event_name == 'pull_request' || github.event_name == 'merge_group'\n");
    expect(step[1]).toContain("COMPARE_WITH: ${{ github.event.merge_group.base_sha || 'test-merge' }}\n");
    expect(step[1]).toContain('run: node scripts/changelog-gather.mjs --check --base "${COMPARE_WITH}"\n');
    expect(policy.indexOf('- name: Set up Node.js')).toBeLessThan(policy.indexOf('- name: Changelog entries are files in changelog.d'));
    expect(policy).toContain('fetch-depth: 0');
  });

  it('compares with the commit the test merge was built on, never the base the event names, in both steps that compare', () => {
    expect(policy).not.toContain('github.event.pull_request.base.sha');
    const todo = policy.match(/- name: TODO removals are recorded in the CHANGELOG\n((?: {8}.*\n)+)/);
    expect(todo, 'the step is gone from repository-policy.yml').not.toBeNull();
    expect(todo[1]).toContain("COMPARE_WITH: ${{ github.event.merge_group.base_sha || 'test-merge' }}\n");
    expect(todo[1]).toContain('run: node scripts/check-todo-changelog-movement.mjs --base "${COMPARE_WITH}"\n');
    // No `ref:` on the checkout: with one, HEAD would not be the test merge and test-merge would refuse.
    const checkout = policy.match(/- name: Checkout\n((?: {8}.*\n)+)/);
    expect(checkout[1]).not.toMatch(/^ {10}ref:/m);
  });
});
