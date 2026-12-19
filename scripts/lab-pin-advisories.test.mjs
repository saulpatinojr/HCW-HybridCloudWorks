import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  CURL_VULN_URL,
  GIT_RELNOTES_BASE,
  README_PATH,
  VERSIONS_ENV_PATH,
  checkAdvisories,
  curlAdvisoriesFor,
  gitAdvisories,
  gitRelNotesUrl,
  inOsvRange,
  makeHttp,
  planImageTools,
  readEnv,
  renderAdvisories,
  renderNotes,
} from './lib/lab-pin-bumps.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const real = (path) => readFileSync(join(REPO, path), 'utf8');

/** A fetch that serves a fixed map of URL → body; anything else is a 404. */
function fakeFetch(routes) {
  return async (url) => {
    const body = routes[url];
    if (body === undefined) return new Response('not found', { status: 404 });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200 });
  };
}
const httpOf = (routes) => makeHttp(fakeFetch(routes), { retry: { delays: [] } });

// One entry of https://curl.se/docs/vuln.json as it was read on 2026-12-19
// (CVE-2026-124335), trimmed: details, credits and most of `versions` left
// out. The SEMVER range is a run of introduced/fixed pairs, one per release
// line the fix was carried to; the GIT range is commit ids and is not read.
const curlEntry = (cve, events, versions) => ({
  schema_version: '1.5.0',
  id: `CURL-${cve}`,
  aliases: [cve],
  summary: 'schannel refcount UAF',
  database_specific: { package: 'curl', www: `https://curl.se/docs/${cve}.html`, last_affected: '8.23.0', severity: 'Low' },
  affected: [
    {
      ranges: [
        { type: 'SEMVER', events },
        { type: 'GIT', repo: 'https://github.com/curl/curl.git', events: [{ introduced: 'df672695e5992ad9b99819e9950de682e243cb48' }, { fixed: '144677b32568baf61212eaa6bf05cb3d8c824ef1' }] },
      ],
      versions,
    },
  ],
});
const REAL_EVENTS = [
  { introduced: '8.13.0' },
  { fixed: '8.14.4' },
  { introduced: '8.15.0' },
  { fixed: '8.16.3' },
  { introduced: '8.17.0' },
  { fixed: '8.20.3' },
  { introduced: '8.21.0' },
  { fixed: '8.24.0' },
];
const vulnList = [curlEntry('CVE-2026-124335', REAL_EVENTS, ['8.23.0', '8.22.0', '8.21.0', '8.20.0'])];

// The opening of git's own release notes, as Documentation/RelNotes/2.56.1.adoc read on 2026-12-19.
// An x.y.0's notes are titled with the line alone (`Git v2.56 Release Notes`).
const notes = (version, cves = [], title = version.endsWith('.0') ? version.slice(0, -2) : version) =>
  [
    `Git v${title} Release Notes`,
    '='.repeat(`Git v${title} Release Notes`.length),
    '',
    cves.length ? `This release merges up the fix that appears in v2.55.1 to address ${cves.join(',\n')}; see the release notes for these versions for details.` : 'Fixes since the last release',
    '',
  ].join('\n');

describe('curl: which entries of vuln.json affect a version', () => {
  it('counts a version inside an introduced/fixed range', () => {
    expect(curlAdvisoriesFor(vulnList, '8.22.0')).toEqual([{ id: 'CVE-2026-124335', url: 'https://curl.se/docs/CVE-2026-124335.html' }]);
    expect(inOsvRange(REAL_EVENTS, '8.15.5')).toBe(true);
  });

  it('does not count the fixed release, a release after it, or one between two ranges', () => {
    expect(curlAdvisoriesFor(vulnList, '8.24.0')).toEqual([]);
    expect(curlAdvisoriesFor(vulnList, '8.25.1')).toEqual([]);
    expect(curlAdvisoriesFor(vulnList, '8.14.4')).toEqual([]);
    expect(curlAdvisoriesFor(vulnList, '8.14.9')).toEqual([]);
  });

  it('holds the boundaries: introduced is affected, the release before it is not, fixed is not', () => {
    expect(inOsvRange(REAL_EVENTS, '8.13.0')).toBe(true);
    expect(inOsvRange(REAL_EVENTS, '8.12.1')).toBe(false);
    expect(inOsvRange(REAL_EVENTS, '8.14.3')).toBe(true);
    expect(inOsvRange(REAL_EVENTS, '8.14.4')).toBe(false);
    expect(inOsvRange(REAL_EVENTS, '8.23.9')).toBe(true);
    expect(inOsvRange([{ introduced: '0' }, { last_affected: '8.24.0' }], '8.24.0')).toBe(true);
    expect(inOsvRange([{ introduced: '0' }, { last_affected: '8.24.0' }], '8.24.1')).toBe(false);
    // An entry no release fixes yet stays affected, and events out of order are read in order.
    expect(inOsvRange([{ introduced: '8.20.0' }], '9.0.0')).toBe(true);
    expect(inOsvRange([{ fixed: '8.24.0' }, { introduced: '8.21.0' }], '8.22.0')).toBe(true);
  });

  it('counts a version the entry lists by name even with no range around it', () => {
    const list = [curlEntry('CVE-2026-000001', [{ introduced: '8.0.0' }, { fixed: '8.1.0' }], ['8.24.0'])];
    expect(curlAdvisoriesFor(list, '8.24.0').map((h) => h.id)).toEqual(['CVE-2026-000001']);
  });

  it('refuses a list that is not in the shape above, rather than finding nothing in it', () => {
    expect(() => curlAdvisoriesFor({ advisories: [] }, '8.24.0')).toThrow(/not a list of advisories/);
    expect(() => curlAdvisoriesFor([], '8.24.0')).toThrow(/not a list of advisories/);
    expect(() => curlAdvisoriesFor([{ id: 'CURL-CVE-1' }], '8.24.0')).toThrow(/no id or no affected list/);
    expect(() => curlAdvisoriesFor([{ id: 'CURL-CVE-1', affected: [{ ranges: [{ type: 'GIT', events: [] }] }] }], '8.24.0')).toThrow(
      /neither a SEMVER range nor a list of versions/
    );
    expect(() => curlAdvisoriesFor([curlEntry('CVE-1', [{ introduced: '8.0' }, { patched: '8.1' }], [])], '8.24.0')).toThrow(/range event/);
  });
});

