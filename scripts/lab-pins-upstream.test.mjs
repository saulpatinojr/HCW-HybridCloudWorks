import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describePinCommentProblem, pinCommentProblems } from './lib/lab-pin-comments.mjs';
import {
  BOOTSTRAP_PATH,
  CADDY_TEST_PATH,
  DOCKER_CLI_FIXTURE_PATH,
  GROUP_VARS_PATH,
  makeHttp,
  planHost,
  setYamlScalar,
} from './lib/lab-pin-bumps.mjs';
import {
  LABELS,
  READ_BUDGET_MS,
  RETRY_DELAYS_MS,
  TRY_TIMEOUT_MS,
  check,
  compareVersions,
  coreVersion,
  fetchRetrying,
  newest,
  newestAptVersion,
  newestDockerHubTag,
  newestGitHubRelease,
  newestGitHubTag,
  newestHashicorp,
  newestNodeLine,
  readPins,
  renderMarkdown,
  scalar,
  JSON_ACCEPT,
  sources,
} from './lab-pins-upstream.mjs';
import { renderNotes } from './lib/lab-pin-bumps.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('version arithmetic', () => {
  it('extracts the dotted core from apt, tag and plain forms', () => {
    expect(coreVersion('5:29.8.1-1~ubuntu.26.04~resolute')).toBe('29.8.1');
    expect(coreVersion('v2.11.4')).toBe('2.11.4');
    expect(coreVersion('18.6')).toBe('18.6');
    expect(coreVersion('26.10.0-1nodesource1')).toBe('26.10.0');
    expect(coreVersion('latest')).toBeNull();
    expect(coreVersion(null)).toBeNull();
  });
  it('compares segment-wise, numerically', () => {
    expect(compareVersions('2.3.6', '2.3.10')).toBe(-1);
    expect(compareVersions('29.8.1', '29.8.1')).toBe(0);
    expect(compareVersions('18.6', '18.5.1')).toBe(1);
    expect(newest(['1.2.3', '1.10.0', '1.9.9'])).toBe('1.10.0');
    expect(newest([])).toBeNull();
  });
});

describe('reading the pins', () => {
  it('reads a scalar with or without quotes and ignores a trailing comment', () => {
    const text = 'a: "1.2.3"\nb: 4.5.6 # note\nc: v7\n';
    expect(scalar(text, 'a')).toBe('1.2.3');
    expect(scalar(text, 'b')).toBe('4.5.6');
    expect(scalar(text, 'c')).toBe('v7');
    expect(scalar(text, 'd')).toBeNull();
  });
  it('finds every watched pin in the real group_vars, so a renamed key cannot silently drop a component', () => {
    const pins = readPins(readFileSync(join(REPO, 'lab-host', 'ansible', 'group_vars', 'all.yml'), 'utf8'));
    for (const key of Object.keys(LABELS)) {
      expect(pins[key], key).toMatch(/^\d+(\.\d+)+$/);
    }
    expect(pins.dockerEngine).toMatch(/^29\./);
  });
});

describe('upstream readers', () => {
  it('reads the newest stable version of one package from a Debian Packages index', () => {
    const index = [
      'Package: docker-ce\nVersion: 5:29.8.1-1~ubuntu.26.04~resolute\nArchitecture: amd64',
      'Package: docker-ce\nVersion: 5:29.9.0-1~ubuntu.26.04~resolute\nArchitecture: amd64',
      'Package: containerd.io\nVersion: 2.3.7-1~ubuntu.26.04~resolute\nArchitecture: amd64',
      'Package: docker-ce-cli\nVersion: 5:30.0.0-1~ubuntu.26.04~resolute\nArchitecture: amd64',
    ].join('\n\n');
    expect(newestAptVersion(index, 'docker-ce')).toBe('29.9.0');
    expect(newestAptVersion(index, 'containerd.io')).toBe('2.3.7');
    expect(newestAptVersion(index, 'runc')).toBeNull();
    // The dot in a package name is a literal, not "any character".
    expect(newestAptVersion('Package: containerdXio\nVersion: 9.9.9\n', 'containerd.io')).toBeNull();
  });
  it('skips prereleases, drafts and non-numeric tags in a GitHub releases listing', () => {
    expect(
      newestGitHubRelease([
        { tag_name: 'v2.12.0-beta.1', prerelease: true, draft: false },
        { tag_name: 'v2.11.4', prerelease: false, draft: false },
        { tag_name: 'v2.11.5', prerelease: false, draft: true },
        { tag_name: 'nightly', prerelease: false, draft: false },
      ])
    ).toBe('2.11.4');
  });
  it('reads the newest stable tag from a GitHub tags listing', () => {
    expect(newestGitHubTag([{ name: 'v0.2.4' }, { name: 'v0.2.5-rc1' }, { name: 'v0.2.5' }, { name: 'tip' }])).toBe('0.2.5');
  });
  it('reads the newest stable version from a HashiCorp index and ignores rc/ent builds', () => {
    expect(newestHashicorp({ versions: { '2.1.1': {}, '2.2.0-rc1': {}, '2.1.1+ent': {}, '2.1.2': {} } })).toBe('2.1.2');
  });
  it('reads the newest tag in one line from a Docker Hub listing', () => {
    const results = [{ name: '18.6' }, { name: '18.7' }, { name: '18' }, { name: '18.7-alpine' }, { name: '17.12' }];
    expect(newestDockerHubTag(results, '18')).toBe('18.7');
  });
  it('reads the newest release in one Node.js line', () => {
    expect(newestNodeLine([{ version: 'v27.0.0' }, { version: 'v26.10.0' }, { version: 'v26.11.1' }], 26)).toBe('26.11.1');
  });
  it("reads Tailscale's version, which carries no Debian revision, from its Packages index", () => {
    const index = ['Package: tailscale\nVersion: 1.106.4\nArchitecture: amd64', 'Package: tailscale\nVersion: 1.108.0\nArchitecture: amd64'].join('\n\n');
    expect(newestAptVersion(index, 'tailscale')).toBe('1.108.0');
    expect(newestAptVersion('Package: tailscale-archive-keyring\nVersion: 1.35.181\n', 'tailscale')).toBeNull();
  });
  it('has one source per watched pin', () => {
    expect(Object.keys(sources({})).sort()).toEqual(Object.keys(LABELS).sort());
  });
});

