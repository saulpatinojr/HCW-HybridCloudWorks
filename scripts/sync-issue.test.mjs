/**
 * scripts/sync-issue.mjs: one issue kept in step with what a check found.
 *
 * The weekly drill check and the weekly catalogue check each carried their
 * own block of shell for this until they moved into checks-weekly.yml. The
 * cases here are the ones those two blocks were tested or written for: the
 * drill's (#1681: found by label plus exact title, a comment each week, a
 * close on `main` only) and the catalogue's (#818: found by its own label,
 * its text replaced, a comment and a close once nothing is due).
 *
 * `gh` is never started, and no file is read. Each test hands the script a
 * stand-in that records the arguments of every call and answers the list
 * read (`gh api`) with what the test set, so the test reads exactly what would have been
 * asked of GitHub.
 */
import { describe, expect, it, vi } from 'vitest';
import { LIST_LIMIT, UsageError, findIssue, listRoute, main, parseArgs, syncIssue } from './sync-issue.mjs';

const REPO = 'example-owner/example-repo';
const TITLE = 'Example check: something needs doing';
// The REST route that lists a repository's issues. `gh issue list --label` is not used: it asks GitHub's search.
const LIST = ['api', 'repos/example-owner/example-repo/issues?labels=Platform&state=open&per_page=100'];
// The script hands this path to gh and never opens it, so it need not exist.
const BODY = 'report/body.md';

/** A stand-in for `gh`: records every call; the list read (`gh api`) answers `issues`, `issue create` answers a link. `failOn` is 'api' or an `issue` verb. */
function fakeGh(issues = [], { failOn = null } = {}) {
  const calls = [];
  const gh = (args) => {
    calls.push(args);
    if (failOn && (args[0] === failOn || args[1] === failOn)) return { status: 1, stdout: '', stderr: 'HTTP 502: Bad Gateway\nmore detail' };
    if (args[0] === 'api') return { status: 0, stdout: JSON.stringify(issues) };
    if (args[1] === 'create') return { status: 0, stdout: 'https://github.com/example-owner/example-repo/issues/99\n' };
    return { status: 0, stdout: '' };
  };
  return { gh, calls, writes: () => calls.filter((args) => args[0] !== 'api') };
}

const options = (extra) => parseArgs(['--repo', REPO, '--label', 'Platform', '--title', TITLE, ...extra], {});
const OPEN = ['--state', 'open', '--body-file', BODY];
const CLOSED = ['--state', 'closed', '--close-comment', 'All clear again: run 1.'];

describe('sync-issue: finding the issue', () => {
  it('reads the open issues with the label from the REST route, which does not go through search', () => {
    const fake = fakeGh();
    syncIssue(options(OPEN), { gh: fake.gh });
    expect(fake.calls[0]).toEqual(LIST);
    expect(listRoute(REPO, 'Platform')).toBe(LIST[1]);
    expect(LIST_LIMIT).toBe(100);
    // Neither of the two ways that ask GitHub's search: `gh issue list` and `--search`.
    expect(fake.calls.some((args) => args[1] === 'list')).toBe(false);
    expect(fake.calls.flat()).not.toContain('--search');
  });

  it('writes a label with a space or a sign in it so the route still means that label', () => {
    expect(listRoute(REPO, 'needs triage & care')).toBe('repos/example-owner/example-repo/issues?labels=needs%20triage%20%26%20care&state=open&per_page=100');
  });

  it('leaves out pull requests, which that route lists beside issues', () => {
    const fake = fakeGh([
      { number: 40, title: TITLE, pull_request: { url: 'https://example.invalid/pulls/40' } },
      { number: 12, title: TITLE },
    ]);
    expect(findIssue(fake.gh, options(OPEN))).toBe(12);
    expect(findIssue(fake.gh, options([...OPEN, '--match', 'label']))).toBe(12);
  });

  it('two or more open under the exact title: the newest, which the route lists first, is the one kept in step', () => {
    const fake = fakeGh([
      { number: 31, title: TITLE },
      { number: 12, title: TITLE },
    ]);
    syncIssue(options(OPEN), { gh: fake.gh });
    expect(fake.writes()).toEqual([['issue', 'comment', '31', '--repo', REPO, '--body-file', BODY]]);
  });

  it('by title (the default): only the exact title counts', () => {
    const fake = fakeGh([
      { number: 7, title: `${TITLE} (old)` },
      { number: 8, title: TITLE },
    ]);
    expect(findIssue(fake.gh, options(OPEN))).toBe(8);
    expect(findIssue(fakeGh([{ number: 7, title: `${TITLE} (old)` }]).gh, options(OPEN))).toBeNull();
  });

  it('by label: the first issue listed, whatever its title', () => {
    const fake = fakeGh([
      { number: 31, title: 'A title someone edited' },
      { number: 12, title: TITLE },
    ]);
    expect(findIssue(fake.gh, options([...OPEN, '--match', 'label']))).toBe(31);
    expect(findIssue(fakeGh([]).gh, options([...OPEN, '--match', 'label']))).toBeNull();
  });

  it('stops when the list is not a list of issues', () => {
    expect(() => findIssue(() => ({ status: 0, stdout: 'not json' }), options(OPEN))).toThrow(/did not come back as a list/);
    expect(() => findIssue(() => ({ status: 0, stdout: '{}' }), options(OPEN))).toThrow(/did not come back as a list/);
  });
});