describe('git: CVEs named by later releases on the pinned line', () => {
  it('names the CVEs of a later maintenance release, linked to the notes that name them', async () => {
    const http = httpOf({
      [gitRelNotesUrl('2.56.0')]: notes('2.56.0'),
      [gitRelNotesUrl('2.56.1')]: notes('2.56.1', ['CVE-2026-111760', 'CVE-2026-113408']),
    });
    expect(await gitAdvisories(http, '2.56.0')).toEqual([
      { id: 'CVE-2026-111760', url: `${GIT_RELNOTES_BASE}2.56.1.adoc` },
      { id: 'CVE-2026-113408', url: `${GIT_RELNOTES_BASE}2.56.1.adoc` },
    ]);
  });

  it('finds nothing when the pin is the newest release on its line (the next notes are a 404)', async () => {
    const http = httpOf({ [gitRelNotesUrl('2.56.1')]: notes('2.56.1', ['CVE-2026-111760']) });
    // The pinned release's own notes name the CVEs it fixed; those do not affect it.
    expect(await gitAdvisories(http, '2.56.1')).toEqual([]);
  });

  it('is an error, not "none", when the pinned release has no readable notes (a moved folder or file type)', async () => {
    await expect(gitAdvisories(httpOf({}), '2.56.1')).rejects.toThrow(/2\.56\.1\.adoc: HTTP 404/);
    await expect(gitAdvisories(httpOf({ [gitRelNotesUrl('2.56.1')]: '<html>moved</html>' }), '2.56.1')).rejects.toThrow(
      /is not the release notes of git 2\.56\.1/
    );
    await expect(gitAdvisories(httpOf({ [gitRelNotesUrl('2.56.1')]: notes('2.55.1') }), '2.56.1')).rejects.toThrow(/is not the release notes/);
  });

  it('takes a later release whose title is a copy slip on the same line (2.30.3.adoc is titled v2.30.2)', async () => {
    const http = httpOf({ [gitRelNotesUrl('2.30.2')]: notes('2.30.2'), [gitRelNotesUrl('2.30.3')]: notes('2.30.3', ['CVE-2022-24765'], '2.30.2') });
    expect((await gitAdvisories(http, '2.30.2')).map((h) => h.id)).toEqual(['CVE-2022-24765']);
  });

  it('is an error when a later release\'s notes fail for any reason but a 404', async () => {
    const http = makeHttp(
      async (url) => (url === gitRelNotesUrl('2.56.1') ? new Response(notes('2.56.1')) : new Response('busy', { status: 503 })),
      { retry: { delays: [] } }
    );
    await expect(gitAdvisories(http, '2.56.1')).rejects.toThrow(/2\.56\.2\.adoc: HTTP 503/);
  });
});