describe('the check', () => {
  const pins = Object.fromEntries(Object.keys(LABELS).map((k) => [k, '1.0.0']));
  const readers = (overrides) =>
    Object.fromEntries(Object.keys(LABELS).map((k) => [k, overrides[k] ?? (async () => '1.0.0')]));

  it('exits 0 when every pin is current', async () => {
    const { rows, exitCode } = await check({ pins, readers: readers({}) });
    expect(exitCode).toBe(0);
    expect(rows.every((r) => r.status === 'current')).toBe(true);
  });
  it('exits 1 when one pin is behind, and names it', async () => {
    const { rows, exitCode } = await check({ pins, readers: readers({ containerd: async () => '1.0.1' }) });
    expect(exitCode).toBe(1);
    expect(rows.find((r) => r.key === 'containerd').status).toBe('BEHIND');
    expect(renderMarkdown(rows)).toContain('| containerd.io (carries runc) | 1.0.0 | 1.0.1 | BEHIND |');
  });
  it('exits 2 when a source cannot be read, even if nothing is behind — not evaluated is not fine', async () => {
    const { rows, exitCode } = await check({
      pins,
      readers: readers({
        vault: async () => {
          throw new Error('HTTP 503');
        },
      }),
    });
    expect(exitCode).toBe(2);
    expect(rows.find((r) => r.key === 'vault').status).toMatch(/^unreadable: HTTP 503/);
  });
  it('exits 2 when a pin is missing from group_vars', async () => {
    const { exitCode, rows } = await check({ pins: { ...pins, caddy: null }, readers: readers({}) });
    expect(exitCode).toBe(2);
    expect(rows.find((r) => r.key === 'caddy').status).toBe('pin not found');
  });
});

// ── Trying a failed read again (#1447) ─────────────────────────────────────

/**
 * A fetch that answers each URL in `failures` with its listed outcomes first,
 * then hands over to `fetchImpl`. A number is that status; `'reset'` is a
 * request that never got an answer; `'hang'` is a publisher that never
 * replies, so only the try's timeout signal ends it; `'drop'` is a 200 whose
 * connection closes half way through the body. Every call is recorded with
 * its address, headers and signal, so a test can show the request was the
 * same each time.
 */
function flaky(fetchImpl, failures) {
  const left = Object.fromEntries(Object.entries(failures).map(([url, outcomes]) => [url, [...outcomes]]));
  const calls = [];
  const impl = async (url, init = {}) => {
    calls.push({ url, headers: structuredClone(init.headers), signal: init.signal });
    const next = left[url]?.shift();
    if (next === 'reset') throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
    if (next === 'hang') {
      return new Promise((resolve, reject) => {
        if (init.signal?.aborted) reject(init.signal.reason);
        init.signal?.addEventListener('abort', () => reject(init.signal.reason));
      });
    }
    if (next === 'drop') {
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"versi'));
          controller.error(new TypeError('terminated', { cause: { code: 'UND_ERR_SOCKET' } }));
        },
      });
      return new Response(body, { status: 200 });
    }
    if (next !== undefined) return new Response('edge says no', { status: next });
    return fetchImpl(url, init);
  };
  return { impl, calls };
}

/** A timeout signal that has already fired, as AbortSignal.timeout's would after its wait. */
const timedOut = () => AbortSignal.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));

/** A retry policy that records each pause instead of sleeping, so no test waits. */
function noWait() {
  const slept = [];
  return { slept, retry: { sleep: async (ms) => slept.push(ms) } };
}