describe('sync-issue --state open: the check found something', () => {
  it('none open: opens one with the title, the label and the text', () => {
    const fake = fakeGh();
    const said = syncIssue(options(OPEN), { gh: fake.gh });
    expect(fake.writes()).toEqual([['issue', 'create', '--repo', REPO, '--title', TITLE, '--label', 'Platform', '--body-file', BODY]]);
    expect(said).toBe('Opened https://github.com/example-owner/example-repo/issues/99.');
  });

  it('one open: adds the text as a comment (the default)', () => {
    const fake = fakeGh([{ number: 12, title: TITLE }]);
    const said = syncIssue(options(OPEN), { gh: fake.gh });
    expect(fake.writes()).toEqual([['issue', 'comment', '12', '--repo', REPO, '--body-file', BODY]]);
    expect(said).toBe('Commented on #12.');
  });

  it('one open, --update body: replaces the issue text and adds no comment', () => {
    const fake = fakeGh([{ number: 12, title: TITLE }]);
    const said = syncIssue(options([...OPEN, '--update', 'body']), { gh: fake.gh });
    expect(fake.writes()).toEqual([['issue', 'edit', '12', '--repo', REPO, '--body-file', BODY]]);
    expect(said).toBe('Replaced the text of #12.');
  });

  it('an issue with a similar title is left alone, and a new one opened', () => {
    const fake = fakeGh([{ number: 7, title: `${TITLE} (old)` }]);
    syncIssue(options(OPEN), { gh: fake.gh });
    expect(fake.writes().map((args) => args[1])).toEqual(['create']);
  });

  it('never closes, and is not held back by --close-only-on-ref', () => {
    const fake = fakeGh([{ number: 12, title: TITLE }]);
    syncIssue(options([...OPEN, '--close-only-on-ref', 'refs/heads/main']), { gh: fake.gh, ref: 'refs/heads/feature' });
    expect(fake.writes().map((args) => args[1])).toEqual(['comment']);
  });
});

describe('sync-issue --state closed: the check found nothing', () => {
  it('one open: closes it as completed, with the comment', () => {
    const fake = fakeGh([{ number: 12, title: TITLE }]);
    const said = syncIssue(options(CLOSED), { gh: fake.gh });
    expect(fake.writes()).toEqual([['issue', 'close', '12', '--repo', REPO, '--reason', 'completed', '--comment', 'All clear again: run 1.']]);
    expect(said).toBe('Closed #12.');
  });

  it('none open: writes nothing', () => {
    const fake = fakeGh();
    expect(syncIssue(options(CLOSED), { gh: fake.gh })).toBe('Nothing to report, and no issue is open.');
    expect(fake.writes()).toEqual([]);
  });

  it('never closes an issue with a similar title', () => {
    const fake = fakeGh([{ number: 7, title: `${TITLE} (old)` }]);
    syncIssue(options(CLOSED), { gh: fake.gh });
    expect(fake.writes()).toEqual([]);
  });

  it('--close-only-on-ref: closes on that ref, and leaves the issue open on any other', () => {
    const only = [...CLOSED, '--close-only-on-ref', 'refs/heads/main'];
    const onMain = fakeGh([{ number: 12, title: TITLE }]);
    syncIssue(options(only), { gh: onMain.gh, ref: 'refs/heads/main' });
    expect(onMain.writes().map((args) => args[1])).toEqual(['close']);

    const onBranch = fakeGh([{ number: 12, title: TITLE }]);
    expect(syncIssue(options(only), { gh: onBranch.gh, ref: 'refs/heads/feature' })).toBe(
      'Nothing to report, but this run is of refs/heads/feature, not refs/heads/main, so #12 is left open.'
    );
    expect(onBranch.writes()).toEqual([]);

    const noRef = fakeGh([{ number: 12, title: TITLE }]);
    expect(syncIssue(options(only), { gh: noRef.gh, ref: '' })).toContain('an unknown ref');
    expect(noRef.writes()).toEqual([]);
  });

  it('without --close-only-on-ref it closes on any ref', () => {
    const fake = fakeGh([{ number: 12, title: TITLE }]);
    syncIssue(options(CLOSED), { gh: fake.gh, ref: 'refs/heads/feature' });
    expect(fake.writes().map((args) => args[1])).toEqual(['close']);
  });
});