describe('the advisory check as the weekly issue sees it', () => {
  const env = { GIT_VERSION: '2.56.1', CURL_VERSION: '8.22.0' };
  const clearGit = { [gitRelNotesUrl('2.56.1')]: notes('2.56.1') };

  it('makes a note for an advisory affecting the pin, and a plain line for a tool with none', async () => {
    const { notes: out, lines } = await checkAdvisories({ env, http: httpOf({ ...clearGit, [CURL_VULN_URL]: vulnList }) });
    expect(out).toHaveLength(1);
    expect(out[0].label).toBe('Published advisories: curl');
    expect(out[0].reason).toContain('[CVE-2026-124335](https://curl.se/docs/CVE-2026-124335.html) affects the pinned curl 8.22.0');
    expect(out[0].reason).toContain('This run did not move the pin');
    expect(lines).toEqual([
      expect.stringMatching(/^- git 2\.56\.1: no published advisory affects it \(checked git's own release notes, https:/),
      '- curl 8.22.0: affected by CVE-2026-124335; see the note.',
    ]);
    expect(renderAdvisories(lines)).toContain('no published advisory affects it');
  });

  it('says when this week\'s pull request moves the pin to a release the advisory does not affect', async () => {
    const applied = [{ key: 'curl', from: '8.22.0', to: '8.24.0' }];
    const { notes: out } = await checkAdvisories({ env, applied, http: httpOf({ ...clearGit, [CURL_VULN_URL]: vulnList }) });
    expect(out[0]).toMatchObject({ from: '8.22.0', to: '8.24.0' });
    expect(out[0].reason).toContain('moves it to 8.24.0, which none of them affects: merge that pull request');
  });

  it('makes a note when the pin is clear but this week\'s pull request moves it to an affected release', async () => {
    const clearPin = { GIT_VERSION: '2.56.1', CURL_VERSION: '8.12.0' };
    const applied = [{ key: 'curl', from: '8.12.0', to: '8.13.0' }];
    const { notes: out, lines } = await checkAdvisories({ env: clearPin, applied, http: httpOf({ ...clearGit, [CURL_VULN_URL]: vulnList }) });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ label: 'Published advisories: curl', from: '8.12.0', to: '8.13.0' });
    expect(out[0].reason).toContain('moves curl from 8.12.0 to 8.13.0, which [CVE-2026-124335]');
    expect(out[0].reason).toContain('Do not merge that pull request');
    expect(lines[1]).toMatch(/^- curl 8\.12\.0: no published advisory affects it .* But 8\.13\.0, .* is affected by CVE-2026-124335/);

    const clearTarget = await checkAdvisories({ env: clearPin, applied: [{ key: 'curl', from: '8.12.0', to: '8.24.0' }], http: httpOf({ ...clearGit, [CURL_VULN_URL]: vulnList }) });
    expect(clearTarget.notes).toEqual([]);
    expect(clearTarget.lines[1]).toContain('8.24.0, the release this week\'s pull request moves to, is clear too');
  });

  it('is an error, not "not affected", when a SEMVER range has no events', () => {
    const entry = (ranges) => [{ id: 'CURL-CVE-2026-1', aliases: ['CVE-2026-1'], affected: [{ ranges }] }];
    expect(() => curlAdvisoriesFor(entry([{ type: 'SEMVER' }]), '8.24.0')).toThrow(/CURL-CVE-2026-1: a SEMVER range has no events/);
    expect(() => curlAdvisoriesFor(entry([{ type: 'SEMVER', events: [] }]), '8.24.0')).toThrow(/a SEMVER range has no events/);
  });

  it('fails loudly, as a note, when a source cannot be read or is not JSON', async () => {
    const unreadable = await checkAdvisories({ env, http: httpOf({ ...clearGit }) });
    expect(unreadable.notes).toHaveLength(1);
    expect(unreadable.notes[0].reason).toContain(`${CURL_VULN_URL}: HTTP 404`);
    expect(unreadable.notes[0].reason).toContain('does not count as none');
    expect(unreadable.lines[1]).toContain('could not be read');

    const malformed = await checkAdvisories({ env, http: httpOf({ ...clearGit, [CURL_VULN_URL]: '{"advisories": [' }) });
    expect(malformed.notes[0].reason).toMatch(/the answer is not JSON/);
    const gitGone = await checkAdvisories({ env, http: httpOf({ [CURL_VULN_URL]: vulnList }) });
    expect(gitGone.notes.map((n) => n.label)).toEqual(['Published advisories: git', 'Published advisories: curl']);
    expect(gitGone.notes[0].reason).toContain('HTTP 404');
    expect(renderNotes(gitGone.notes)).toContain('a published security advisory affects a pinned version');
  });

  it('runs inside the image-tools plan, so its notes reach the weekly issue with the others', async () => {
    const files = { [VERSIONS_ENV_PATH]: real(VERSIONS_ENV_PATH), [README_PATH]: real(README_PATH) };
    const pinned = readEnv(files[VERSIONS_ENV_PATH]);
    const plan = await planImageTools({ files, http: httpOf({}) });
    const labels = plan.notes.filter((n) => n.label.startsWith('Published advisories')).map((n) => n.label);
    expect(labels).toEqual(['Published advisories: git', 'Published advisories: curl']);
    expect(plan.advisories).toHaveLength(2);
    expect(plan.advisories[0]).toContain(`git ${pinned.GIT_VERSION}`);
    expect(plan.advisories[1]).toContain(`curl ${pinned.CURL_VERSION}`);
  });
});