describe('trying a failed read again', () => {
  const url = 'https://releases.hashicorp.com/vault/index.json';
  const ok = async () => new Response('{"versions":{"2.2.1":{},"2.3.0-rc1":{}}}', { status: 200 });

  it('tries a 406, a server error and a request that got no answer again, with the same request, after the short pauses', async () => {
    for (const first of [406, 500, 503, 'reset']) {
      const { impl, calls } = flaky(ok, { [url]: [first] });
      const { slept, retry } = noWait();
      const headers = { 'User-Agent': 'ua', Accept: 'application/json' };
      const response = await fetchRetrying(impl, url, { headers }, retry);
      expect(response.status, String(first)).toBe(200);
      expect(calls).toHaveLength(2);
      expect(calls.map((c) => [c.url, c.headers])).toEqual([
        [url, headers],
        [url, headers],
      ]);
      // Each try has its own timeout, so the second is not cut short by the first's.
      expect(calls[0].signal).toBeInstanceOf(AbortSignal);
      expect(calls[1].signal).not.toBe(calls[0].signal);
      expect(slept).toEqual([RETRY_DELAYS_MS[0]]);
    }
  });

  it('pauses for a few seconds at most, tries twice more at most, and bounds each try and each read', () => {
    expect(RETRY_DELAYS_MS).toHaveLength(2);
    for (const ms of RETRY_DELAYS_MS) expect(ms).toBeGreaterThan(0);
    expect(RETRY_DELAYS_MS.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(10000);
    expect(TRY_TIMEOUT_MS).toBeLessThanOrEqual(30000);
    expect(READ_BUDGET_MS).toBeLessThanOrEqual(60000);
  });

  it('gives up after the last try and names the address, the last status and the tries', async () => {
    const { impl, calls } = flaky(ok, { [url]: [503, 406, 406] });
    const { slept, retry } = noWait();
    await expect(fetchRetrying(impl, url, {}, retry)).rejects.toThrow(`${url}: HTTP 406 (tried 3 times)`);
    expect(calls).toHaveLength(3);
    expect(slept).toEqual(RETRY_DELAYS_MS);
  });

  it('does not try a 404 or a 403 again: waiting does not change the answer', async () => {
    for (const status of [404, 403]) {
      const { impl, calls } = flaky(ok, { [url]: [status] });
      const { slept, retry } = noWait();
      await expect(fetchRetrying(impl, url, {}, retry)).rejects.toHaveProperty('message', `${url}: HTTP ${status}`);
      expect(calls).toHaveLength(1);
      expect(slept).toEqual([]);
    }
  });

  it('still counts the tries when a retried read ends on a status that is not retried', async () => {
    const { impl, calls } = flaky(ok, { [url]: [503, 404] });
    const { retry } = noWait();
    await expect(fetchRetrying(impl, url, {}, retry)).rejects.toHaveProperty('message', `${url}: HTTP 404 (tried 2 times)`);
    expect(calls).toHaveLength(2);
  });

  it('ends a try that never gets an answer at its timeout, and tries again', async () => {
    const { impl, calls } = flaky(ok, { [url]: ['hang'] });
    const { slept, retry } = noWait();
    const limits = [];
    const deadline = (ms) => {
      limits.push(ms);
      return limits.length === 1 ? timedOut() : new AbortController().signal;
    };
    const response = await fetchRetrying(impl, url, {}, { ...retry, deadline });
    expect(response.status).toBe(200);
    expect(calls).toHaveLength(2);
    expect(limits).toEqual([TRY_TIMEOUT_MS, TRY_TIMEOUT_MS]);
    expect(slept).toEqual([RETRY_DELAYS_MS[0]]);
  });

  it('names the timeout when a publisher never answers at all', async () => {
    const { impl, calls } = flaky(ok, { [url]: ['hang', 'hang', 'hang'] });
    const { retry } = noWait();
    await expect(fetchRetrying(impl, url, {}, { ...retry, deadline: timedOut })).rejects.toHaveProperty(
      'message',
      `${url}: no answer within ${TRY_TIMEOUT_MS / 1000} s (tried 3 times)`
    );
    expect(calls).toHaveLength(3);
  });

  it('starts no try once the read has used up its time, and cuts the last try down to what is left', async () => {
    let clock = 0;
    const limits = [];
    const slow = async () => {
      clock += 40_000;
      return new Response('edge says no', { status: 503 });
    };
    const { slept, retry } = noWait();
    const options = { ...retry, now: () => clock, deadline: (ms) => (limits.push(ms), new AbortController().signal) };
    await expect(fetchRetrying(slow, url, {}, options)).rejects.toHaveProperty('message', `${url}: HTTP 503 (tried 2 times)`);
    expect(limits).toEqual([TRY_TIMEOUT_MS, READ_BUDGET_MS - 40_000]);
    expect(slept).toEqual([RETRY_DELAYS_MS[0]]);
  });

  it('starts no further try when the time runs out during a pause, which can end late', async () => {
    let clock = 0;
    const { impl, calls } = flaky(ok, { [url]: [503, 503] });
    // The first pause takes a second; the second wakes after the whole budget has gone.
    const sleep = async () => {
      clock += calls.length === 1 ? 1_000 : READ_BUDGET_MS;
    };
    await expect(fetchRetrying(impl, url, {}, { sleep, now: () => clock })).rejects.toHaveProperty(
      'message',
      `${url}: HTTP 503 (tried 2 times)`
    );
    expect(calls).toHaveLength(2);
  });

  it('passes on a cancellation that comes during a pause, without another try', async () => {
    const caller = new AbortController();
    const { impl, calls } = flaky(ok, { [url]: [503] });
    const sleep = async (ms, signal) => {
      expect(signal).toBe(caller.signal);
      caller.abort(new Error('the job is stopping'));
    };
    await expect(fetchRetrying(impl, url, { signal: caller.signal }, { sleep })).rejects.toThrow('the job is stopping');
    expect(calls).toHaveLength(1);
  });

  it('ends its own pause early when the caller cancels, rather than sitting it out', async () => {
    const caller = new AbortController();
    const impl = async () => {
      setTimeout(() => caller.abort(new Error('the job is stopping')), 0);
      return new Response('edge says no', { status: 503 });
    };
    // A one-minute pause: if it were not cut short, this test would time out.
    await expect(fetchRetrying(impl, url, { signal: caller.signal }, { delays: [60_000], budgetMs: 600_000 })).rejects.toThrow('the job is stopping');
  });

  it("leaves a cancellation by the caller alone: it is the caller's, not the publisher's", async () => {
    const caller = new AbortController();
    caller.abort(new Error('the job is stopping'));
    const { impl, calls } = flaky(ok, { [url]: ['hang'] });
    const { slept, retry } = noWait();
    await expect(fetchRetrying(impl, url, { signal: caller.signal }, retry)).rejects.toThrow('the job is stopping');
    expect(calls).toHaveLength(1);
    expect(slept).toEqual([]);
  });

  it('the readers the check uses go through it', async () => {
    const { impl, calls } = flaky(ok, { [url]: [406] });
    const { retry } = noWait();
    expect(await sources({}, { fetchImpl: impl, retry }).vault()).toBe('2.2.1');
    expect(calls.map((c) => c.url)).toEqual([url, url]);
  });

  // #1677: some of HashiCorp's edges serve the index as a vendor JSON type and
  // answer 406 to a request that accepts application/json alone. A server that
  // behaves that way on every request must not stop either read.
  it('asks for JSON first and any type after it, so an edge that refuses plain application/json still answers (#1677)', async () => {
    const { retry } = noWait();
    const seen = [];
    const picky = async (requested, init = {}) => {
      const accept = new Headers(init.headers).get('accept') ?? '';
      seen.push(accept);
      return accept.split(',').some((type) => type.trim().startsWith('*/*'))
        ? new Response('{"versions":{"2.2.1":{},"2.3.0-rc1":{}}}', { status: 200 })
        : new Response('', { status: 406 });
    };
    expect(JSON_ACCEPT).toBe('application/json, */*;q=0.8');
    expect(await sources({}, { fetchImpl: picky, retry }).vault()).toBe('2.2.1');
    expect(await makeHttp(picky, { retry }).json(url)).toEqual({ versions: { '2.2.1': {}, '2.3.0-rc1': {} } });
    // One request each: the header, not a retry, is what got the answer.
    expect(seen).toEqual([JSON_ACCEPT, JSON_ACCEPT]);
  });

  it('tries a connection dropped half way through the body again, in the check and in the bump reads', async () => {
    const { retry } = noWait();
    const check = flaky(ok, { [url]: ['drop'] });
    expect(await sources({}, { fetchImpl: check.impl, retry }).vault()).toBe('2.2.1');
    expect(check.calls).toHaveLength(2);
    const bump = flaky(ok, { [url]: ['drop'] });
    expect(await makeHttp(bump.impl, { retry }).json(url)).toEqual({ versions: { '2.2.1': {}, '2.3.0-rc1': {} } });
    expect(bump.calls).toHaveLength(2);
  });

  it('names the address, and the network error, when the body keeps being cut off', async () => {
    const { impl } = flaky(ok, { [url]: ['drop', 'drop', 'drop'] });
    const { retry } = noWait();
    await expect(sources({}, { fetchImpl: impl, retry }).vault()).rejects.toHaveProperty(
      'message',
      `${url}: terminated (UND_ERR_SOCKET) (tried 3 times)`
    );
    const reset = flaky(ok, { [url]: ['reset', 'reset', 'reset'] });
    await expect(makeHttp(reset.impl, { retry }).text(url)).rejects.toHaveProperty('message', `${url}: fetch failed (ECONNRESET) (tried 3 times)`);
  });

  it('names the address when a reply is not JSON, or holds no stable version, so the note can say where', async () => {
    const { retry } = noWait();
    const answer = (body) => async () => new Response(body, { status: 200 });
    await expect(sources({}, { fetchImpl: answer('<html>edge error</html>'), retry }).vault()).rejects.toThrow(`${url}: the answer is not JSON (`);
    await expect(sources({}, { fetchImpl: answer('{"versions":{"2.3.0-rc1":{}}}'), retry }).vault()).rejects.toHaveProperty(
      'message',
      `${url}: no stable version found`
    );
    await expect(makeHttp(answer('not json'), { retry }).json(url)).rejects.toThrow(`${url}: the answer is not JSON (`);
    const pins = Object.fromEntries(Object.keys(LABELS).map((k) => [k, '1.0.0']));
    const readers = Object.fromEntries(Object.keys(LABELS).map((k) => [k, async () => '1.0.0']));
    readers.vault = sources({}, { fetchImpl: answer('{"versions":{}}'), retry }).vault;
    const { rows } = await check({ pins, readers });
    expect(rows.find((r) => r.key === 'vault').status).toBe(`unreadable: ${url}: no stable version found`);
  });
});

// ── Tailscale: one pin, two releases' signed indexes (review of #2144) ─────

describe('the Tailscale row reads both Ubuntu releases', () => {
  const sha = (s) => createHash('sha256').update(s).digest('hex');
  const base = 'https://pkgs.tailscale.com/stable/ubuntu/dists';
  /** A fetch serving each codename's Packages (its versions) and an InRelease listing its hash, or `wrongHash`. */
  function indexes(byCodename, { wrongHash } = {}) {
    const routes = {};
    for (const [codename, versions] of Object.entries(byCodename)) {
      const packages = versions.map((v) => `Package: tailscale\nVersion: ${v}\nSHA256: ${'8'.repeat(64)}\n`).join('\n');
      routes[`${base}/${codename}/main/binary-amd64/Packages`] = packages;
      const listed = codename === wrongHash ? '0'.repeat(64) : sha(packages);
      routes[`${base}/${codename}/InRelease`] = `SHA256:\n ${listed} 1 main/binary-amd64/Packages\n`;
    }
    return async (url) => (url in routes ? new Response(routes[url], { status: 200 }) : new Response('not found', { status: 404 }));
  }
  const row = async (fetchImpl, pinned = '1.106.4') => {
    const { retry } = noWait();
    const pins = Object.fromEntries(Object.keys(LABELS).map((k) => [k, '1.0.0']));
    const readers = Object.fromEntries(Object.keys(LABELS).map((k) => [k, async () => '1.0.0']));
    pins.tailscale = pinned;
    readers.tailscale = sources({}, { fetchImpl, retry }).tailscale;
    return (await check({ pins, readers })).rows.find((r) => r.key === 'tailscale');
  };

  it('is current when both indexes carry the pin and nothing newer', async () => {
    const r = await row(indexes({ resolute: ['1.104.0', '1.106.4'], noble: ['1.106.4'] }));
    expect(r).toMatchObject({ status: 'current', latest: '1.106.4' });
    expect(LABELS.tailscale).toContain('26.04 and 24.04');
  });

  it('is BEHIND when either index carries a newer release, noble included', async () => {
    expect(await row(indexes({ resolute: ['1.106.4'], noble: ['1.106.4', '1.108.0'] }))).toMatchObject({ status: 'BEHIND', latest: '1.108.0' });
    expect(await row(indexes({ resolute: ['1.106.4', '1.108.0'], noble: ['1.106.4'] }))).toMatchObject({ status: 'BEHIND', latest: '1.108.0' });
  });

  it('is unreadable, naming the release, when one index lacks the pinned version', async () => {
    const r = await row(indexes({ resolute: ['1.106.4'], noble: ['1.104.0'] }));
    expect(r.status).toBe(`unreadable: ${base}/noble/main/binary-amd64/Packages: tailscale 1.106.4, the pin, is not in the noble index`);
  });

  it('is unreadable when an index does not hash to what its InRelease lists, as the bump refuses it', async () => {
    const r = await row(indexes({ resolute: ['1.106.4'], noble: ['1.106.4'] }, { wrongHash: 'noble' }));
    expect(r.status).toMatch(/^unreadable: .*noble\/main\/binary-amd64\/Packages hashes to [0-9a-f]{64}, but .*noble\/InRelease lists 0{64} for it$/);
  });

  it('is unreadable when one release is not served at all', async () => {
    const r = await row(indexes({ resolute: ['1.106.4'] }));
    expect(r.status).toMatch(/^unreadable: .*noble/);
  });
});

// ── The comments beside a pin (#1444) ──────────────────────────────────────

describe('comments beside a pin the weekly bump moves', () => {
  const file = 'pins.yml';
  const foo = `foo_version: v1.2.3\nfoo_digest: sha256:${'ab12'.repeat(16)}`;
  const problems = (text, wheres = ['foo_version']) =>
    pinCommentProblems({ [file]: text }, wheres.map((where) => ({ file, where })));

  it('reports a comment that names a different version than its pin, with the file, the line, the version and the pin', () => {
    const found = problems(['---', '# Foo 1.2.0 is the newest release, read 2026-09-26.', foo, ''].join('\n'));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ file, line: 2, kind: 'version', token: '1.2.0', repeats: false });
    expect(found[0].pins).toEqual([{ file, where: 'foo_version', line: 3, value: 'v1.2.3' }]);
    expect(describePinCommentProblem(found[0])).toMatch(
      /^pins\.yml:2 names the version 1\.2\.0, but the pin it sits beside holds something else: foo_version = v1\.2\.3 \(line 3\)\./
    );
  });

  it("reports a comment that names the pin's own value too, because the next bump leaves it behind", () => {
    const found = problems(['---', '# Foo 1.2.3, the release the pin holds.', foo, ''].join('\n'));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ line: 2, token: '1.2.3', repeats: true });
    expect(describePinCommentProblem(found[0])).toContain('which is what the pin holds today (foo_version = v1.2.3 (line 3))');
  });

  it('names a tag-style version in full, and a digest prefix', () => {
    const text = [
      '---',
      '# The index of foo:1.2.0-builder is sha256:ab12ab12ab12... (read 2026-09-25).',
      'foo_version: 1.2.3-builder',
      `foo_digest: sha256:${'cd34'.repeat(16)}`,
      '',
    ].join('\n');
    expect(problems(text, ['foo_version', 'foo_digest']).map((p) => [p.kind, p.token, p.repeats])).toEqual([
      ['version', '1.2.0-builder', false],
      ['digest', 'sha256:ab12ab12ab12', false],
    ]);
  });

  it('lets a comment keep its dates, a release line, a number of another length and "the pin below"', () => {
    const text = [
      '---',
      '# The pin below was read on 2026-09-26 and again 2026-10-07 (released 2026-10-06).',
      '# The 1.2 line, or just 1, suits Ubuntu 26.04; HTTP/1.1 and 20260924 are other numbers.',
      foo,
      '',
    ].join('\n');
    expect(problems(text)).toEqual([]);
  });

  it("reads only the comment run directly above the pin's group of lines, so one product's comment is not held against another", () => {
    const text = [
      '---',
      '# Far away 7.7.7, cut off by the blank line.',
      '',
      '# Foo 9.9.9.',
      'foo_image: foo',
      foo,
      '# Bar line 4.4, and 8.8.8 which is the wrong length for a two-part pin.',
      'bar_version: "4.5"',
      '# Below the pins 6.6.6.',
      '',
    ].join('\n');
    expect(problems(text, ['foo_version', 'bar_version']).map((p) => [p.line, p.token, p.pins.map((x) => x.where)])).toEqual([
      [4, '9.9.9', ['foo_version']],
      [8, '4.4', ['bar_version']],
    ]);
  });

  it('shares one report between the pins that sit under the same comment', () => {
    const text = ['---', '# Foo 7.7.7.', 'foo_version: v1.2.3', 'foo_old: 1.2.0', ''].join('\n');
    const found = problems(text, ['foo_version', 'foo_old']);
    expect(found).toHaveLength(1);
    expect(found[0].pins.map((p) => p.where)).toEqual(['foo_version', 'foo_old']);
    expect(found[0].repeats).toBe(false);
    // Naming one pin's own value points at that pin alone.
    const repeated = problems(['---', '# Foo 1.2.0.', 'foo_version: v1.2.3', 'foo_old: 1.2.0', ''].join('\n'), ['foo_version', 'foo_old']);
    expect(repeated.map((p) => [p.repeats, p.pins.map((x) => x.where)])).toEqual([[true, ['foo_old']]]);
  });

  it('reads a v-prefixed tag as a version, whether it differs from the pin or repeats it (v2.38.0 was one of the three on #1423)', () => {
    const different = problems(['---', '# Foo v1.2.0 was read 2026-10-07.', foo, ''].join('\n'));
    expect(different.map((p) => [p.line, p.token, p.repeats])).toEqual([[2, 'v1.2.0', false]]);
    const same = problems(['---', '# Now v1.2.3.', foo, ''].join('\n'));
    expect(same.map((p) => [p.line, p.token, p.repeats])).toEqual([[2, 'v1.2.3', true]]);
  });

  it('reads every line of the comment run above the pin, not only the line next to it', () => {
    const first = ['---', '# Foo 7.7.7 is named on the first line,', '# the second line names nothing,', '# and neither does the third.', foo, ''];
    expect(problems(first.join('\n')).map((p) => [p.line, p.token])).toEqual([[2, '7.7.7']]);
    const each = ['---', '# Foo 7.7.7 first,', '# then 8.8.8 second,', '# then 9.9.9 third.', foo, ''];
    expect(problems(each.join('\n')).map((p) => [p.line, p.token])).toEqual([
      [2, '7.7.7'],
      [3, '8.8.8'],
      [4, '9.9.9'],
    ]);
  });

  it("finds a pin nested under other keys, and a comment at the end of the pin's own line", () => {
    const text = [
      '---',
      '# Pins by codename, 5.5.5.',
      'pins:',
      '  resolute:',
      '    engine: "5:29.9.2-1~ubuntu.26.04~resolute" # was 29.8.1',
      '',
    ].join('\n');
    expect(problems(text, ['pins.resolute.engine']).map((p) => [p.line, p.token, p.repeats])).toEqual([
      [2, '5.5.5', false],
      [5, '29.8.1', false],
    ]);
  });

  it('reads a KEY=value line of a shell script, and holds the caddy test to every comment it has', () => {
    const shell = { 'run.sh': `#!/usr/bin/env bash\n# Tool 3.1.3.\nTOOL_VERSION=3.1.4\nTOOL_SHA256=${'a'.repeat(64)}\n` };
    const pins = [
      { file: 'run.sh', where: 'TOOL_VERSION' },
      { file: 'run.sh', where: 'TOOL_SHA256' },
    ];
    expect(pinCommentProblems(shell, pins).map((p) => [p.line, p.token])).toEqual([[2, '3.1.3']]);
    const caddy = {
      [CADDY_TEST_PATH]: `#!/usr/bin/env bash\n# Caddy 2.11.4 is checked against the SHA-512 below; HTTP/1.1 is not a version.\n\nCADDY_SHA512='${'b'.repeat(128)}'\n`,
    };
    expect(pinCommentProblems(caddy, [{ file: CADDY_TEST_PATH, where: 'CADDY_SHA512' }]).map((p) => [p.line, p.token])).toEqual([[2, '2.11.4']]);
  });

  it('counts a pin listed twice once, and reads a shell file with Windows line ends like one with Unix ones', () => {
    const twice = [{ file, where: 'foo_version' }, { file, where: 'foo_version' }];
    const once = pinCommentProblems({ [file]: ['---', '# Foo 7.7.7.', foo, ''].join('\n') }, twice);
    expect(once).toHaveLength(1);
    expect(once[0].pins).toHaveLength(1);
    const shell = (eol) => ({ 'run.sh': ['#!/usr/bin/env bash', '# Tool 3.1.3.', 'TOOL_VERSION=3.1.4', ''].join(eol) });
    const pins = [{ file: 'run.sh', where: 'TOOL_VERSION' }];
    expect(pinCommentProblems(shell('\r\n'), pins)).toEqual(pinCommentProblems(shell('\n'), pins));
    expect(pinCommentProblems(shell('\r\n'), pins)).toHaveLength(1);
  });

  it('reads the "$comment" of a JSON file as the comment beside its pin', () => {
    const json = (comment) => ({ 'rec.json': `{\n  "$comment": "${comment}",\n  "dockerCli": "29.9.2",\n  "apiVersion": "1.56"\n}\n` });
    const pins = [{ file: 'rec.json', where: 'dockerCli' }];
    const found = pinCommentProblems(json('Recorded with docker CLI 29.8.1; ids are <id>.'), pins);
    expect(found.map((p) => [p.file, p.line, p.token, p.repeats, p.pins[0].value])).toEqual([['rec.json', 2, '29.8.1', false, '29.9.2']]);
    expect(pinCommentProblems(json('Written by a script; ids are <id>.'), pins)).toEqual([]);
  });

  it('counts a digest prefix of eight hex digits or more, and not seven', () => {
    const digests = (comment) => problems(['---', comment, foo, ''].join('\n'), ['foo_digest']);
    expect(digests('# The manifest beneath is sha256:7a05631b...').map((p) => [p.kind, p.token])).toEqual([['digest', 'sha256:7a05631b']]);
    expect(digests('# The manifest beneath starts 7a05631b9c3d.').map((p) => [p.kind, p.token])).toEqual([['digest', '7a05631b9c3d']]);
    expect(digests('# The manifest beneath starts 7a05631.')).toEqual([]);
  });

  it('keeps two files whose comments sit on the same lines apart', () => {
    const a = ['---', '# Foo 7.7.7.', 'foo_version: v1.2.3', ''].join('\n');
    const b = ['---', '# Bar 8.8.8.', 'bar_version: v4.5.6', ''].join('\n');
    const found = pinCommentProblems(
      { 'a.yml': a, 'b.yml': b },
      [
        { file: 'a.yml', where: 'foo_version' },
        { file: 'b.yml', where: 'bar_version' },
      ]
    );
    expect(found.map((p) => [p.file, p.line, p.token, p.pins.map((x) => x.where)])).toEqual([
      ['a.yml', 2, '7.7.7', ['foo_version']],
      ['b.yml', 2, '8.8.8', ['bar_version']],
    ]);
  });

  it('tells the reader where the rule is explained, and that section exists', () => {
    const found = problems(['---', '# Foo 1.2.0.', foo, ''].join('\n'));
    const message = describePinCommentProblem(found[0]);
    expect(message).toContain('lab-host/README.md, "Bumping a pin"');
    expect(message).toContain('release line (the first numbers of the version, such as 2.38)');
    // The two-part sentence is only for a two-part pin; a three-part pin does not get it.
    expect(message).not.toContain('two-part pin');
    const twoPart = problems(['---', '# Bar 4.4.', 'bar_version: "4.5"', ''].join('\n'), ['bar_version']);
    const twoPartMessage = describePinCommentProblem(twoPart[0]);
    expect(twoPartMessage).toContain('26.04 beside a two-part pin such as 18.6 is flagged too');
    expect(twoPartMessage).toContain('release line (the first numbers of the version, such as 2.38)');
    expect(twoPartMessage).toContain('lab-host/README.md, "Bumping a pin"');
    const readme = readFileSync(join(REPO, 'lab-host', 'README.md'), 'utf8');
    expect(readme).toMatch(/^## Bumping a pin$/m);
    expect(readme).toContain('scripts/lib/lab-pin-comments.mjs');
  });

  it('stops with an error, not a pass, when a pin cannot be found', () => {
    expect(() => problems('---\nfoo_version: v1.2.3\n', ['missing_version'])).toThrow(/missing_version/);
    expect(() => pinCommentProblems({}, [{ file: 'absent.yml', where: 'foo' }])).toThrow(/absent\.yml was not read/);
    expect(() => pinCommentProblems({ 'run.sh': 'A=1\n' }, [{ file: 'run.sh', where: 'B' }])).toThrow(/found 0/);
  });
});

