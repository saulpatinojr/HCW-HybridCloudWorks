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
 * The checks that joined later brought three more needs, each with its cases
 * below: the daily DNS audit's (#1681: a title that ends in a date, and only
 * the issue's number, because its rule for commenting is its own), and the
 * rule the lab supply-chain check and the workflow health check share for
 * not repeating a report (#1688: `--skip-repeat`).
 *
 * `gh` is never started, and no file is read. Each test hands the script a
 * stand-in that records the arguments of every call and answers the list
 * read (`gh api`) with what the test set, so the test reads exactly what would have been
 * asked of GitHub.
 */
import { describe, expect, it, vi } from 'vitest';
import { ACTIONS_BOT, LIST_FIELDS, LIST_LIMIT, MAX_OUTPUT_BYTES, UsageError, findIssue, lastMarked, listRoute, main, ownMarkedLines, parseArgs, runProgram, syncIssue } from './sync-issue.mjs';

const REPO = 'example-owner/example-repo';
const TITLE = 'Example check: something needs doing';
// The REST route that lists a repository's issues. `gh issue list --label` is not used: it asks GitHub's search.
const LIST = ['api', 'repos/example-owner/example-repo/issues?labels=Platform&state=open&per_page=100', '--jq', LIST_FIELDS];
// The script hands this path to gh and never opens it, so it need not exist.
const BODY = 'report/body.md';

/** A stand-in for `gh`: records every call; the list read (`gh api`) answers `issues`, `issue create` answers a link. `failOn` is 'api' or an `issue` verb. */
function fakeGh(issues = [], { failOn = null } = {}) {
  const calls = [];
  const gh = (args) => {
    calls.push(args);
    if (failOn && (args[0] === failOn || args[1] === failOn)) return { status: 1, stdout: '', stderr: 'HTTP 502: Bad Gateway\nmore detail' };
    if (args[0] === 'api' && args[1].includes('/issues?')) return { status: 0, stdout: JSON.stringify(issues) };
    if (args[0] === 'api') return { status: 0, stdout: '' };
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

describe('sync-issue --match dated-title: a title that ends in the day the issue was opened (#1681)', () => {
  const PREFIX = 'Example audit: unexpected change';
  const dated = (extra) => parseArgs(['--repo', REPO, '--label', 'Security', '--title', `${PREFIX} (2026-11-10)`, '--match', 'dated-title', ...extra], {});
  const found = (title) => findIssue(fakeGh([{ number: 7, title }]).gh, dated(OPEN));

  it('finds the issue opened on another day, and the one opened today', () => {
    expect(found(`${PREFIX} (2026-10-27)`)).toBe(7);
    expect(found(`${PREFIX} (2026-11-10)`)).toBe(7);
  });

  it.each([
    ['words after the date', `${PREFIX} (2026-11-10) follow-up`],
    ['words before the prefix', `Re: ${PREFIX} (2026-11-10)`],
    ['no date', PREFIX],
    ['something other than a date', `${PREFIX} (draft)`],
  ])('leaves alone a title with %s', (_why, title) => {
    expect(found(title)).toBeNull();
  });

  it('two open: the newest, which the route lists first', () => {
    const fake = fakeGh([
      { number: 14, title: `${PREFIX} (2026-11-10)` },
      { number: 9, title: `${PREFIX} (2026-10-27)` },
    ]);
    expect(findIssue(fake.gh, dated(OPEN))).toBe(14);
  });
});

describe('sync-issue --state find: the number alone, and nothing written', () => {
  const FIND = ['--state', 'find'];

  it('prints the open issue number, or an empty line when none is open, and needs no text file or comment', () => {
    const open = fakeGh([{ number: 12, title: TITLE }]);
    expect(syncIssue(options(FIND), { gh: open.gh })).toBe('12');
    expect(open.writes()).toEqual([]);
    expect(syncIssue(options(FIND), { gh: fakeGh().gh })).toBe('');
  });

  it('stops, as the other states do, when the list cannot be read', () => {
    expect(() => syncIssue(options(FIND), { gh: fakeGh([], { failOn: 'api' }).gh })).toThrow(/the list of open issues/);
  });
});

describe('sync-issue --skip-repeat: a report already on the issue is not posted twice (#1688)', () => {
  const MARKER = '<!-- example findings:';
  const KEY = `${MARKER} a.yml:failing -->`;
  const OTHER = `${MARKER} b.yml:broken -->`;
  const SKIP = [...OPEN, '--skip-repeat', MARKER];
  const ISSUE = [{ number: 12, title: TITLE }];
  const post = (body, login = ACTIONS_BOT) => ({ body, user: { login } });

  /**
   * A stand-in for `gh` that also answers the two reads of the issue's
   * earlier reports. It applies the script's own filter by hand, as the
   * `--jq` would: only the lines that start with the marker, and none from a
   * post by anyone but the workflow.
   */
  function withReports(issue, comments = [], { readFails = false } = {}) {
    const base = fakeGh(ISSUE);
    const marked = (p) => String(p.body ?? '').split('\n').filter((line) => line.startsWith(MARKER));
    const lines = (posts) => posts.filter((p) => p.user.login === ACTIONS_BOT).flatMap(marked).join('\n');
    const gh = (args) => {
      const route = args[0] === 'api' ? args[1] : '';
      if (!route.includes('/issues/12')) return base.gh(args);
      base.calls.push(args);
      if (readFails) return { status: 1, stdout: '', stderr: 'HTTP 502' };
      return { status: 0, stdout: route.includes('/comments') ? lines(comments) : lines([issue]) };
    };
    return { gh, calls: base.calls, writes: () => base.calls.filter((args) => args[0] !== 'api') };
  }

  /** Runs the report with `text` as the file's content and returns what was said and written. */
  function run(fake, text = `This week.\n\n${KEY}\n`) {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const said = syncIssue(options(SKIP), { gh: fake.gh, read: () => text });
      return { said, warned: log.mock.calls.flat().join('\n'), verbs: fake.writes().map((args) => args[1]) };
    } finally {
      log.mockRestore();
    }
  }

  it('the same line as the newest report the workflow posted: no new comment', () => {
    const got = run(withReports(post('opened'), [post(`Earlier.\n${OTHER}`), post(`Later.\n${KEY}`)]));
    expect(got).toMatchObject({ said: '#12 already carries this report; no new comment.', verbs: [] });
  });

  it('the line in the text the workflow opened the issue with also counts', () => {
    expect(run(withReports(post(`Opened.\n${KEY}`))).verbs).toEqual([]);
  });

  it('compares with the newest report, not an older one that happens to match', () => {
    expect(run(withReports(post(KEY), [post(OTHER)])).verbs).toEqual(['comment']);
  });

  it("a line copied into someone else's post does not make the report look posted", () => {
    const got = run(withReports(post(KEY, 'someone'), [post(KEY, 'someone-else')]));
    expect(got.verbs).toEqual(['comment']);
  });

  it("a person's comment after the last report does not make the same findings look new", () => {
    expect(run(withReports(post('opened'), [post(KEY), post('thanks, looking', 'someone')])).verbs).toEqual([]);
  });

  it('the key quoted inside a line, not at the start of one, does not count', () => {
    expect(run(withReports(post(`> quoted ${KEY}`))).verbs).toEqual(['comment']);
  });

  it('a line that differs only by a carriage return at its end is the same line', () => {
    expect(run(withReports(post(`Opened.\r\n${KEY}\r\n`))).verbs).toEqual([]);
  });

  it('an issue with no text (null) is read as no report yet', () => {
    expect(run(withReports(post(null))).verbs).toEqual(['comment']);
  });

  it('a report with no such line is always posted, and the earlier reports are not even read', () => {
    const fake = withReports(post(KEY));
    expect(run(fake, 'The check crashed and wrote no findings line.\n').verbs).toEqual(['comment']);
    expect(fake.calls.filter((args) => String(args[1]).includes('/issues/12'))).toEqual([]);
  });

  it('posts anyway, and says so, when the earlier reports cannot be read', () => {
    const got = run(withReports(post(KEY), [], { readFails: true }));
    expect(got.verbs).toEqual(['comment']);
    expect(got.warned).toBe('::warning::The earlier reports on #12 could not be read, so this one is posted. `gh api` (the text of #12) failed: HTTP 502');
  });

  it('names the read that failed when it is the comments, not the issue', () => {
    const fake = withReports(post(KEY));
    const gh = (args) => (String(args[1]).includes('/comments') ? { status: 1, stdout: '', stderr: 'HTTP 500' } : fake.gh(args));
    const got = run({ ...fake, gh });
    expect(got.verbs).toEqual(['comment']);
    expect(got.warned).toContain('`gh api` (the comments on #12) failed: HTTP 500');
  });

  it('reads the earlier reports through REST, the comments on every page, keeping only the workflow’s own posts', () => {
    const fake = withReports(post('opened'));
    run(fake);
    const reads = fake.calls.filter((args) => String(args[1]).includes('/issues/12'));
    expect(reads.map((args) => args.slice(0, -1))).toEqual([
      ['api', 'repos/example-owner/example-repo/issues/12', '--jq'],
      ['api', 'repos/example-owner/example-repo/issues/12/comments?per_page=100', '--paginate', '--jq'],
    ]);
    for (const args of reads) expect(args.at(-1)).toContain(`select(.user.login == "${ACTIONS_BOT}")`);
  });

  it('asks gh for the marker lines alone, not every report in full, with the marker quoted so jq reads it as text', () => {
    expect(ownMarkedLines(MARKER)).toBe(`select(.user.login == "${ACTIONS_BOT}") | (.body // "") | split("\n")[] | select(startswith("<!-- example findings:"))`);
    expect(ownMarkedLines('say "hi"')).toContain('startswith("say \\"hi\\""))');
    const fake = withReports(post('opened'));
    run(fake);
    expect(fake.calls.filter((args) => String(args[1]).includes('/issues/12')).map((args) => args.at(-1))).toEqual([ownMarkedLines(MARKER), `.[] | ${ownMarkedLines(MARKER)}`]);
  });

  it('with none open it opens the issue and reads no earlier report', () => {
    const fake = fakeGh();
    syncIssue(options(SKIP), { gh: fake.gh, read: () => KEY });
    expect(fake.writes().map((args) => args[1])).toEqual(['create']);
  });

  it('lastMarked gives the last line that starts with the marker, across texts in order', () => {
    expect(lastMarked([`x\n${OTHER}`, `${KEY}\ny`], MARKER)).toBe(KEY);
    expect(lastMarked(['no line here', null], MARKER)).toBe('');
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

describe('sync-issue: a long answer from gh is read whole', () => {
  it('asks the list for the number and title of each issue only, and leaves pull requests out before they are printed', () => {
    expect(LIST_FIELDS).toBe('[.[] | select(.pull_request | not) | {number, title}]');
  });

  it('reads more than Node’s default of 1 MiB from a program without failing', () => {
    // A stand-in for `gh`: this Node, printing 3 MiB. With the default limit the call ends in ENOBUFS.
    const big = 3 * 1024 * 1024;
    const done = runProgram(process.execPath, ['-e', `process.stdout.write('x'.repeat(${big}))`]);
    expect(done.status).toBe(0);
    expect(done.stdout).toHaveLength(big);
    expect(MAX_OUTPUT_BYTES).toBeGreaterThan(big);
  });

  it('a program that cannot be started is a failed call that says why, not a crash', () => {
    const done = runProgram('no-such-program-for-this-test', []);
    expect(done.status).toBe(1);
    expect(done.stderr).toMatch(/ENOENT/);
  });
});

describe('sync-issue: arguments', () => {
  it('fills in the defaults, and reads the repository from GITHUB_REPOSITORY', () => {
    const got = parseArgs(['--state', 'closed', '--label', 'x', '--title', 't', '--close-comment', 'c'], { GITHUB_REPOSITORY: REPO });
    expect(got).toMatchObject({ repo: REPO, match: 'title', update: 'comment' });
  });

  it.each([
    [['--state', 'maybe', '--label', 'x', '--title', 't'], /--state must be one of: open, closed, find/],
    [['--label', 'x', '--title', 't'], /--state must be one of/],
    [['--state', 'open', '--label', 'x', '--title', 't', '--body-file', 'f', '--match', 'search'], /--match must be one of: title, label, dated-title/],
    [['--state', 'open', '--label', 'x', '--title', 't', '--body-file', 'f', '--update', 'body', '--skip-repeat', '<!-- m'], /--skip-repeat decides whether to comment/],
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