describe('sync-issue: arguments', () => {
  it('fills in the defaults, and reads the repository from GITHUB_REPOSITORY', () => {
    const got = parseArgs(['--state', 'closed', '--label', 'x', '--title', 't', '--close-comment', 'c'], { GITHUB_REPOSITORY: REPO });
    expect(got).toMatchObject({ repo: REPO, match: 'title', update: 'comment' });
  });

  it.each([
    [['--state', 'maybe', '--label', 'x', '--title', 't'], /--state must be one of: open, closed/],
    [['--label', 'x', '--title', 't'], /--state must be one of/],
    [['--state', 'open', '--label', 'x', '--title', 't', '--body-file', 'f', '--match', 'search'], /--match must be one of: title, label/],
    [['--state', 'open', '--label', 'x', '--title', 't', '--body-file', 'f', '--update', 'append'], /--update must be one of: comment, body/],
    [['--state', 'open', '--title', 't', '--body-file', 'f'], /--label is needed/],
    [['--state', 'open', '--label', 'x', '--body-file', 'f'], /--title is needed/],
    [['--state', 'open', '--label', 'x', '--title', 't'], /needs --body-file/],
    [['--state', 'closed', '--label', 'x', '--title', 't'], /needs --close-comment/],
    [['--state', 'open', '--label'], /--label needs a value/],
    [['--dry-run', 'yes'], /Unknown argument: --dry-run/],
  ])('refuses %j', (argv, message) => {
    expect(() => parseArgs(['--repo', REPO, ...argv], {})).toThrow(message);
    expect(() => parseArgs(['--repo', REPO, ...argv], {})).toThrow(UsageError);
  });

  it('refuses a call with no repository', () => {
    expect(() => parseArgs(['--state', 'closed', '--label', 'x', '--title', 't', '--close-comment', 'c'], {})).toThrow(/--repo \(or GITHUB_REPOSITORY\) is needed/);
  });
});

describe('sync-issue: exit codes', () => {
  const quiet = (run) => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      return { code: run(), said: log.mock.calls.flat().join('\n'), errors: error.mock.calls.flat().join('\n') };
    } finally {
      log.mockRestore();
      error.mockRestore();
    }
  };
  const argv = ['--repo', REPO, '--label', 'Platform', '--title', TITLE];

  it('0 when the issue is in step, and it says what it did', () => {
    const fake = fakeGh([{ number: 12, title: TITLE }]);
    const got = quiet(() => main([...argv, ...CLOSED], { gh: fake.gh, ref: 'refs/heads/main' }));
    expect(got).toMatchObject({ code: 0, said: 'Closed #12.' });
  });

  it('2 for wrong arguments, with the usage line, and gh is never asked', () => {
    const fake = fakeGh();
    const got = quiet(() => main([...argv, '--state', 'open'], { gh: fake.gh }));
    expect(got.code).toBe(2);
    expect(got.errors).toContain('Usage: node scripts/sync-issue.mjs');
    expect(fake.calls).toEqual([]);
  });

  it('1 when the list cannot be read, naming the call, and nothing is written', () => {
    const fake = fakeGh([{ number: 12, title: TITLE }], { failOn: 'api' });
    const got = quiet(() => main([...argv, ...CLOSED], { gh: fake.gh }));
    expect(got.code).toBe(1);
    expect(got.errors).toBe('`gh api` (the list of open issues) failed: HTTP 502: Bad Gateway');
    expect(fake.writes()).toEqual([]);
  });

  it('1 when a write fails, such as gh not finding the text file', () => {
    const fake = fakeGh([], { failOn: 'create' });
    const got = quiet(() => main([...argv, ...OPEN], { gh: fake.gh }));
    expect(got.code).toBe(1);
    expect(got.errors).toContain('`gh issue create` failed');
  });
});