describe('a weekly bump of the real lab host files', () => {
  const real = (path) => readFileSync(join(REPO, path), 'utf8');
  const sha = (s) => `sha256:${createHash('sha256').update(s).digest('hex')}`;
  const hex = (c, n = 64) => c.repeat(n);
  // The release every publisher below serves for its product.
  const NEXT = '99.1.0';

  /** A fetch that serves a fixed map of URL → body (string or object); anything else 404s. */
  function fakeFetch(routes) {
    return async (url) => {
      const body = routes[url];
      if (body === undefined) return new Response('not found', { status: 404 });
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200 });
    };
  }

  /** What each publisher the host bump reads would serve if it had released NEXT. */
  function publishers() {
    const routes = {};
    const docker = 'https://download.docker.com/linux/ubuntu/dists';
    for (const [codename, release] of [
      ['resolute', '26.04'],
      ['noble', '24.04'],
    ]) {
      const tail = `-1~ubuntu.${release}~${codename}`;
      const stanza = (name, version, c) => `Package: ${name}\nVersion: ${version}\nSHA256: ${hex(c)}\n`;
      const packages = [
        stanza('docker-ce', `5:${NEXT}${tail}`, '1'),
        stanza('docker-ce-cli', `5:${NEXT}${tail}`, '2'),
        stanza('docker-ce-rootless-extras', `5:${NEXT}${tail}`, '3'),
        stanza('containerd.io', `${NEXT}${tail}`, '4'),
        stanza('docker-buildx-plugin', `${NEXT}${tail}`, '5'),
        stanza('docker-compose-plugin', `${NEXT}${tail}`, '6'),
      ].join('\n');
      routes[`${docker}/${codename}/stable/binary-amd64/Packages`] = packages;
      routes[`${docker}/${codename}/InRelease`] = `SHA256:\n ${sha(packages).slice(7)} 1 stable/binary-amd64/Packages\n`;
    }
    const nodesource = 'https://deb.nodesource.com/node_26.x/dists/nodistro';
    const nodejs = `Package: nodejs\nVersion: ${NEXT}-1nodesource1\nSHA256: ${hex('7')}\n`;
    routes[`${nodesource}/main/binary-amd64/Packages`] = nodejs;
    routes[`${nodesource}/InRelease`] = `SHA256:\n ${sha(nodejs).slice(7)} 1 main/binary-amd64/Packages\n`;
    for (const codename of ['resolute', 'noble']) {
      const tailscale = `Package: tailscale\nVersion: ${NEXT}\nSHA256: ${hex('8')}\n`;
      routes[`https://pkgs.tailscale.com/stable/ubuntu/dists/${codename}/main/binary-amd64/Packages`] = tailscale;
      routes[`https://pkgs.tailscale.com/stable/ubuntu/dists/${codename}/InRelease`] =
        `SHA256:\n ${sha(tailscale).slice(7)} 1 main/binary-amd64/Packages\n`;
    }

    const image = (registry, repository, tag) => {
      const manifest = JSON.stringify({ schemaVersion: 2, manifests: [], repository, tag });
      if (registry === 'ghcr') {
        routes[`https://ghcr.io/token?scope=repository:${repository}:pull`] = { token: 't' };
        routes[`https://ghcr.io/v2/${repository}/manifests/${tag}`] = manifest;
        return;
      }
      routes[`https://auth.docker.io/token?service=registry.docker.io&scope=repository:${repository}:pull`] = { token: 't' };
      routes[`https://registry-1.docker.io/v2/${repository}/manifests/${tag}`] = manifest;
      routes[`https://hub.docker.com/v2/repositories/${repository}/tags/${tag}`] = { digest: sha(manifest) };
    };
    image('hub', 'library/caddy', `${NEXT}-builder`);
    image('ghcr', 'coder/coder', `v${NEXT}`);
    image('hub', 'library/postgres', '99.1');
    image('hub', 'portainer/portainer-ee', NEXT);

    routes[`https://github.com/caddyserver/caddy/releases/download/v${NEXT}/caddy_${NEXT}_checksums.txt`] =
      `${hex('c', 128)}  caddy_${NEXT}_linux_amd64.tar.gz\n`;
    routes[`https://sum.golang.org/lookup/github.com/caddy-dns/cloudflare@v${NEXT}`] =
      `1\ngithub.com/caddy-dns/cloudflare v${NEXT} h1:abc123=\n`;
    routes[`https://releases.hashicorp.com/vault/${NEXT}/vault_${NEXT}_SHA256SUMS`] = `${hex('d')}  vault_${NEXT}_linux_amd64.zip\n`;
    routes[`https://github.com/prometheus/node_exporter/releases/download/v${NEXT}/sha256sums.txt`] =
      `${hex('e')}  node_exporter-${NEXT}.linux-amd64.tar.gz\n`;
    routes[`https://github.com/sigstore/cosign/releases/download/v${NEXT}/cosign_checksums.txt`] = `${hex('f')}  cosign-linux-amd64\n`;
    return routes;
  }

  /** The files the host bump reads or is held to, as the repository has them now. */
  const repositoryFiles = () => ({
    [GROUP_VARS_PATH]: real(GROUP_VARS_PATH),
    [BOOTSTRAP_PATH]: real(BOOTSTRAP_PATH),
    [CADDY_TEST_PATH]: real(CADDY_TEST_PATH),
    [DOCKER_CLI_FIXTURE_PATH]: real(DOCKER_CLI_FIXTURE_PATH),
  });

  /** The real bumpers over `files`, with every watched product BEHIND (PostgreSQL's tag has two parts, the rest three). */
  async function bumpEverything(files) {
    const pins = readPins(files[GROUP_VARS_PATH]);
    const rows = Object.keys(LABELS).map((key) => ({
      key,
      label: LABELS[key],
      pinned: pins[key],
      latest: key === 'postgres' ? '99.1' : NEXT,
      status: 'BEHIND',
    }));
    return planHost({
      text: files[GROUP_VARS_PATH],
      files: { [CADDY_TEST_PATH]: files[CADDY_TEST_PATH], [BOOTSTRAP_PATH]: files[BOOTSTRAP_PATH] },
      rows,
      http: makeHttp(fakeFetch(publishers())),
    });
  }

  /** Every (file, key) the plan edited, once. The Docker CLI fixture is moved by its own script, not by the plan, so it is added. */
  function movedBy(plan) {
    const seen = new Map();
    for (const { file, where } of plan.applied.flatMap((bump) => bump.changes)) seen.set(`${file}|${where}`, { file, where });
    return [...seen.values(), { file: DOCKER_CLI_FIXTURE_PATH, where: 'dockerCli' }];
  }

  // Every line the host bump edits (plus the Docker CLI fixture's, which its own script moves).
  // The comments beside each are held to the rule, so a bumper that stops editing one of
  // these, or starts on another, must change this list on purpose: look at the comments
  // beside the line that is added, and drop the ones that are no longer moved.
  const EDITED = [
    ...['resolute', 'noble'].flatMap((codename) =>
      ['engine', 'containerd', 'buildx', 'compose'].map((key) => [GROUP_VARS_PATH, `docker_release_pins.${codename}.${key}`])
    ),
    ...[
      'caddy_version',
      'caddy_builder_image_tag',
      'caddy_builder_image_digest',
      'caddy_cloudflare_module_version',
      'coder_image_tag',
      'coder_image_digest',
      'coder_postgres_image_tag',
      'coder_postgres_image_digest',
      'portainer_image_tag',
      'portainer_image_digest',
      'vault_version',
      'vault_checksum',
      'node_exporter_version',
      'node_exporter_checksum',
      'labs_agent_node_version',
      'cosign_version',
      'cosign_checksum',
      'tailscale_version',
    ].map((key) => [GROUP_VARS_PATH, key]),
    [CADDY_TEST_PATH, 'CADDY_SHA512'],
    [BOOTSTRAP_PATH, 'COSIGN_VERSION'],
    [BOOTSTRAP_PATH, 'COSIGN_SHA256'],
    [DOCKER_CLI_FIXTURE_PATH, 'dockerCli'],
  ]
    .map(([file, where]) => `${file} ${where}`)
    .sort();

  /**
   * The check and the host plan over the real files for Vault alone, read
   * through `fetchImpl`: Vault's index says NEXT is out, and its SHA256SUMS
   * is in publishers(). Only the Vault row is planned, so the other products'
   * current rows do not send their re-reads to this fake.
   */
  async function vaultWeek(fetchImpl) {
    const files = repositoryFiles();
    const pins = readPins(files[GROUP_VARS_PATH]);
    const { retry } = noWait();
    const readers = Object.fromEntries(Object.keys(LABELS).map((key) => [key, async () => pins[key]]));
    readers.vault = sources({}, { fetchImpl, retry }).vault;
    const { rows, exitCode } = await check({ pins, readers });
    const plan = await planHost({
      text: files[GROUP_VARS_PATH],
      files: { [CADDY_TEST_PATH]: files[CADDY_TEST_PATH], [BOOTSTRAP_PATH]: files[BOOTSTRAP_PATH] },
      rows: rows.filter((row) => row.key === 'vault'),
      http: makeHttp(fetchImpl, { retry }),
    });
    return { files, pins, exitCode, plan };
  }
  const vaultIndex = 'https://releases.hashicorp.com/vault/index.json';
  const vaultSums = `https://releases.hashicorp.com/vault/${NEXT}/vault_${NEXT}_SHA256SUMS`;
  const withVaultIndex = () => ({ ...publishers(), [vaultIndex]: { versions: { [NEXT]: {} } } });

  it('bumps a publisher that failed once and then answered (#1447)', async () => {
    const { impl, calls } = flaky(fakeFetch(withVaultIndex()), { [vaultIndex]: [406], [vaultSums]: [503] });
    const { exitCode, plan } = await vaultWeek(impl);
    expect(exitCode).toBe(1);
    expect(plan.notes).toEqual([]);
    expect(plan.applied.map((bump) => bump.key)).toEqual(['vault']);
    expect(plan.files[GROUP_VARS_PATH]).toContain(`vault_version: "${NEXT}"\n`);
    expect(plan.files[GROUP_VARS_PATH]).toContain(`vault_checksum: sha256:${hex('d')}`);
    expect(calls.filter((c) => c.url === vaultIndex)).toHaveLength(2);
    expect(calls.filter((c) => c.url === vaultSums)).toHaveLength(2);
  });

  it('keeps a publisher that never answers out of the edits, and says so in the notes with the address and the status (#1447)', async () => {
    const { impl } = flaky(fakeFetch(withVaultIndex()), { [vaultIndex]: [406, 406, 406] });
    const { files, pins, exitCode, plan } = await vaultWeek(impl);
    expect(exitCode).toBe(2);
    expect(plan.applied).toEqual([]);
    // Every file as it was, so the host patch is empty and no pull request is
    // opened for it; the weekly issue carries the note (lab-supply-chain-steps.test.mjs).
    for (const [path, after] of Object.entries(plan.files)) expect(after, path).toBe(files[path]);
    expect(plan.notes).toHaveLength(1);
    expect(plan.notes[0]).toMatchObject({ label: LABELS.vault, from: pins.vault, to: 'unknown' });
    const notes = renderNotes(plan.notes);
    expect(notes).toContain(`**${LABELS.vault}** ${pins.vault} → unknown: its publisher could not be read`);
    expect(notes).toContain(`${vaultIndex}: HTTP 406 (tried 3 times)`);
    expect(notes).toContain('whether a newer release exists is not known');
  });

  it("moves every watched product in every file the bump edits, so the pins checked below really are the bump's", async () => {
    const plan = await bumpEverything(repositoryFiles());
    expect(plan.notes).toEqual([]);
    expect(plan.applied.map((bump) => bump.key).sort()).toEqual(Object.keys(LABELS).sort());
    expect(movedBy(plan).map(({ file, where }) => `${file} ${where}`).sort()).toEqual(EDITED);
    expect([...new Set(movedBy(plan).map((p) => p.file))].sort()).toEqual(
      [BOOTSTRAP_PATH, CADDY_TEST_PATH, DOCKER_CLI_FIXTURE_PATH, GROUP_VARS_PATH].sort()
    );
    expect(plan.files[GROUP_VARS_PATH]).toContain(`caddy_version: v${NEXT}\n`);
    expect(plan.files[GROUP_VARS_PATH]).toContain(`labs_agent_node_version: "${NEXT}-1nodesource1"\n`);
    expect(plan.files[BOOTSTRAP_PATH]).toContain(`COSIGN_VERSION=${NEXT}\n`);
    expect(plan.files[GROUP_VARS_PATH]).toContain(`tailscale_version: "${NEXT}"\n`);
  });

  it('has no comment beside a pin that names a version or a digest today (the bot pull request #1423 had three that contradicted its pins)', async () => {
    const files = repositoryFiles();
    const plan = await bumpEverything(files);
    expect(pinCommentProblems(files, movedBy(plan)).map(describePinCommentProblem)).toEqual([]);
  });

  it('leaves no comment contradicting a pin after it has moved every value', async () => {
    const files = repositoryFiles();
    const plan = await bumpEverything(files);
    const after = { ...files, ...plan.files };
    expect(after[GROUP_VARS_PATH]).not.toBe(files[GROUP_VARS_PATH]);
    expect(pinCommentProblems(after, movedBy(plan)).map(describePinCommentProblem)).toEqual([]);
  });

  it('catches a bump that moves a value whose comment still names the old one, and says where', async () => {
    const files = repositoryFiles();
    const old = setYamlScalar(files[GROUP_VARS_PATH], ['labs_agent_node_version'], 'x').from;
    const lines = files[GROUP_VARS_PATH].split('\n');
    const at = lines.findIndex((l) => l.startsWith('labs_agent_node_version:'));
    lines.splice(at, 0, `# The newest nodejs is ${old}, read 2026-10-27.`);
    const stale = { ...files, [GROUP_VARS_PATH]: lines.join('\n') };

    const plan = await bumpEverything(stale);
    const moved = movedBy(plan);
    const before = pinCommentProblems(stale, moved).filter((p) => p.token === old);
    expect(before).toHaveLength(1);
    expect(before[0]).toMatchObject({ line: at + 1, repeats: true });

    const found = pinCommentProblems({ ...stale, ...plan.files }, moved).filter((p) => p.token === old);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ file: GROUP_VARS_PATH, line: at + 1, kind: 'version', repeats: false });
    expect(found[0].pins[0].value).toBe(`${NEXT}-1nodesource1`);
    const message = describePinCommentProblem(found[0]);
    expect(message).toContain(`${GROUP_VARS_PATH}:${at + 1} names the version ${old}`);
    expect(message).toContain(`labs_agent_node_version = ${NEXT}-1nodesource1`);
  });
});

// The weekly issue is opened, kept or closed on whether a set's --notes file
// is empty (lab-supply-chain.yml, "Collect the bump notes"). A move that waits
// on another publisher (a new Kubernetes line before its schemas exist,
// #2196) is printed for the run summary but must never reach that file.
describe('--bump: what goes into the notes file', () => {
  const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'lab-pins-upstream.mjs'), 'utf8');
  const body = source.slice(source.indexOf('async function bumpMain('), source.indexOf('async function main('));

  it('writes only the notes to --notes, and prints the waiting lines to the summary', () => {
    expect(body).toContain('const notes = bump.renderNotes(plan.notes);');
    expect(body).toContain('if (notesAt) writeFileSync(notesAt, notes);');
    expect(body).toContain('const waiting = bump.renderWaiting(plan.waiting ?? []);');
    expect(body).toContain('if (waiting) process.stdout.write(`\\n${waiting}`);');
    expect(body.match(/writeFileSync\(notesAt,[^)]*\)/g)).toEqual(['writeFileSync(notesAt, notes)']);
  });
});
