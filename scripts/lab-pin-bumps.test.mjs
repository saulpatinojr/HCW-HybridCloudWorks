import { describe, it, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  BOOTSTRAP_PATH,
  CADDY_TEST_PATH,
  CAPABILITIES_PATH,
  CODER_TEMPLATE_PATH,
  CODER_TEMPLATE_PATHS,
  CURL_INFO_URL,
  DOCKERFILE_PATH,
  DOCKER_GUIDE_PAGE_PATH,
  GIT_RELEASES_URL,
  GIT_SUMS_URL,
  GROUP_VARS_PATH,
  HOST_BUMPERS,
  PYPI,
  README_BASE_RE,
  README_PATH,
  SANDBOX_DOCKERFILE_PATH,
  SCHEMA_TREE_URL,
  VERSIONS_ENV_PATH,
  aptIndex,
  aptPick,
  compareDebian,
  curlInfoSha256,
  dockerCliDeb,
  exactPin,
  goSumHash,
  inReleaseSha256,
  makeHttp,
  newestCurlInfo,
  newestKernelOrgGit,
  normalizePyName,
  parseImageRef,
  planHost,
  planImageBase,
  planImageDigests,
  planImageTools,
  readAnsibleCoreDeps,
  readEnv,
  readManifest,
  registryOf,
  requirementsOf,
  renderEvidence,
  renderNotes,
  renderPlan,
  renderReadmeBaseProse,
  renderWaiting,
  replaceEvery,
  replaceFrom,
  resolveTag,
  setCheckedOn,
  setEnvValue,
  setYamlScalar,
  sumsLine,
  wheelTags,
} from './lib/lab-pin-bumps.mjs';
import { LABELS } from './lab-pins-upstream.mjs';

/** A value matched literally inside a RegExp: every metacharacter escaped, not only the dots of a version. */
const escapeRegExp = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const real = (path) => readFileSync(join(REPO, path), 'utf8');
const sha = (s) => `sha256:${createHash('sha256').update(s).digest('hex')}`;
const hex = (c) => c.repeat(64);

/** A fetch that serves a fixed map of URL → body (string or object) with optional headers; anything else 404s. */
function fakeFetch(routes) {
  return async (url) => {
    const route = routes[url];
    if (route === undefined) return new Response('not found', { status: 404 });
    const { body, headers = {} } = typeof route === 'object' && 'body' in route ? route : { body: route };
    const bytes = typeof body === 'string' ? body : JSON.stringify(body);
    return new Response(bytes, { status: 200, headers });
  };
}

describe('editing one line', () => {
  // A slice shaped as group_vars is, rather than the live file: a pin bump
  // moves the live values, and a test that named them broke on #1122.
  const groupVars = [
    '# docker_release_pins: the same upstream version for both releases.',
    'docker_release_pins:',
    '  resolute:',
    '    engine: "5:29.8.1-1~ubuntu.26.04~resolute"',
    '    containerd: "2.3.6-1"',
    '  noble:',
    '    engine: "5:29.8.1-1~ubuntu.24.04~noble"',
    '    containerd: "2.3.6-1"',
    '',
    'coder_image: ghcr.io/coder/coder',
    'coder_image_tag: v2.38.0',
    'coder_postgres_image_tag: "18.6"',
    '',
  ].join('\n');

  it('moves one codename entry of docker_release_pins and keeps the quotes', () => {
    const { text, from, line } = setYamlScalar(groupVars, ['docker_release_pins', 'noble', 'engine'], '5:29.9.0-1~ubuntu.24.04~noble');
    expect(from).toBe('5:29.8.1-1~ubuntu.24.04~noble');
    expect(text.split('\n')[line - 1]).toBe('    engine: "5:29.9.0-1~ubuntu.24.04~noble"');
    const changed = text.split('\n').filter((l, i) => l !== groupVars.split('\n')[i]);
    expect(changed).toHaveLength(1);
    expect(text).toContain('    engine: "5:29.8.1-1~ubuntu.26.04~resolute"');
  });

  it('the live group_vars has the shape the slice above assumes', () => {
    const live = real(GROUP_VARS_PATH);
    for (const codename of ['resolute', 'noble']) {
      expect(setYamlScalar(live, ['docker_release_pins', codename, 'engine'], 'x').from).toMatch(/^5:\d+\.\d+\.\d+-1~ubuntu\./);
    }
    expect(setYamlScalar(live, ['coder_image'], 'x').from).toBe('ghcr.io/coder/coder');
  });

  it('replaces every occurrence of a literal and refuses none', () => {
    expect(replaceEvery('a python:1 b python:1', 'python:1', 'python:2', 'tag')).toEqual({ text: 'a python:2 b python:2', from: 'python:1', count: 2 });
    expect(() => replaceEvery('nothing here', 'python:1', 'python:2', 'tag')).toThrow(/tag: no occurrence/);
  });

  it('edits an unquoted top-level scalar and does not confuse a key with its prefix', () => {
    const { text, from } = setYamlScalar(groupVars, ['coder_image'], 'ghcr.io/coder/coder2');
    expect(from).toBe('ghcr.io/coder/coder');
    expect(text).toContain('coder_image: ghcr.io/coder/coder2\n');
    expect(text).toContain('coder_image_tag: v2.38.0\n');
    expect(setYamlScalar(groupVars, ['coder_postgres_image_tag'], '18.7').text).toContain('coder_postgres_image_tag: "18.7"\n');
  });

  it('refuses a key that is absent, and a value that is not a scalar on its line', () => {
    expect(() => setYamlScalar(groupVars, ['no_such_pin'], 'x')).toThrow(/found 0/);
    expect(() => setYamlScalar(groupVars, ['docker_release_pins'], 'x')).toThrow(/not a scalar/);
    expect(() => setYamlScalar(groupVars, ['docker_release_pins', 'jammy', 'engine'], 'x')).toThrow(/found 0/);
  });

  it('sets one versions.env line and refuses a missing one', () => {
    const env = real(VERSIONS_ENV_PATH);
    const { text, from } = setEnvValue(env, 'BASE_DIGEST', `sha256:${hex('a')}`);
    expect(from).toBe(readEnv(env).BASE_DIGEST);
    expect(readEnv(text).BASE_DIGEST).toBe(`sha256:${hex('a')}`);
    expect(() => setEnvValue(env, 'NOPE', 'x')).toThrow(/found 0/);
  });

  it('replaces every external FROM in the Dockerfile and none of its stages', () => {
    const env = readEnv(real(VERSIONS_ENV_PATH));
    const dockerfile = real(DOCKERFILE_PATH);
    const oldRef = `${env.BASE_IMAGE}@${env.BASE_DIGEST}`;
    const { text, count } = replaceFrom(dockerfile, oldRef, `python:9.9.9-slim-trixie@sha256:${hex('b')}`);
    expect(count).toBeGreaterThanOrEqual(2);
    expect(text).not.toContain(`FROM ${oldRef}`);
    expect(text).toContain('FROM fetch AS vendor');
    expect(() => replaceFrom(dockerfile, 'python:0@sha256:0', 'x')).toThrow(/no FROM/);
    const sandbox = real(SANDBOX_DOCKERFILE_PATH);
    expect(replaceFrom(sandbox, `${env.SANDBOX_BASE_IMAGE}@${env.SANDBOX_BASE_DIGEST}`, 'x').count).toBe(1);
  });
});

describe('reading publisher indexes', () => {
  const packages = [
    'Package: docker-ce\nVersion: 5:29.8.2-1~ubuntu.26.04~resolute\nFilename: pool/docker-ce_29.8.2.deb\nSHA256: ' + hex('1'),
    'Package: docker-ce-cli\nVersion: 5:29.8.2-1~ubuntu.26.04~resolute\nSHA256: ' + hex('2'),
    'Package: docker-ce\nVersion: 5:29.8.1-1~ubuntu.26.04~resolute\nSHA256: ' + hex('3'),
    'Package: containerd.io\nVersion: 2.3.7-1~ubuntu.26.04~resolute',
  ].join('\n\n');

  it('picks the newest Debian revision of one upstream version', () => {
    const rebuilt = [
      `Package: docker-buildx-plugin\nVersion: 0.37.1-1~ubuntu.26.04~resolute\nSHA256: ${hex('1')}`,
      `Package: docker-buildx-plugin\nVersion: 0.37.1-2~ubuntu.26.04~resolute\nSHA256: ${hex('2')}`,
    ].join('\n\n');
    expect(aptPick(rebuilt, 'docker-buildx-plugin', '0.37.1').version).toBe('0.37.1-2~ubuntu.26.04~resolute');
    expect(compareDebian('5:29.8.2-1~ubuntu.26.04~resolute', '5:29.8.10-1~ubuntu.26.04~resolute')).toBe(-1);
    expect(compareDebian('26.10.0-1nodesource1', '26.10.0-1nodesource1')).toBe(0);
  });

  it('picks the one stanza for an upstream version, with its SHA256', () => {
    expect(aptPick(packages, 'docker-ce', '29.8.2')).toEqual({
      version: '5:29.8.2-1~ubuntu.26.04~resolute',
      sha256: hex('1'),
      filename: 'pool/docker-ce_29.8.2.deb',
    });
    expect(() => aptPick(packages, 'docker-ce', '30.0.0')).toThrow(/not in the index/);
    expect(() => aptPick(packages, 'containerd.io', '2.3.7')).toThrow(/no SHA256/);
  });

  it('reads the SHA256 InRelease lists for an index, and nothing from the MD5 section', () => {
    const inRelease = [
      '-----BEGIN PGP SIGNED MESSAGE-----',
      'Suite: resolute',
      'MD5Sum:',
      ` ${'f'.repeat(32)}  154747 stable/binary-amd64/Packages`,
      'SHA256:',
      ` ${hex('c')}  154747 stable/binary-amd64/Packages`,
      ` ${hex('d')}  27784 stable/binary-amd64/Packages.bz2`,
      '-----BEGIN PGP SIGNATURE-----',
    ].join('\n');
    expect(inReleaseSha256(inRelease, 'stable/binary-amd64/Packages')).toBe(hex('c'));
    expect(inReleaseSha256(inRelease, 'stable/binary-arm64/Packages')).toBeNull();
  });

  it('reads a sha512sum line when asked for 128 hex digits', () => {
    const sums = `${'c'.repeat(128)}  caddy_9.9.9_linux_amd64.tar.gz\n${'d'.repeat(128)}  caddy_9.9.9_linux_arm64.tar.gz\n`;
    expect(sumsLine(sums, 'caddy_9.9.9_linux_amd64.tar.gz', 128)).toBe('c'.repeat(128));
    expect(sumsLine(sums, 'caddy_9.9.9_linux_amd64.tar.gz')).toBeNull();
  });

  it('aptIndex awaits the InRelease verifier before trusting the list, and a refusal is the read refused', async () => {
    const base = 'https://download.docker.com/linux/ubuntu/dists/resolute';
    const packages = 'Package: docker-ce-cli\nVersion: 5:29.9.0-1~ubuntu.26.04~resolute\nSHA256: ' + hex('1') + '\n';
    const inRelease = `SHA256:\n ${sha(packages).slice(7)} 1 stable/binary-amd64/Packages\n`;
    const routes = { [`${base}/stable/binary-amd64/Packages`]: packages, [`${base}/InRelease`]: inRelease };
    const seen = vi.fn();
    const index = await aptIndex(makeHttp(fakeFetch(routes)), 'https://download.docker.com/linux/ubuntu', 'dists/resolute', 'stable', {
      verifyInRelease: seen,
    });
    expect(seen).toHaveBeenCalledWith(inRelease, `${base}/InRelease`);
    expect(index.text).toBe(packages);
    const refusing = () => {
      throw new Error('BAD signature');
    };
    await expect(
      aptIndex(makeHttp(fakeFetch(routes)), 'https://download.docker.com/linux/ubuntu', 'dists/resolute', 'stable', { verifyInRelease: refusing })
    ).rejects.toThrow(/BAD signature/);
  });

  it('names the docker-ce-cli .deb for a pinned version string with the SHA256 the index lists', () => {
    const index = [
      'Package: docker-ce-cli',
      'Version: 5:29.9.0-1~ubuntu.26.04~resolute',
      'Filename: dists/resolute/pool/stable/amd64/docker-ce-cli_29.9.0-1~ubuntu.26.04~resolute_amd64.deb',
      `SHA256: ${hex('7')}`,
      '',
      'Package: docker-ce-cli',
      'Version: 5:29.8.1-1~ubuntu.26.04~resolute',
      'Filename: dists/resolute/pool/stable/amd64/docker-ce-cli_29.8.1-1~ubuntu.26.04~resolute_amd64.deb',
      `SHA256: ${hex('8')}`,
      '',
    ].join('\n');
    expect(dockerCliDeb(index, '5:29.9.0-1~ubuntu.26.04~resolute')).toEqual({
      url: 'https://download.docker.com/linux/ubuntu/dists/resolute/pool/stable/amd64/docker-ce-cli_29.9.0-1~ubuntu.26.04~resolute_amd64.deb',
      sha256: hex('7'),
      version: '5:29.9.0-1~ubuntu.26.04~resolute',
    });
    expect(() => dockerCliDeb(index, '5:30.0.0-1~ubuntu.26.04~resolute')).toThrow(/not in the index/);
  });

  it('reads a sha256sum line and a Go checksum database line', () => {
    expect(sumsLine(`${hex('e')}  vault_2.1.2_linux_amd64.zip\n${hex('f')}  vault_2.1.2_darwin_arm64.zip\n`, 'vault_2.1.2_linux_amd64.zip')).toBe(hex('e'));
    expect(sumsLine('', 'x')).toBeNull();
    const lookup = '51560342\ngithub.com/caddy-dns/cloudflare v0.2.5 h1:abc+/=\ngithub.com/caddy-dns/cloudflare v0.2.5/go.mod h1:zzz=\n';
    expect(goSumHash(lookup, 'github.com/caddy-dns/cloudflare', 'v0.2.5')).toBe('h1:abc+/=');
  });

  it('names the registry an image lives in', () => {
    expect(registryOf('caddy').repository).toBe('library/caddy');
    expect(registryOf('portainer/portainer-ee').hubTags).toBe('https://hub.docker.com/v2/repositories/portainer/portainer-ee/tags/');
    expect(registryOf('ghcr.io/coder/coder')).toMatchObject({ host: 'ghcr.io', repository: 'coder/coder', hubTags: null });
    // The lab images' own form since 2026-10-08: the host is not part of the
    // repository name Docker Hub's API takes.
    expect(registryOf('docker.io/hybridcloudworks/hcw-lab')).toMatchObject({
      host: 'registry-1.docker.io',
      repository: 'hybridcloudworks/hcw-lab',
      tokenUrl: 'https://auth.docker.io/token?service=registry.docker.io&scope=repository:hybridcloudworks/hcw-lab:pull',
    });
    expect(registryOf('docker.io/alpine').repository).toBe('library/alpine');
    expect(parseImageRef(`docker.io/hybridcloudworks/hcw-lab:abc@sha256:${hex('0')}`)).toEqual({
      name: 'docker.io/hybridcloudworks/hcw-lab',
      tag: 'abc',
      digest: `sha256:${hex('0')}`,
    });
    expect(parseImageRef('Not An Image')).toBeNull();
  });
});

describe('registry reads', () => {
  const manifest = JSON.stringify({ schemaVersion: 2, manifests: [] });
  const token = 'https://auth.docker.io/token?service=registry.docker.io&scope=repository:library/caddy:pull';
  const url = 'https://registry-1.docker.io/v2/library/caddy/manifests/2.11.7-builder';
  const hub = 'https://hub.docker.com/v2/repositories/library/caddy/tags/2.11.7-builder';

  it('hashes the bytes it was served and refuses a Docker-Content-Digest that disagrees', async () => {
    const good = makeHttp(fakeFetch({ [token]: { token: 't' }, [url]: { body: manifest, headers: { 'docker-content-digest': sha(manifest) } } }));
    expect((await readManifest(good, 'caddy', '2.11.7-builder')).digest).toBe(sha(manifest));
    const bad = makeHttp(fakeFetch({ [token]: { token: 't' }, [url]: { body: manifest, headers: { 'docker-content-digest': `sha256:${hex('0')}` } } }));
    await expect(readManifest(bad, 'caddy', '2.11.7-builder')).rejects.toThrow(/hash to/);
  });

  it('requires Docker Hub\'s API to report the same digest as the registry', async () => {
    const agree = makeHttp(fakeFetch({ [token]: { token: 't' }, [url]: manifest, [hub]: { digest: sha(manifest) } }));
    const resolved = await resolveTag(agree, 'caddy', '2.11.7-builder');
    expect(resolved.digest).toBe(sha(manifest));
    expect(resolved.reads).toHaveLength(2);
    const disagree = makeHttp(fakeFetch({ [token]: { token: 't' }, [url]: manifest, [hub]: { digest: `sha256:${hex('9')}` } }));
    await expect(resolveTag(disagree, 'caddy', '2.11.7-builder')).rejects.toThrow(/Docker Hub's API reports/);
  });
});

describe('the host plan', () => {
  const text = real(GROUP_VARS_PATH);
  const row = (key, pinned, latest, status = 'BEHIND') => ({ key, label: LABELS[key], pinned, latest, status });
  // The live pins, so these tests survive the bumps they describe (#1122
  // moved Docker Engine, Caddy and Vault under a version of this file that
  // named them).
  const pinned = (key) => text.match(new RegExp(`^${key}: "?([^"\\n]+?)"?$`, 'm'))[1];
  const pinnedVault = pinned('vault_version');
  const pinnedCaddy = pinned('caddy_version').replace(/^v/, '');
  const coderTagLine = text.match(/^coder_image_tag: .*$/m)[0];
  const pinnedEngine = text.match(/^ {2}resolute:\n(?: {4}.*\n)*? {4}engine: "5:([0-9.]+)-/m)[1];
  const nextEngine = pinnedEngine.replace(/^(\d+)\.\d+\.\d+$/, '$1.99.0');

  it('has a bump procedure for every pin the check watches', () => {
    expect(Object.keys(HOST_BUMPERS).sort()).toEqual(Object.keys(LABELS).sort());
  });

  it('cosign bumper reads cosign_checksums.txt and edits cosign_version, cosign_checksum, and bootstrap.sh', async () => {
    const checksums = `${hex('c')}  cosign-linux-amd64\n${hex('d')}  cosign-darwin-amd64\n`;
    const http = makeHttp(
      fakeFetch({
        'https://github.com/sigstore/cosign/releases/download/v3.2.0/cosign_checksums.txt': checksums,
      })
    );
    const result = await HOST_BUMPERS.cosign({ http, latest: '3.2.0' });
    expect(result.edits).toHaveLength(4);
    expect(result.edits[0].to).toBe('3.2.0');
    expect(result.edits[1].to).toBe(`sha256:${hex('c')}`);
    expect(result.edits[2].file).toBe(BOOTSTRAP_PATH);
    expect(result.edits[2].where).toBe('COSIGN_VERSION');
    expect(result.edits[2].to).toBe('3.2.0');
    expect(result.edits[3].file).toBe(BOOTSTRAP_PATH);
    expect(result.edits[3].where).toBe('COSIGN_SHA256');
    expect(result.edits[3].to).toBe(hex('c'));
    expect(result.evidence[0].value).toBe(hex('c'));

    const bootstrapSample = `COSIGN_VERSION=3.1.3\nCOSIGN_SHA256=${hex('a')}\n`;
    const step1 = result.edits[2].apply(bootstrapSample);
    const step2 = result.edits[3].apply(step1.text);
    expect(step2.text).toBe(`COSIGN_VERSION=3.2.0\nCOSIGN_SHA256=${hex('c')}\n`);
  });

  it('edits only BEHIND rows, and turns a bump without evidence into a note that edits nothing', async () => {
    const bumpers = {
      vault: async () => ({
        edits: [
          { file: GROUP_VARS_PATH, where: 'vault_version', to: '9.9.9', apply: (t) => setYamlScalar(t, ['vault_version'], '9.9.9') },
          { file: GROUP_VARS_PATH, where: 'vault_checksum', to: `sha256:${hex('e')}`, apply: (t) => setYamlScalar(t, ['vault_checksum'], `sha256:${hex('e')}`) },
        ],
        evidence: [{ item: 'vault_9.9.9_linux_amd64.zip (SHA256)', value: hex('e'), source: 'https://releases.hashicorp.com/vault/9.9.9/vault_9.9.9_SHA256SUMS' }],
      }),
      coder: async () => {
        throw new Error('ghcr.io/coder/coder:v2.39.0: HTTP 404');
      },
      caddy: async () => {
        throw new Error('must not be called for a current row');
      },
    };
    const plan = await planHost({
      text,
      rows: [row('vault', pinnedVault, '9.9.9'), row('coder', '2.38.0', '2.39.0'), row('caddy', pinnedCaddy, pinnedCaddy, 'current')],
      http: null,
      bumpers,
    });
    expect(plan.applied.map((b) => b.key)).toEqual(['vault']);
    const out = plan.files[GROUP_VARS_PATH];
    expect(out).toContain('vault_version: "9.9.9"\n');
    expect(out).toContain(`vault_checksum: sha256:${hex('e')}\n`);
    expect(out).toContain(`${coderTagLine}\n`);
    expect(plan.notes).toEqual([{ label: LABELS.coder, from: '2.38.0', to: '2.39.0', reason: 'ghcr.io/coder/coder:v2.39.0: HTTP 404' }]);
    expect(renderPlan(plan.applied)).toContain('lab-host/ansible/group_vars/all.yml: vault_checksum: sha256:');
    const evidence = renderEvidence(plan.applied, { set: 'host', date: '2026-10-13' });
    expect(evidence).toContain('`node scripts/lab-pins-upstream.mjs --bump host`');
    expect(evidence).toContain(hex('e'));
    expect(evidence).toContain('https://releases.hashicorp.com/vault/9.9.9/vault_9.9.9_SHA256SUMS');
    expect(renderNotes(plan.notes)).toContain('**Coder** 2.38.0 → 2.39.0: ghcr.io/coder/coder:v2.39.0: HTTP 404');
  });

  it('heads the notes with a line that is true of every kind of note, not only an unverified checksum', () => {
    const notes = renderNotes([
      { label: 'Vault', from: '2.2.1', to: 'unknown', reason: 'its publisher could not be read in this run' },
      { label: 'ansible-core release line', from: '2.20.1', to: '2.21.0', reason: 'starts the 2.21 line, which is moved by hand' },
    ]);
    const [heading] = notes.split('\n');
    expect(heading).toMatch(/^Not bumped: nothing was edited for these\. The reason is beside each one:/);
    for (const kind of ['could not be read', 'could not be verified', 'could not be made exactly', 'a new release line', 'no automated bump']) {
      expect(heading).toContain(kind);
    }
    expect(notes).toContain('- **Vault** 2.2.1 → unknown: its publisher could not be read in this run');
  });

  it('re-reads a current image pin and moves its digest when the publisher re-pushed the same tag', async () => {
    const pinned = setYamlScalar(text, ['coder_postgres_image_digest'], 'x').from;
    const rebuilt = JSON.stringify({ rebuilt: true });
    const routes = (manifest) => ({
      'https://auth.docker.io/token?service=registry.docker.io&scope=repository:library/postgres:pull': { token: 't' },
      'https://registry-1.docker.io/v2/library/postgres/manifests/18.6': manifest,
      'https://hub.docker.com/v2/repositories/library/postgres/tags/18.6': { digest: sha(manifest) },
    });
    const plan = await planHost({ text, rows: [row('postgres', '18.6', '18.6', 'current')], http: makeHttp(fakeFetch(routes(rebuilt))) });
    expect(plan.applied).toHaveLength(1);
    expect(plan.applied[0].to).toBe('18.6 (same release, newer build)');
    expect(plan.files[GROUP_VARS_PATH]).toContain(`coder_postgres_image_digest: ${sha(rebuilt)}\n`);
    expect(plan.files[GROUP_VARS_PATH]).not.toContain(pinned);
    expect(plan.files[GROUP_VARS_PATH]).toContain('coder_postgres_image_tag: "18.6"\n');
  });

  it('proposes nothing for a current pin whose re-read matches, and never re-reads a released checksum file', async () => {
    let vaultCalls = 0;
    // The Coder tag the real group_vars pins now, not a version typed here: a
    // typed one stops matching the day the weekly host pull request moves Coder,
    // and that pull request then fails this test (v2.38.1 did, 2026-10-21).
    const pinnedTag = setYamlScalar(text, ['coder_image_tag'], 'x').from;
    const pinnedRelease = pinnedTag.replace(/^v/, '');
    const same = async () => ({
      edits: [{ file: GROUP_VARS_PATH, where: 'coder_image_tag', to: pinnedTag, apply: (t) => setYamlScalar(t, ['coder_image_tag'], pinnedTag) }],
      evidence: [],
    });
    const plan = await planHost({
      text,
      rows: [row('coder', pinnedRelease, pinnedRelease, 'current'), row('vault', '2.1.1', '2.1.1', 'current')],
      http: null,
      bumpers: {
        coder: Object.assign(same, { refresh: true }),
        vault: async () => {
          vaultCalls += 1;
          return { edits: [], evidence: [] };
        },
      },
    });
    expect(plan.applied).toEqual([]);
    expect(plan.notes).toEqual([]);
    expect(plan.files[GROUP_VARS_PATH]).toBe(text);
    expect(vaultCalls).toBe(0);
    expect(HOST_BUMPERS.vault.refresh).toBeUndefined();
    expect(HOST_BUMPERS.postgres.refresh).toBe(true);
    expect(HOST_BUMPERS.containerd.refresh).toBe(true);
  });

  it('moves both codenames of a Docker pin from the signed index chain, with the CLI and the rootless extras riding the engine', async () => {
    const base = 'https://download.docker.com/linux/ubuntu/dists';
    const routes = {};
    for (const [codename, release] of [
      ['resolute', '26.04'],
      ['noble', '24.04'],
    ]) {
      const v = `5:${nextEngine}-1~ubuntu.${release}~${codename}`;
      const packages = `Package: docker-ce\nVersion: ${v}\nSHA256: ${hex('1')}\n\nPackage: docker-ce-cli\nVersion: ${v}\nSHA256: ${hex('2')}\n\nPackage: docker-ce-rootless-extras\nVersion: ${v}\nSHA256: ${hex('3')}\n`;
      routes[`${base}/${codename}/stable/binary-amd64/Packages`] = packages;
      routes[`${base}/${codename}/InRelease`] = `SHA256:\n ${sha(packages).slice(7)} 1 stable/binary-amd64/Packages\n`;
    }
    const plan = await planHost({ text, rows: [row('dockerEngine', pinnedEngine, nextEngine)], http: makeHttp(fakeFetch(routes)) });
    expect(plan.notes).toEqual([]);
    expect(plan.files[GROUP_VARS_PATH]).toContain(`    engine: "5:${nextEngine}-1~ubuntu.26.04~resolute"`);
    expect(plan.files[GROUP_VARS_PATH]).toContain(`    engine: "5:${nextEngine}-1~ubuntu.24.04~noble"`);
    expect(plan.applied[0].evidence.map((e) => e.item)).toContain(`docker-ce-cli 5:${nextEngine}-1~ubuntu.24.04~noble (.deb SHA256)`);
    expect(plan.applied[0].evidence.map((e) => e.item)).toContain(`docker-ce-rootless-extras 5:${nextEngine}-1~ubuntu.26.04~resolute (.deb SHA256)`);
  });

  it('moves tailscale_version from both codenames\' signed index chain, and leaves a note when one codename lacks the release', async () => {
    const pinnedTailscale = text.match(/^tailscale_version: "([0-9.]+)"$/m)[1];
    const base = 'https://pkgs.tailscale.com/stable/ubuntu/dists';
    const routesWith = (noble) => {
      const routes = {};
      for (const [codename, version] of [
        ['resolute', '9.9.9'],
        ['noble', noble],
      ]) {
        const packages = `Package: tailscale\nVersion: ${version}\nSHA256: ${hex('9')}\n`;
        routes[`${base}/${codename}/main/binary-amd64/Packages`] = packages;
        routes[`${base}/${codename}/InRelease`] = `SHA256:\n ${sha(packages).slice(7)} 1 main/binary-amd64/Packages\n`;
      }
      return routes;
    };
    const plan = await planHost({ text, rows: [row('tailscale', pinnedTailscale, '9.9.9')], http: makeHttp(fakeFetch(routesWith('9.9.9'))) });
    expect(plan.notes).toEqual([]);
    expect(plan.files[GROUP_VARS_PATH]).toContain('tailscale_version: "9.9.9"\n');
    expect(plan.applied[0].evidence.map((e) => e.item)).toEqual(['tailscale 9.9.9 for resolute (.deb SHA256)', 'tailscale 9.9.9 for noble (.deb SHA256)']);
    expect(HOST_BUMPERS.tailscale.refresh).toBeUndefined();

    const behind = await planHost({ text, rows: [row('tailscale', pinnedTailscale, '9.9.9')], http: makeHttp(fakeFetch(routesWith('9.9.8'))) });
    expect(behind.applied).toEqual([]);
    expect(behind.files[GROUP_VARS_PATH]).toBe(text);
    expect(behind.notes[0].reason).toMatch(/tailscale 9\.9\.9 is not in the index/);
  });

  it('moves Caddy with the SHA512 the caddy test verifies its release against, or nothing when that file was not read', async () => {
    const manifest = JSON.stringify({ schemaVersion: 2, manifests: [] });
    const sums = `${'c'.repeat(128)}  caddy_9.9.9_linux_amd64.tar.gz\n${'d'.repeat(128)}  caddy_9.9.9_linux_arm64.tar.gz\n`;
    const routes = {
      'https://auth.docker.io/token?service=registry.docker.io&scope=repository:library/caddy:pull': { token: 't' },
      'https://registry-1.docker.io/v2/library/caddy/manifests/9.9.9-builder': manifest,
      'https://hub.docker.com/v2/repositories/library/caddy/tags/9.9.9-builder': { digest: sha(manifest) },
      'https://github.com/caddyserver/caddy/releases/download/v9.9.9/caddy_9.9.9_checksums.txt': sums,
    };
    const caddyTest = `#!/usr/bin/env bash\nCADDY_SHA512='${'a'.repeat(128)}'\necho "$CADDY_SHA512"\n`;
    const plan = await planHost({
      text,
      files: { [CADDY_TEST_PATH]: caddyTest },
      rows: [row('caddy', pinnedCaddy, '9.9.9')],
      http: makeHttp(fakeFetch(routes)),
    });
    expect(plan.notes).toEqual([]);
    expect(plan.files[GROUP_VARS_PATH]).toContain('caddy_version: v9.9.9\n');
    expect(plan.files[GROUP_VARS_PATH]).toContain('caddy_builder_image_tag: 9.9.9-builder\n');
    expect(plan.files[GROUP_VARS_PATH]).toContain(`caddy_builder_image_digest: ${sha(manifest)}\n`);
    expect(plan.files[CADDY_TEST_PATH]).toBe(caddyTest.replace('a'.repeat(128), 'c'.repeat(128)));
    expect(plan.applied[0].evidence.map((e) => e.item)).toContain(
      'caddy_9.9.9_linux_amd64.tar.gz (SHA512; caddy-adapt.test.sh verifies the release it runs against it)'
    );
    expect(plan.applied[0].evidence.map((e) => e.value)).toContain('c'.repeat(128));

    const without = await planHost({ text, rows: [row('caddy', pinnedCaddy, '9.9.9')], http: makeHttp(fakeFetch(routes)) });
    expect(without.applied).toEqual([]);
    expect(without.files[GROUP_VARS_PATH]).toBe(text);
    expect(without.notes[0].reason).toMatch(/caddy-adapt\.test\.sh was not read/);
  });

  it('the live caddy test holds one CADDY_SHA512 line in the shape the bump edits', () => {
    expect(real(CADDY_TEST_PATH).match(/^CADDY_SHA512='[0-9a-f]{128}'$/gm)).toHaveLength(1);
  });

  it('refuses an index whose hash InRelease does not list', async () => {
    const base = 'https://download.docker.com/linux/ubuntu/dists/resolute';
    const routes = {
      [`${base}/stable/binary-amd64/Packages`]: `Package: containerd.io\nVersion: 2.3.7-1~ubuntu.26.04~resolute\nSHA256: ${hex('1')}\n`,
      [`${base}/InRelease`]: `SHA256:\n ${hex('0')} 1 stable/binary-amd64/Packages\n`,
    };
    const plan = await planHost({ text, rows: [row('containerd', '2.3.6', '2.3.7')], http: makeHttp(fakeFetch(routes)) });
    expect(plan.applied).toEqual([]);
    expect(plan.notes[0].reason).toMatch(/InRelease lists/);
    expect(plan.files[GROUP_VARS_PATH]).toBe(text);
  });
});

describe('the image base plan', () => {
  const files = Object.fromEntries(
    [VERSIONS_ENV_PATH, DOCKERFILE_PATH, SANDBOX_DOCKERFILE_PATH, DOCKER_GUIDE_PAGE_PATH, README_PATH].map((p) => [p, real(p)])
  );
  const env = readEnv(files[VERSIONS_ENV_PATH]);
  const [, major, minor] = env.BASE_PYTHON_VERSION.match(/^(\d+)\.(\d+)\.(\d+)$/);
  const variant = env.BASE_IMAGE.replace(/^python:\d+\.\d+\.\d+/, '');
  const lineTag = `${major}.${minor}${variant}`;
  const next = `${major}.${minor}.99`;

  /**
   * A fake Docker Hub for the python line tag and its patch tag. `patch` says
   * how the patch tag's index relates to the line tag's:
   *   same           the same index (the two tags are one image list)
   *   riscv-lag      the line tag also lists a riscv64 image the patch tag
   *                  does not, still the previous CPython; amd64 is shared
   *                  (python:3.14-slim-trixie on 2026-10-31, #1426)
   *   amd64-differs  the patch tag's linux/amd64 image is a different one
   *   no-amd64       the patch tag lists no linux/amd64 image at all
   * `lineAmd64: false` takes the linux/amd64 image out of the line tag's index.
   */
  function registry({ pythonVersion = next, patch = 'same', lineAmd64 = true } = {}) {
    const config = JSON.stringify({ config: { Env: ['PATH=/usr/local/bin', `PYTHON_VERSION=${pythonVersion}`] } });
    const amd64 = JSON.stringify({ schemaVersion: 2, config: { digest: sha(config) } });
    const amd64Entry = { digest: sha(amd64), platform: { os: 'linux', architecture: 'amd64' } };
    // riscv64 manifests are only listed, never read: nothing here pulls them.
    const riscvEntry = (build) => ({ digest: sha(`riscv64 ${build}`), platform: { os: 'linux', architecture: 'riscv64' } });
    const otherAmd64Entry = { digest: sha('another amd64 build'), platform: { os: 'linux', architecture: 'amd64' } };
    const lineManifests = [
      ...(lineAmd64 ? [amd64Entry] : []),
      ...(patch === 'riscv-lag' || !lineAmd64 ? [riscvEntry('previous CPython')] : []),
    ];
    const index = JSON.stringify({ schemaVersion: 2, manifests: lineManifests });
    const patchManifests = {
      same: lineManifests,
      'riscv-lag': [amd64Entry],
      'amd64-differs': [otherAmd64Entry],
      'no-amd64': [riscvEntry('new CPython')],
    }[patch];
    const patchIndex = JSON.stringify({ schemaVersion: 2, manifests: patchManifests });
    const reg = 'https://registry-1.docker.io/v2';
    const hub = 'https://hub.docker.com/v2/repositories';
    const sandboxManifest = JSON.stringify({ sandbox: true });
    const sandbox = parseImageRef(env.SANDBOX_BASE_IMAGE);
    return {
      'https://auth.docker.io/token?service=registry.docker.io&scope=repository:library/python:pull': { token: 't' },
      [`https://auth.docker.io/token?service=registry.docker.io&scope=repository:${sandbox.name}:pull`]: { token: 't' },
      [`${reg}/library/python/manifests/${lineTag}`]: index,
      [`${hub}/library/python/tags/${lineTag}`]: { digest: sha(index) },
      [`${reg}/library/python/manifests/${pythonVersion}${variant}`]: patchIndex,
      [`${hub}/library/python/tags/${pythonVersion}${variant}`]: { digest: sha(patchIndex) },
      [`${reg}/library/python/manifests/${sha(amd64)}`]: amd64,
      [`${reg}/library/python/blobs/${sha(config)}`]: config,
      [`${reg}/${sandbox.name}/manifests/${sandbox.tag}`]: sandboxManifest,
      [`${hub}/${sandbox.name}/tags/${sandbox.tag}`]: { digest: sha(sandboxManifest) },
      _index: index,
      _patchIndex: patchIndex,
      _amd64: sha(amd64),
    };
  }

  /** The live files with BASE_DIGEST (and every FROM) set to `digest`, as if the pin already were that index. */
  function pinnedAt(digest) {
    return {
      ...files,
      [VERSIONS_ENV_PATH]: files[VERSIONS_ENV_PATH].replace(`BASE_DIGEST=${env.BASE_DIGEST}`, `BASE_DIGEST=${digest}`),
      [DOCKERFILE_PATH]: files[DOCKERFILE_PATH].replaceAll(env.BASE_DIGEST, digest),
    };
  }

  it('moves BASE_IMAGE, BASE_DIGEST, BASE_PYTHON_VERSION and every external FROM together', async () => {
    const routes = registry();
    const plan = await planImageBase({ files, http: makeHttp(fakeFetch(routes)), today: new Date('2026-10-14T12:00:00Z') });
    const base = plan.applied.find((b) => b.key === 'base');
    expect(base).toBeTruthy();
    const newEnv = readEnv(plan.files[VERSIONS_ENV_PATH]);
    expect(newEnv.BASE_IMAGE).toBe(`python:${next}${variant}`);
    expect(newEnv.BASE_DIGEST).toBe(sha(routes._index));
    expect(newEnv.BASE_PYTHON_VERSION).toBe(next);
    expect(plan.files[DOCKERFILE_PATH]).toContain(`FROM python:${next}${variant}@${sha(routes._index)} AS runner`);
    expect(plan.files[DOCKERFILE_PATH]).not.toContain(env.BASE_DIGEST);
    expect(base.evidence.map((e) => e.value)).toContain(next);
    // The guide page names the tag and the CPython release; both move (#1123 failed `frontend` without this).
    const page = plan.files[DOCKER_GUIDE_PAGE_PATH];
    expect(page).toContain(`python:${next}${variant}`);
    expect(page).toContain(`CPython ${next}`);
    expect(page).not.toContain(env.BASE_IMAGE);
    expect(page).not.toContain(`CPython ${env.BASE_PYTHON_VERSION}`);
    // And the day the page was last read against the files is the bump's day (CodeRabbit on #1123).
    expect(page).toContain("export const CHECKED_ON = Object.freeze({ iso: '2026-10-14', label: '14 October 2026' });");
    expect(base.changes.find((c) => c.where.startsWith('CHECKED_ON'))).toMatchObject({ to: '2026-10-14' });
    // The lab image README names the same tag and CPython release under its
    // table of targets, and nothing rewrote it until #1604; now it moves with
    // them. Only that sentence is read, so a dated note elsewhere in the
    // README that names the old release cannot fail this.
    const [sentence] = plan.files[README_PATH].match(README_BASE_RE);
    expect(sentence).toBe(renderReadmeBaseProse({ BASE_IMAGE: `python:${next}${variant}`, BASE_PYTHON_VERSION: next }));
    expect(sentence).not.toContain(env.BASE_IMAGE);
    expect(sentence).not.toContain(`CPython ${env.BASE_PYTHON_VERSION}`);
    expect(base.changes.filter((c) => c.file === README_PATH)).toHaveLength(1);
  });

  // The README sentence spans two lines in the file. Its change must still be
  // one row of the pull request's evidence table and one line of --dry-run.
  it('writes the README change as one evidence row and one plan line, whole sentence to whole sentence (#1604)', async () => {
    const plan = await planImageBase({ files, http: makeHttp(fakeFetch(registry())), today: new Date('2026-10-14T12:00:00Z') });
    const base = plan.applied.find((b) => b.key === 'base');
    const flat = (text) => text.replace(/\s+/g, ' ');
    const change = base.changes.find((c) => c.file === README_PATH);
    expect(change.to).toBe(renderReadmeBaseProse({ BASE_IMAGE: `python:${next}${variant}`, BASE_PYTHON_VERSION: next }));
    expect(change.from).toBe(files[README_PATH].match(README_BASE_RE)[0]);

    const evidence = renderEvidence([base], { set: 'image-base', date: '2026-10-14' });
    const rows = evidence.split('\n').filter((line) => line.includes(README_PATH));
    // A backtick in a cell becomes a quote, as code() writes every cell.
    const cell = (text) => `\`${flat(text).replace(/`/g, "'")}\``;
    expect(rows).toEqual([`| ${cell(README_PATH)} | ${cell(change.where)} | ${cell(change.from)} | ${cell(change.to)} |`]);
    // Every line of the edits table is a row: a line break inside a cell
    // would have left half a sentence on a line of its own.
    const table = evidence.slice(evidence.indexOf('| File | Pin | Was | Now |'));
    const tableLines = table.slice(0, table.indexOf('\n\n')).split('\n');
    for (const line of tableLines) expect(line).toMatch(/^\|.*\|$/);

    const planLines = renderPlan([base]).split('\n').filter((line) => line.includes(README_PATH));
    expect(planLines).toEqual([`  ${README_PATH}: ${change.where}: ${flat(change.from)} -> ${flat(change.to)}`]);
  });

  it('shows the README sentence unchanged, from equal to to, when only the digest moves (#1604)', async () => {
    // The same CPython release, rebuilt: a new index digest under the same tag.
    const routes = registry({ pythonVersion: env.BASE_PYTHON_VERSION });
    const plan = await planImageBase({ files, http: makeHttp(fakeFetch(routes)), today: new Date('2026-10-14T12:00:00Z') });
    const base = plan.applied.find((b) => b.key === 'base');
    expect(readEnv(plan.files[VERSIONS_ENV_PATH]).BASE_DIGEST).toBe(sha(routes._index));
    const change = base.changes.find((c) => c.file === README_PATH);
    expect(change.from).toBe(change.to);
    expect(plan.files[README_PATH]).toBe(files[README_PATH]);
  });

  it('setCheckedOn writes the ISO day and its en-GB label, and refuses a page without exactly one such line', () => {
    const page = "x\nexport const CHECKED_ON = Object.freeze({ iso: '2026-10-08', label: '8 October 2026' });\ny\n";
    expect(setCheckedOn(page, new Date('2026-03-01T23:59:00Z'))).toEqual({
      text: "x\nexport const CHECKED_ON = Object.freeze({ iso: '2026-03-01', label: '1 March 2026' });\ny\n",
      from: '2026-10-08',
      to: '2026-03-01',
    });
    expect(() => setCheckedOn('nothing', new Date())).toThrow(/CHECKED_ON: expected one line, found 0/);
    expect(() => setCheckedOn(`${page}${page}`, new Date())).toThrow(/found 2/);
  });

  it('is a note that edits nothing when the guide page was not read', async () => {
    const { [DOCKER_GUIDE_PAGE_PATH]: _page, ...withoutPage } = files;
    const plan = await planImageBase({ files: withoutPage, http: makeHttp(fakeFetch(registry())) });
    expect(plan.applied.filter((b) => b.key === 'base')).toEqual([]);
    // The sandbox base still moves on its own; the python base's three lines do not.
    const after = readEnv(plan.files[VERSIONS_ENV_PATH]);
    expect([after.BASE_IMAGE, after.BASE_DIGEST, after.BASE_PYTHON_VERSION]).toEqual([env.BASE_IMAGE, env.BASE_DIGEST, env.BASE_PYTHON_VERSION]);
    expect(plan.files[DOCKERFILE_PATH]).toBe(files[DOCKERFILE_PATH]);
    expect(plan.notes.map((n) => n.reason).join(' ')).toMatch(/BuildingImagesPage\.jsx was not read/);
  });

  it('is a note that edits nothing when lab-image/README.md was not read (#1604)', async () => {
    // A bump that cannot rewrite the README would leave it naming the old
    // base, so the python base does not move at all without it.
    const { [README_PATH]: _readme, ...withoutReadme } = files;
    const plan = await planImageBase({ files: withoutReadme, http: makeHttp(fakeFetch(registry())) });
    expect(plan.applied.filter((b) => b.key === 'base')).toEqual([]);
    const after = readEnv(plan.files[VERSIONS_ENV_PATH]);
    expect([after.BASE_IMAGE, after.BASE_DIGEST, after.BASE_PYTHON_VERSION]).toEqual([env.BASE_IMAGE, env.BASE_DIGEST, env.BASE_PYTHON_VERSION]);
    expect(plan.files[DOCKER_GUIDE_PAGE_PATH]).toBe(files[DOCKER_GUIDE_PAGE_PATH]);
    expect(plan.notes.map((n) => n.reason).join(' ')).toMatch(/lab-image\/README\.md was not read/);
  });

  it('moves nothing when the patch tag and the line tag carry different linux/amd64 images', async () => {
    const plan = await planImageBase({ files, http: makeHttp(fakeFetch(registry({ patch: 'amd64-differs' }))) });
    expect(plan.applied.filter((b) => b.key === 'base')).toEqual([]);
    expect(plan.files[VERSIONS_ENV_PATH]).toContain(`BASE_DIGEST=${env.BASE_DIGEST}`);
    const reasons = plan.notes.map((n) => n.reason).join(' ');
    expect(reasons).toMatch(/have not settled/);
    expect(reasons).toContain(`linux/amd64 ${sha('another amd64 build')}`);
  });

  it('is current, with no note, when the line tag differs from the pinned patch tag only on riscv64 (#1426)', async () => {
    // 2026-10-31: python:3.14-slim-trixie still listed a riscv64 image on the
    // previous CPython, so its index differed from python:3.14.10-slim-trixie's
    // while the linux/amd64 image was the same one. The pin was current.
    const routes = registry({ pythonVersion: env.BASE_PYTHON_VERSION, patch: 'riscv-lag' });
    expect(sha(routes._index)).not.toBe(sha(routes._patchIndex));
    const pinned = pinnedAt(sha(routes._patchIndex));
    const plan = await planImageBase({ files: pinned, http: makeHttp(fakeFetch(routes)) });
    expect(plan.applied.filter((b) => b.key === 'base')).toEqual([]);
    expect(plan.notes.filter((n) => n.label.startsWith('Lab image base'))).toEqual([]);
    expect(plan.files[VERSIONS_ENV_PATH]).toContain(`BASE_DIGEST=${sha(routes._patchIndex)}`);
    expect(plan.files[DOCKERFILE_PATH]).toBe(pinned[DOCKERFILE_PATH]);
  });

  it('moves to a newer patch tag whose linux/amd64 image matches the line tag, pinning the patch tag\'s own index', async () => {
    const routes = registry({ patch: 'riscv-lag' });
    const plan = await planImageBase({ files, http: makeHttp(fakeFetch(routes)), today: new Date('2026-10-31T12:00:00Z') });
    const base = plan.applied.find((b) => b.key === 'base');
    expect(base).toBeTruthy();
    const newEnv = readEnv(plan.files[VERSIONS_ENV_PATH]);
    expect(newEnv.BASE_IMAGE).toBe(`python:${next}${variant}`);
    // The patch tag's index, not the line tag's: the line tag's will change
    // again when riscv64 catches up, and the patch tag's will not.
    expect(newEnv.BASE_DIGEST).toBe(sha(routes._patchIndex));
    expect(newEnv.BASE_DIGEST).not.toBe(sha(routes._index));
    expect(newEnv.BASE_PYTHON_VERSION).toBe(next);
    expect(plan.files[DOCKERFILE_PATH]).toContain(`FROM python:${next}${variant}@${sha(routes._patchIndex)} AS runner`);
    expect(base.evidence.map((e) => e.value)).toEqual(expect.arrayContaining([sha(routes._index), sha(routes._patchIndex), routes._amd64]));
  });

  it('fails closed, as a note, when the patch tag lists no linux/amd64 image', async () => {
    const plan = await planImageBase({ files, http: makeHttp(fakeFetch(registry({ patch: 'no-amd64' }))) });
    expect(plan.applied.filter((b) => b.key === 'base')).toEqual([]);
    expect(readEnv(plan.files[VERSIONS_ENV_PATH]).BASE_DIGEST).toBe(env.BASE_DIGEST);
    expect(plan.files[DOCKERFILE_PATH]).toBe(files[DOCKERFILE_PATH]);
    expect(plan.notes.map((n) => n.reason).join(' ')).toContain(`no linux/amd64 image in python:${next}${variant}`);
  });

  it('fails closed, as a note, when the line tag lists no linux/amd64 image, whether its index is new or the pin', async () => {
    const routes = registry({ lineAmd64: false });
    for (const given of [files, pinnedAt(sha(routes._index))]) {
      const plan = await planImageBase({ files: given, http: makeHttp(fakeFetch(routes)) });
      expect(plan.applied.filter((b) => b.key === 'base')).toEqual([]);
      // The python base's three lines and the Dockerfile stay put (the fake
      // sandbox base moves on its own, as in every case here).
      const pick = (e) => [e.BASE_IMAGE, e.BASE_DIGEST, e.BASE_PYTHON_VERSION];
      expect(pick(readEnv(plan.files[VERSIONS_ENV_PATH]))).toEqual(pick(readEnv(given[VERSIONS_ENV_PATH])));
      expect(plan.files[DOCKERFILE_PATH]).toBe(given[DOCKERFILE_PATH]);
      // The new note, not imageEnv's older one, and never silently "current".
      const reasons = plan.notes.filter((n) => n.label.startsWith('Lab image base')).map((n) => n.reason);
      expect(reasons).toEqual([expect.stringContaining(`no linux/amd64 image in python:${lineTag}`)]);
    }
  });

  it('moves the sandbox template base and its one FROM, independently of the python base', async () => {
    const plan = await planImageBase({ files, http: makeHttp(fakeFetch(registry({ patch: 'amd64-differs' }))) });
    expect(plan.applied.map((b) => b.key)).toEqual(['sandbox']);
    const sandbox = plan.applied.find((b) => b.key === 'sandbox');
    expect(sandbox).toBeTruthy();
    expect(plan.files[SANDBOX_DOCKERFILE_PATH]).not.toContain(env.SANDBOX_BASE_DIGEST);
    expect(readEnv(plan.files[VERSIONS_ENV_PATH]).SANDBOX_BASE_DIGEST).toBe(sha(JSON.stringify({ sandbox: true })));
  });
});

// The README is read against the real versions.env, not a remembered
// version, so the weekly bump that moves both keeps this green (#1604).
describe('lab-image/README.md names the base image versions.env pins (#1604)', () => {
  const readme = real(README_PATH);
  const env = readEnv(real(VERSIONS_ENV_PATH));
  const flat = (text) => text.replace(/\s+/g, ' ');
  const baseSentences = (text) => [...text.matchAll(new RegExp(README_BASE_RE.source, 'g'))].map((m) => flat(m[1]));

  it('has exactly one base sentence, and it names BASE_IMAGE and BASE_PYTHON_VERSION', () => {
    expect(baseSentences(readme)).toEqual([flat(renderReadmeBaseProse(env))]);
  });

  it('catches a README that names another release than versions.env', () => {
    // Every mention of the pinned release, the tag and the CPython line alike.
    const other = env.BASE_PYTHON_VERSION.replace(/\d+$/, (patch) => String(Number(patch) + 1));
    const stale = readme.split(env.BASE_PYTHON_VERSION).join(other);
    expect(baseSentences(stale)).toHaveLength(1);
    expect(baseSentences(stale)).not.toEqual([flat(renderReadmeBaseProse(env))]);
  });
});

describe('the ansible-core plan (image-base, LAB-13)', () => {
  // The live pins, so these tests survive the bumps they describe.
  const files = Object.fromEntries(
    [VERSIONS_ENV_PATH, DOCKERFILE_PATH, SANDBOX_DOCKERFILE_PATH, DOCKER_GUIDE_PAGE_PATH, README_PATH].map((p) => [p, real(p)])
  );
  const envText = files[VERSIONS_ENV_PATH];
  const env = readEnv(envText);
  const deps = readAnsibleCoreDeps(envText);
  const pinned = env.ANSIBLE_CORE_VERSION;
  const [major, minor] = pinned.split('.');
  const nextPatch = `${major}.${minor}.99`;
  const nextLine = `${major}.${Number(minor) + 1}.0`;
  const nextSha = hex('a');
  // ansible-core 2.21's Requires-Dist, as PyPI's JSON spells it.
  const REQUIRES = ['jinja2>=3.1.0', 'PyYAML>=5.1', 'cryptography', 'packaging', 'resolvelib<2.0.0,>=0.8.0'];
  const LINUX = 'cp314-cp314-manylinux_2_17_x86_64';
  const coreFile = (version, digest, extra = {}) => ({
    packagetype: 'bdist_wheel',
    filename: `ansible_core-${version}-py3-none-any.whl`,
    digests: { sha256: digest },
    yanked: false,
    ...extra,
  });
  const sdist = (name, version) => ({ packagetype: 'sdist', filename: `${name}-${version}.tar.gz`, digests: { sha256: hex('e') }, yanked: false });
  const depWheel = (dep, version, digest, tags = LINUX) => ({
    packagetype: 'bdist_wheel',
    filename: `${dep.name.replace(/-/g, '_')}-${version}-${tags}.whl`,
    digests: { sha256: digest },
    yanked: false,
  });
  const depNamed = (name) => deps.find((d) => normalizePyName(d.name) === name);
  const ansibleNotes = (plan) => plan.notes.filter((n) => n.label.startsWith('ansible-core'));

  /** PyPI's JSON API for the pinned release, one newer patch in its line, and every pinned dependency. */
  function pypi({ latest = nextPatch, releases, next = {}, current = {} } = {}) {
    const routes = {
      [`${PYPI}/ansible-core/json`]: {
        info: { version: latest },
        releases: releases ?? { [pinned]: [coreFile(pinned, env.ANSIBLE_CORE_SHA256)], [nextPatch]: [coreFile(nextPatch, nextSha)] },
      },
      [`${PYPI}/ansible-core/${pinned}/json`]: {
        info: { requires_python: '>=3.12', requires_dist: REQUIRES, ...current.info },
        urls: current.urls ?? [coreFile(pinned, env.ANSIBLE_CORE_SHA256), sdist('ansible_core', pinned)],
      },
      [`${PYPI}/ansible-core/${nextPatch}/json`]: {
        info: { requires_python: '>=3.12', requires_dist: REQUIRES, ...next.info },
        urls: next.urls ?? [coreFile(nextPatch, nextSha), sdist('ansible_core', nextPatch)],
      },
    };
    for (const dep of deps) {
      // The pinned wheel among the others PyPI lists for the release.
      routes[`${PYPI}/${dep.name}/${dep.version}/json`] = {
        info: { requires_dist: [] },
        urls: [depWheel(dep, dep.version, hex('b'), 'cp314-cp314-win_amd64'), depWheel(dep, dep.version, dep.sha256), sdist(dep.name, dep.version)],
      };
    }
    return routes;
  }

  /** A fake fetch that also records every URL it was asked for. */
  function counting(routes) {
    const urls = [];
    const serve = fakeFetch(routes);
    return { urls, fetchImpl: async (url, init) => (urls.push(url), serve(url, init)) };
  }

  it('reads the live ANSIBLE_CORE_DEPS block, and refuses a line in any other shape', () => {
    expect(deps.length).toBeGreaterThan(0);
    expect(new Set(deps.map((d) => normalizePyName(d.name))).size).toBe(deps.length);
    for (const name of ['jinja2', 'pyyaml', 'cryptography', 'packaging', 'resolvelib']) expect(depNamed(name), name).toBeTruthy();
    const broken = envText.replace(deps[0].line, `${deps[0].name}>=${deps[0].version}`);
    expect(() => readAnsibleCoreDeps(broken)).toThrow(/not name==version --hash=sha256/);
    expect(() => readAnsibleCoreDeps('BASE_IMAGE=x\n')).toThrow(/no ANSIBLE_CORE_DEPS block/);
  });

  it('reads Requires-Dist as PyPI writes it: markers kept, extras dropped, names normalised, only == as an exact pin', () => {
    const reqs = requirementsOf(['PyYAML>=5.1', 'resolvelib<2.0.0,>=0.8.0', 'cryptography', 'foo (==1.0)', 'bar[x] >= 2 ; python_version < "3.13"', 'pytest; extra == "test"']);
    expect([...reqs.keys()]).toEqual(['pyyaml', 'resolvelib', 'cryptography', 'foo', 'bar']);
    expect(reqs.get('pyyaml')).toEqual({ name: 'PyYAML', specifier: '>=5.1', marker: '' });
    expect(reqs.get('foo').specifier).toBe('==1.0');
    expect(reqs.get('bar')).toEqual({ name: 'bar', specifier: '>=2', marker: 'python_version < "3.13"' });
    expect(exactPin('==1.0')).toBe('1.0');
    expect(exactPin('===1.0')).toBe('1.0');
    for (const range of ['', '>=1.0', '==1.*', '==1.0,<2', '~=1.0', '!=1.0']) expect(exactPin(range), range).toBeNull();
    expect(wheelTags('markupsafe-3.0.3-cp314-cp314-manylinux2014_x86_64.manylinux_2_17_x86_64.whl')).toBe(
      'cp314-cp314-manylinux2014_x86_64.manylinux_2_17_x86_64'
    );
    expect(wheelTags('pkg-1.0-1-py3-none-any.whl')).toBe('py3-none-any');
    expect(normalizePyName('Ruamel.YAML__clib')).toBe('ruamel-yaml-clib');
  });

  it('moves ANSIBLE_CORE_VERSION and ANSIBLE_CORE_SHA256 to the newest release in the line, every pinned wheel read back once', async () => {
    const { urls, fetchImpl } = counting(pypi());
    const plan = await planImageBase({ files, http: makeHttp(fetchImpl) });
    const bump = plan.applied.find((b) => b.key === 'ansible-core');
    expect(bump).toMatchObject({ from: pinned, to: nextPatch });
    expect(bump.changes.map((c) => c.where)).toEqual(['ANSIBLE_CORE_VERSION', 'ANSIBLE_CORE_SHA256']);
    // Those two lines move and nothing else in the file (the base reads 404 here, so they are notes).
    const before = envText.split('\n');
    expect(plan.files[VERSIONS_ENV_PATH].split('\n').filter((l, i) => l !== before[i])).toEqual([
      `ANSIBLE_CORE_VERSION=${nextPatch}`,
      `ANSIBLE_CORE_SHA256=${nextSha}`,
    ]);
    expect(readAnsibleCoreDeps(plan.files[VERSIONS_ENV_PATH])).toEqual(deps);
    expect(bump.evidence[0]).toMatchObject({ item: `ansible_core-${nextPatch}-py3-none-any.whl (SHA256)`, value: nextSha });
    expect(bump.evidence[0].source).toContain(`${PYPI}/ansible-core/${nextPatch}/json`);
    // Every pinned dependency's wheel, by the hash versions.env pins, read from its release's own JSON: one request each.
    for (const dep of deps) {
      const url = `${PYPI}/${dep.name}/${dep.version}/json`;
      expect(bump.evidence).toContainEqual(expect.objectContaining({ value: dep.sha256, source: url }));
      expect(urls.filter((u) => u === url)).toHaveLength(1);
    }
    expect(ansibleNotes(plan)).toEqual([]);
    expect(renderEvidence(plan.applied, { set: 'image-base', date: '2026-10-15' })).toContain(`### ansible-core (lab image and lab host): ${pinned} → ${nextPatch}`);
  });

  it('reads only the project JSON, and moves and notes nothing, when the pinned release is the newest', async () => {
    const { urls, fetchImpl } = counting(pypi({ latest: pinned, releases: { [pinned]: [coreFile(pinned, env.ANSIBLE_CORE_SHA256)] } }));
    const plan = await planImageBase({ files, http: makeHttp(fetchImpl) });
    expect(plan.applied.filter((b) => b.key === 'ansible-core')).toEqual([]);
    expect(ansibleNotes(plan)).toEqual([]);
    expect(urls.filter((u) => u.startsWith(PYPI))).toEqual([`${PYPI}/ansible-core/json`]);
    expect(plan.files[VERSIONS_ENV_PATH]).toBe(envText);
  });

  it('takes the newest stable patch of the pinned line, past pre-releases and yanked files, and notes a new line rather than taking it', async () => {
    const routes = pypi({
      latest: nextLine,
      releases: {
        [pinned]: [coreFile(pinned, env.ANSIBLE_CORE_SHA256)],
        [nextPatch]: [coreFile(nextPatch, nextSha)],
        [`${major}.${minor}.100rc1`]: [coreFile(`${major}.${minor}.100rc1`, hex('c'))],
        [`${major}.${minor}.101`]: [coreFile(`${major}.${minor}.101`, hex('d'), { yanked: true })],
        [nextLine]: [coreFile(nextLine, hex('f'))],
      },
    });
    const plan = await planImageBase({ files, http: makeHttp(fakeFetch(routes)) });
    expect(plan.applied.find((b) => b.key === 'ansible-core')).toMatchObject({ from: pinned, to: nextPatch });
    const line = plan.notes.find((n) => n.label === 'ansible-core release line');
    expect(line).toMatchObject({ from: pinned, to: nextLine });
    expect(line.reason).toMatch(/moved by hand/);
    expect(line.reason).toContain('.github/workflows/ci.yml');
  });

  it('takes nothing when PyPI names a pre-release as the newest', async () => {
    const plan = await planImageBase({ files, http: makeHttp(fakeFetch(pypi({ latest: `${nextLine}rc1` }))) });
    expect(plan.applied.filter((b) => b.key === 'ansible-core')).toEqual([]);
    expect(ansibleNotes(plan).map((n) => n.reason).join(' ')).toMatch(/not a stable release/);
    expect(plan.files[VERSIONS_ENV_PATH]).toBe(envText);
  });

  it('holds PyPI\'s newest release to the same wheel and yank filter, so an unusable newest patch never hides an older valid one', async () => {
    const newestPatch = `${major}.${minor}.100`;
    // Its only wheel yanked, then an sdist and no wheel at all.
    for (const newestFiles of [[coreFile(newestPatch, hex('d'), { yanked: true })], [sdist('ansible_core', newestPatch)]]) {
      const { urls, fetchImpl } = counting(
        pypi({
          latest: newestPatch,
          releases: { [pinned]: [coreFile(pinned, env.ANSIBLE_CORE_SHA256)], [nextPatch]: [coreFile(nextPatch, nextSha)], [newestPatch]: newestFiles },
        })
      );
      const plan = await planImageBase({ files, http: makeHttp(fetchImpl) });
      expect(plan.applied.find((b) => b.key === 'ansible-core')).toMatchObject({ from: pinned, to: nextPatch });
      expect(ansibleNotes(plan)).toEqual([]);
      expect(urls).not.toContain(`${PYPI}/ansible-core/${newestPatch}/json`);
    }
  });

  it('is a note, and moves nothing, when the project JSON no longer carries the releases map PyPI lists as deprecated', async () => {
    const routes = pypi();
    delete routes[`${PYPI}/ansible-core/json`].releases;
    const plan = await planImageBase({ files, http: makeHttp(fakeFetch(routes)) });
    expect(plan.applied.filter((b) => b.key === 'ansible-core')).toEqual([]);
    expect(ansibleNotes(plan)).toEqual([
      expect.objectContaining({ from: pinned, reason: `${PYPI}/ansible-core/json carries no releases map to choose a release in the ${major}.${minor} line from` }),
    ]);
    expect(plan.files[VERSIONS_ENV_PATH]).toBe(envText);
  });

  it('is a note when PyPI cannot be read, and the base plans go on without it', async () => {
    const plan = await planImageBase({ files, http: makeHttp(fakeFetch({})) });
    expect(ansibleNotes(plan)).toEqual([expect.objectContaining({ from: pinned, reason: `${PYPI}/ansible-core/json: HTTP 404` })]);
    expect(plan.files[VERSIONS_ENV_PATH]).toBe(envText);
  });

  // Each of these is something the plan cannot verify, so the release is a note and versions.env is left as it was.
  const unverifiable = [
    [
      'a pinned dependency\'s hash is not one PyPI serves for that version',
      (routes) => {
        const dep = deps[0];
        routes[`${PYPI}/${dep.name}/${dep.version}/json`] = { info: {}, urls: [depWheel(dep, dep.version, hex('9'))] };
      },
      new RegExp(`lists no wheel of ${deps[0].name} ${escapeRegExp(deps[0].version)} with the SHA256 ANSIBLE_CORE_DEPS pins`),
    ],
    [
      'ANSIBLE_CORE_SHA256 is not PyPI\'s digest for the pinned release',
      (routes) => {
        routes[`${PYPI}/ansible-core/${pinned}/json`].urls = [coreFile(pinned, hex('7'))];
      },
      /ANSIBLE_CORE_SHA256 is not the SHA256 .* so the pin being moved from is itself unverified/,
    ],
    [
      'the new release has more than its one wheel',
      (routes) => {
        routes[`${PYPI}/ansible-core/${nextPatch}/json`].urls.push(coreFile(nextPatch, hex('8'), { filename: `ansible_core-${nextPatch}-py2-none-any.whl` }));
      },
      /not the one wheel ansible_core-/,
    ],
    [
      'the new release moves Requires-Python',
      (routes) => {
        routes[`${PYPI}/ansible-core/${nextPatch}/json`].info.requires_python = '>=3.13';
      },
      /declares Requires-Python >=3\.13, where .* declared >=3\.12/,
    ],
    [
      'the new release changes a requirement other than to an exact pin',
      (routes) => {
        routes[`${PYPI}/ansible-core/${nextPatch}/json`].info.requires_dist = REQUIRES.map((r) => (r.startsWith('jinja2') ? 'jinja2>=3.2.0' : r));
      },
      new RegExp(`requires jinja2>=3\\.2\\.0, where .* required jinja2>=3\\.1\\.0; whether ${depNamed('jinja2').name}==\\S+ still satisfies that is not evaluated here`),
    ],
    [
      'the new release adds a dependency ANSIBLE_CORE_DEPS does not list',
      (routes) => {
        routes[`${PYPI}/ansible-core/${nextPatch}/json`].info.requires_dist = [...REQUIRES, 'rich>=13'];
      },
      /requires rich>=13, which ANSIBLE_CORE_DEPS does not list/,
    ],
    [
      'the new release drops a dependency ANSIBLE_CORE_DEPS still lists',
      (routes) => {
        routes[`${PYPI}/ansible-core/${nextPatch}/json`].info.requires_dist = REQUIRES.filter((r) => r !== 'packaging');
      },
      /no longer requires packaging/,
    ],
  ];
  it.each(unverifiable)('is a note that edits nothing when %s', async (_what, change, reason) => {
    const routes = pypi();
    change(routes);
    const plan = await planImageBase({ files, http: makeHttp(fakeFetch(routes)) });
    expect(plan.applied.filter((b) => b.key === 'ansible-core')).toEqual([]);
    const notes = ansibleNotes(plan);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ label: 'ansible-core (lab image and lab host)', from: pinned, to: nextPatch });
    expect(notes[0].reason).toMatch(reason);
    expect(plan.files[VERSIONS_ENV_PATH]).toBe(envText);
    expect(renderNotes(plan.notes)).toContain(`**ansible-core (lab image and lab host)** ${pinned} → ${nextPatch}`);
  });

  describe('a dependency the new release pins exactly', () => {
    const dep = depNamed('resolvelib');
    const to = '9.9.9';
    const pinnedTags = 'py3-none-any';
    function routesPinning({ movedRequires = [], wheels } = {}) {
      const routes = pypi();
      routes[`${PYPI}/ansible-core/${nextPatch}/json`].info.requires_dist = REQUIRES.map((r) => (r.startsWith('resolvelib') ? `resolvelib==${to}` : r));
      // The pinned resolvelib wheel is pure Python; PyPI lists its other builds beside it.
      routes[`${PYPI}/${dep.name}/${dep.version}/json`] = {
        info: { requires_dist: [] },
        urls: [depWheel(dep, dep.version, hex('3'), 'py2-none-any'), depWheel(dep, dep.version, dep.sha256, pinnedTags)],
      };
      routes[`${PYPI}/${dep.name}/${to}/json`] = {
        info: { requires_dist: movedRequires },
        urls: wheels ?? [depWheel(dep, to, hex('5'), 'py2-none-any'), depWheel(dep, to, hex('6'), pinnedTags), sdist(dep.name, to)],
      };
      return routes;
    }

    it('moves its line to that version, the wheel built for the same tags, and leaves every other line', async () => {
      const plan = await planImageBase({ files, http: makeHttp(fakeFetch(routesPinning())) });
      const bump = plan.applied.find((b) => b.key === 'ansible-core');
      expect(bump).toMatchObject({ from: pinned, to: nextPatch });
      const after = readAnsibleCoreDeps(plan.files[VERSIONS_ENV_PATH]);
      expect(after.find((d) => d.name === dep.name)).toMatchObject({ version: to, sha256: hex('6') });
      expect(after.filter((d) => d.name !== dep.name)).toEqual(deps.filter((d) => d.name !== dep.name));
      expect(bump.changes.map((c) => c.where)).toEqual(['ANSIBLE_CORE_VERSION', 'ANSIBLE_CORE_SHA256', `ANSIBLE_CORE_DEPS ${dep.name}`]);
      expect(bump.changes[2]).toMatchObject({ from: dep.line, to: `${dep.name}==${to} --hash=sha256:${hex('6')}` });
      expect(bump.evidence).toContainEqual(
        expect.objectContaining({ value: hex('6'), source: expect.stringContaining(`${PYPI}/${dep.name}/${to}/json`) })
      );
    });

    it('is a note when that version has no wheel for the same tags', async () => {
      const routes = routesPinning({ wheels: [depWheel(dep, to, hex('5'), 'py2-none-any')] });
      const plan = await planImageBase({ files, http: makeHttp(fakeFetch(routes)) });
      expect(plan.applied.filter((b) => b.key === 'ansible-core')).toEqual([]);
      expect(ansibleNotes(plan)[0].reason).toMatch(new RegExp(`pins resolvelib==${escapeRegExp(to)}, and .* lists 0 wheels with a SHA256 for py3-none-any`));
      expect(plan.files[VERSIONS_ENV_PATH]).toBe(envText);
    });

    it('is a note when that version changes its own requirements', async () => {
      const plan = await planImageBase({ files, http: makeHttp(fakeFetch(routesPinning({ movedRequires: ['newdep>=1'] }))) });
      expect(plan.applied.filter((b) => b.key === 'ansible-core')).toEqual([]);
      expect(ansibleNotes(plan)[0].reason).toMatch(/whose own requirements differ/);
      expect(plan.files[VERSIONS_ENV_PATH]).toBe(envText);
    });
  });
});

describe('the lab image tools and providers plan (image-tools)', () => {
  const envText = real(VERSIONS_ENV_PATH);
  const readmeText = real(README_PATH);
  const files = { [VERSIONS_ENV_PATH]: envText, [README_PATH]: readmeText };
  const env = readEnv(envText);
  // The next minor release after the pin, in the same major line, worked out
  // from the pin in the real file. These cases start from the real
  // versions.env, so a version typed in here stops being "newer" the day the
  // pin reaches it (azurerm 5.10.0 did, and failed this file on the bump that
  // moved it). The routes below are the only answers the planner gets, so
  // whether upstream has really published this release does not matter.
  const nextMinor = (version) => {
    const [major, minor] = version.split('.').map(Number);
    return `${major}.${minor + 1}.0`;
  };

  it('moves terraform when a newer release exists and its sha256sums matches', async () => {
    const nextTf = nextMinor(env.TERRAFORM_VERSION);
    const tfSha = hex('a');
    const routes = {
      'https://releases.hashicorp.com/terraform/index.json': { versions: { [nextTf]: {} } },
      [`https://releases.hashicorp.com/terraform/${nextTf}/terraform_${nextTf}_SHA256SUMS`]: `${tfSha}  terraform_${nextTf}_linux_amd64.zip\n`,
    };
    const plan = await planImageTools({ files, http: makeHttp(fakeFetch(routes)) });
    const bump = plan.applied.find((b) => b.key === 'terraform');
    expect(bump).toBeDefined();
    expect(bump.from).toBe(env.TERRAFORM_VERSION);
    expect(bump.to).toBe(nextTf);
    expect(plan.files[VERSIONS_ENV_PATH]).toContain(`TERRAFORM_VERSION=${nextTf}`);
    expect(plan.files[VERSIONS_ENV_PATH]).toContain(`TERRAFORM_SHA256=${tfSha}`);
  });

  it('moves a provider in the mirror and updates lab-image/README.md mirror prose', async () => {
    const nextAzurerm = nextMinor(env.PROVIDER_AZURERM_VERSION);
    const providerSha = hex('b');
    const routes = {
      'https://registry.terraform.io/v1/providers/hashicorp/azurerm/versions': {
        versions: [{ version: env.PROVIDER_AZURERM_VERSION }, { version: nextAzurerm }],
      },
      [`https://registry.terraform.io/v1/providers/hashicorp/azurerm/${nextAzurerm}/download/linux/amd64`]: {
        shasum: providerSha,
      },
    };
    const plan = await planImageTools({ files, http: makeHttp(fakeFetch(routes)) });
    const bump = plan.applied.find((b) => b.key === 'azurerm');
    expect(bump).toBeDefined();
    expect(bump.to).toBe(nextAzurerm);
    expect(plan.files[VERSIONS_ENV_PATH]).toContain(`PROVIDER_AZURERM_VERSION=${nextAzurerm}`);
    expect(plan.files[VERSIONS_ENV_PATH]).toContain(`PROVIDER_AZURERM_SHA256=${providerSha}`);
    expect(plan.files[README_PATH]).toContain(`The mirror holds azurerm ${nextAzurerm} and`);
  });

  it('records an unreadable provider or checksum as a note without editing the file', async () => {
    const nextAzurerm = nextMinor(env.PROVIDER_AZURERM_VERSION);
    const routes = {
      'https://registry.terraform.io/v1/providers/hashicorp/azurerm/versions': {
        versions: [{ version: nextAzurerm }],
      },
      // download endpoint returns 404
    };
    const plan = await planImageTools({ files, http: makeHttp(fakeFetch(routes)) });
    expect(plan.applied.filter((b) => b.key === 'azurerm')).toEqual([]);
    expect(plan.notes.some((n) => n.label.includes('azurerm') && n.reason.includes('404'))).toBe(true);
    expect(plan.files[VERSIONS_ENV_PATH]).toBe(envText);
    expect(plan.files[README_PATH]).toBe(readmeText);
  });

  // git and curl are built from source in the full target (lab-image/Dockerfile,
  // toolbuild), so their pins move like the other tools: the version from the
  // maker's own release page, the SHA256 from the maker's own checksum.
  describe('git and curl, built from source in the full target', () => {
    const nextPatch = (version) => {
      const [major, minor, patch] = version.split('.').map(Number);
      return `${major}.${minor}.${patch + 1}`;
    };
    const nextGit = nextPatch(env.GIT_VERSION);
    const nextCurl = nextPatch(env.CURL_VERSION);
    const listing = (versions) =>
      versions.map((v) => `<a href="git-${v}.tar.gz">git-${v}.tar.gz</a>  <a href="git-${v}.tar.xz">git-${v}.tar.xz</a>`).join('\n');
    const info = (version, sum) =>
      [`Version: ${version}`, 'Date: 2027-01-01', `Download: https://curl.se/download/curl-${version}.tar.gz`, `sha256: ${sum}`, ''].join('\n');

    it('moves git to the newest x.y.z tarball in the kernel.org folder, with the sum from its signed sha256sums.asc', async () => {
      const routes = {
        [GIT_RELEASES_URL]: listing([env.GIT_VERSION, nextGit, '9.0.0-rc0']),
        [GIT_SUMS_URL]: `-----BEGIN PGP SIGNED MESSAGE-----\nHash: SHA256\n\n${hex('1')}  git-${nextGit}.tar.xz\n${hex('2')}  git-${nextGit}.tar.gz\n-----BEGIN PGP SIGNATURE-----\n`,
      };
      const plan = await planImageTools({ files, http: makeHttp(fakeFetch(routes)) });
      expect(plan.applied.find((b) => b.key === 'git')).toMatchObject({ from: env.GIT_VERSION, to: nextGit });
      const after = readEnv(plan.files[VERSIONS_ENV_PATH]);
      expect(after.GIT_VERSION).toBe(nextGit);
      expect(after.GIT_SHA256).toBe(hex('2'));
    });

    it('does not take a git release candidate, and leaves the pin when it is the newest', async () => {
      expect(newestKernelOrgGit(listing(['2.56.1', '2.57.0-rc0', '2.9.5']))).toBe('2.56.1');
      const plan = await planImageTools({ files, http: makeHttp(fakeFetch({ [GIT_RELEASES_URL]: listing([env.GIT_VERSION]) })) });
      expect(plan.applied.filter((b) => b.key === 'git')).toEqual([]);
      expect(plan.notes.filter((n) => n.label.startsWith('git'))).toEqual([]);
    });

    it('is a note, not an edit, when the git sums file has no line for the tarball', async () => {
      const routes = { [GIT_RELEASES_URL]: listing([nextGit]), [GIT_SUMS_URL]: `${hex('1')}  git-${nextGit}.tar.xz\n` };
      const plan = await planImageTools({ files, http: makeHttp(fakeFetch(routes)) });
      expect(plan.applied.filter((b) => b.key === 'git')).toEqual([]);
      expect(plan.notes.some((n) => n.label.startsWith('git') && n.reason.includes(`git-${nextGit}.tar.gz`))).toBe(true);
      expect(readEnv(plan.files[VERSIONS_ENV_PATH]).GIT_VERSION).toBe(env.GIT_VERSION);
    });

    it('moves curl to the release curl.se/info names, with the sum it lists for that tarball', async () => {
      const plan = await planImageTools({ files, http: makeHttp(fakeFetch({ [CURL_INFO_URL]: info(nextCurl, hex('3')) })) });
      expect(plan.applied.find((b) => b.key === 'curl')).toMatchObject({ from: env.CURL_VERSION, to: nextCurl });
      const after = readEnv(plan.files[VERSIONS_ENV_PATH]);
      expect(after.CURL_VERSION).toBe(nextCurl);
      expect(after.CURL_SHA256).toBe(hex('3'));
    });

    it('takes no curl sum unless the page names that version, that tarball and a 64-digit SHA256', () => {
      const file = `curl-${nextCurl}.tar.gz`;
      expect(curlInfoSha256(info(nextCurl, hex('3')), file, nextCurl)).toBe(hex('3'));
      expect(curlInfoSha256(info(nextCurl, hex('3')), file, '1.0.0')).toBeNull();
      expect(curlInfoSha256(info(nextCurl, hex('3')).replace('.tar.gz', '.zip'), file, nextCurl)).toBeNull();
      expect(curlInfoSha256(info(nextCurl, 'abc'), file, nextCurl)).toBeNull();
      expect(newestCurlInfo('Version: 8.25.0-rc1\n')).toBeNull();
      expect(newestCurlInfo('Version: 8.25\n')).toBeNull();
      expect(newestCurlInfo('Version: 8.25.0.1\n')).toBeNull();
      expect(newestCurlInfo('Version: 8.25.0\n')).toBe('8.25.0');
    });

    it('fails loudly, as a note, when the kernel.org listing or curl.se/info names no release it can read', async () => {
      // A page that changed shape must never read as "already the newest":
      // the image scan most likely misses source-built git and curl, so this bump
      // is what keeps them current.
      const routes = {
        [GIT_RELEASES_URL]: '<html><body>moved: see the new download page</body></html>',
        [CURL_INFO_URL]: 'Release: 8.99.0\nsha256 is elsewhere now\n',
      };
      const plan = await planImageTools({ files, http: makeHttp(fakeFetch(routes)) });
      expect(plan.applied.filter((b) => b.key === 'git' || b.key === 'curl')).toEqual([]);
      const gitNote = plan.notes.find((n) => n.label.startsWith('git'));
      const curlNote = plan.notes.find((n) => n.label.startsWith('curl'));
      expect(gitNote?.reason).toContain(`${GIT_RELEASES_URL} names no git release`);
      expect(curlNote?.reason).toContain(`${CURL_INFO_URL} names no curl release`);
      expect(readEnv(plan.files[VERSIONS_ENV_PATH]).GIT_VERSION).toBe(env.GIT_VERSION);
      expect(readEnv(plan.files[VERSIONS_ENV_PATH]).CURL_VERSION).toBe(env.CURL_VERSION);
    });

    it('is a note, not an edit, when curl.se/info gives no usable sum', async () => {
      const plan = await planImageTools({ files, http: makeHttp(fakeFetch({ [CURL_INFO_URL]: info(nextCurl, 'none') })) });
      expect(plan.applied.filter((b) => b.key === 'curl')).toEqual([]);
      expect(plan.notes.some((n) => n.label.startsWith('curl'))).toBe(true);
      expect(readEnv(plan.files[VERSIONS_ENV_PATH]).CURL_SHA256).toBe(env.CURL_SHA256);
    });
  });

  // kubectl and the schemas kubeconform checks against are meant to sit on one
  // Kubernetes line (#1323). The schema pins are a commit and a tree hash no
  // publisher serves a checksum for, so the bump moves kubectl within its line
  // and only reports a new line, which is moved by hand.
  describe('kubectl and the Kubernetes schemas kubeconform checks against', () => {
    const lineOf = (version) => version.split('.').slice(0, 2).join('.');
    const [kubeMajor, kubeMinor, kubePatch] = env.KUBECTL_VERSION.split('.').map(Number);
    const nextPatch = `${kubeMajor}.${kubeMinor}.${kubePatch + 1}`;
    const nextLine = `${kubeMajor}.${kubeMinor + 1}.0`;
    const kubectlSha = hex('c');
    const SCHEMA_KEYS = ['KUBERNETES_JSON_SCHEMA_COMMIT', 'KUBERNETES_JSON_SCHEMA_DIR', 'KUBERNETES_JSON_SCHEMA_SHA256'];
    const routesFor = ({ newest, inLine }) => ({
      'https://dl.k8s.io/release/stable.txt': `v${newest}\n`,
      [`https://dl.k8s.io/release/stable-${lineOf(env.KUBECTL_VERSION)}.txt`]: `v${inLine}\n`,
      [`https://dl.k8s.io/release/v${inLine}/bin/linux/amd64/kubectl.sha256`]: `${kubectlSha}\n`,
    });
    const plan = (routes) => planImageTools({ files, http: makeHttp(fakeFetch(routes)) });
    const kubectlBump = (result) => result.applied.find((b) => b.key === 'kubectl');
    const lineNotes = (result) => result.notes.filter((n) => n.label === 'Kubernetes release line');

    it('has a schema directory on the same line as kubectl in the real versions.env', () => {
      const dir = /^v(\d+\.\d+)\.\d+-standalone-strict$/.exec(env.KUBERNETES_JSON_SCHEMA_DIR ?? '');
      expect(dir, `KUBERNETES_JSON_SCHEMA_DIR is ${env.KUBERNETES_JSON_SCHEMA_DIR}`).not.toBeNull();
      expect(dir[1], `KUBERNETES_JSON_SCHEMA_DIR ${env.KUBERNETES_JSON_SCHEMA_DIR} against KUBECTL_VERSION ${env.KUBECTL_VERSION}`).toBe(
        lineOf(env.KUBECTL_VERSION)
      );
    });

    it('moves a patch release of the pinned line and leaves the schema pins where they are', async () => {
      const result = await plan(routesFor({ newest: nextPatch, inLine: nextPatch }));
      expect(kubectlBump(result)).toMatchObject({ from: env.KUBECTL_VERSION, to: nextPatch });
      const after = readEnv(result.files[VERSIONS_ENV_PATH]);
      expect(after.KUBECTL_VERSION).toBe(nextPatch);
      expect(after.KUBECTL_SHA256).toBe(kubectlSha);
      for (const key of SCHEMA_KEYS) expect(after[key]).toBe(env[key]);
      expect(/^v(\d+\.\d+)\./.exec(after.KUBERNETES_JSON_SCHEMA_DIR)[1]).toBe(lineOf(after.KUBECTL_VERSION));
      expect(lineNotes(result)).toEqual([]);
    });

    // The schema publisher's top folder, as the GitHub API lists it. The
    // flavour of a folder name (`-standalone-strict`) is read from the pinned
    // KUBERNETES_JSON_SCHEMA_DIR, so these are built from it too.
    const flavour = /^v\d+\.\d+\.\d+(.*)$/.exec(env.KUBERNETES_JSON_SCHEMA_DIR)[1];
    const schemaTree = (paths, extra = {}) => ({
      [SCHEMA_TREE_URL]: { sha: 'f'.repeat(40), truncated: false, tree: paths.map((path) => ({ path, type: 'tree' })), ...extra },
    });
    const pinnedDirs = [env.KUBERNETES_JSON_SCHEMA_DIR, `v${env.KUBECTL_VERSION}`, `v${env.KUBECTL_VERSION}-standalone`];
    const waitingLines = (result) => (result.waiting ?? []).filter((n) => n.label === 'Kubernetes release line');

    it('does not move kubectl onto a new line; once its schemas exist it says so in a note and edits nothing', async () => {
      const result = await plan({
        ...routesFor({ newest: nextLine, inLine: env.KUBECTL_VERSION }),
        ...schemaTree([...pinnedDirs, `v${nextLine}`, `v${nextLine}${flavour}`]),
      });
      expect(kubectlBump(result)).toBeUndefined();
      expect(lineNotes(result)).toHaveLength(1);
      expect(lineNotes(result)[0]).toMatchObject({ from: env.KUBECTL_VERSION, to: nextLine });
      expect(lineNotes(result)[0].reason).toMatch(new RegExp(`starts the ${lineOf(nextLine).replace('.', '\\.')} line`));
      expect(lineNotes(result)[0].reason).toContain('KUBERNETES_JSON_SCHEMA_');
      expect(lineNotes(result)[0].reason).toContain(`v${nextLine}${flavour}`);
      expect(waitingLines(result)).toEqual([]);
      expect(result.files[VERSIONS_ENV_PATH]).toBe(envText);
    });

    it('raises the note for any patch folder of the new line, in the pinned flavour only (#2196)', async () => {
      const [major, minor] = nextLine.split('.');
      const later = `${major}.${minor}.2`;
      const onlyOther = await plan({
        ...routesFor({ newest: nextLine, inLine: env.KUBECTL_VERSION }),
        ...schemaTree([...pinnedDirs, `v${later}`, `v${later}-local`, `v${nextLine}${flavour}-extra`]),
      });
      expect(lineNotes(onlyOther)).toEqual([]);
      expect(waitingLines(onlyOther)).toHaveLength(1);
      const patch = await plan({
        ...routesFor({ newest: nextLine, inLine: env.KUBECTL_VERSION }),
        ...schemaTree([...pinnedDirs, `v${later}${flavour}`]),
      });
      expect(lineNotes(patch)).toHaveLength(1);
      expect(lineNotes(patch)[0].reason).toContain(`v${later}${flavour}`);
    });

    it('waits, without a note, while the schema publisher has no folder for the new line (#2196)', async () => {
      const result = await plan({
        ...routesFor({ newest: nextLine, inLine: env.KUBECTL_VERSION }),
        ...schemaTree(pinnedDirs),
      });
      expect(kubectlBump(result)).toBeUndefined();
      expect(lineNotes(result)).toEqual([]);
      expect(result.notes.filter((n) => n.label === 'kubectl')).toEqual([]);
      expect(waitingLines(result)).toHaveLength(1);
      expect(waitingLines(result)[0]).toMatchObject({ from: env.KUBECTL_VERSION, to: nextLine });
      expect(waitingLines(result)[0].reason).toContain('waits on kubernetes-json-schema');
      expect(result.files[VERSIONS_ENV_PATH]).toBe(envText);
      // The notes the weekly issue is judged by do not carry it (the other
      // tools' publishers are not served here, so they have notes of their
      // own); the waiting line is printed in the run summary only.
      expect(renderNotes(result.notes)).not.toMatch(/Kubernetes|kubectl|kubernetes-json-schema/);
      expect(renderWaiting(result.waiting)).toContain('Waiting, not counted');
      expect(renderWaiting(result.waiting)).toContain(`→ ${nextLine}`);
    });

    it('is a note, never a wait, when the schema publisher cannot be read or does not say it listed its whole folder', async () => {
      const unreadable = await plan(routesFor({ newest: nextLine, inLine: env.KUBECTL_VERSION }));
      expect(waitingLines(unreadable)).toEqual([]);
      expect(lineNotes(unreadable)).toHaveLength(1);
      expect(lineNotes(unreadable)[0].reason).toContain('could not be read');
      const truncated = await plan({
        ...routesFor({ newest: nextLine, inLine: env.KUBECTL_VERSION }),
        ...schemaTree(pinnedDirs, { truncated: true }),
      });
      expect(waitingLines(truncated)).toEqual([]);
      expect(lineNotes(truncated)).toHaveLength(1);
      expect(lineNotes(truncated)[0].reason).toContain('did not list the whole folder');
      // An answer that does not say it is whole is not taken as whole (Copilot on #2222).
      const tree = schemaTree(pinnedDirs);
      delete tree[SCHEMA_TREE_URL].truncated;
      const unsaid = await plan({ ...routesFor({ newest: nextLine, inLine: env.KUBECTL_VERSION }), ...tree });
      expect(waitingLines(unsaid)).toEqual([]);
      expect(lineNotes(unsaid)).toHaveLength(1);
      expect(lineNotes(unsaid)[0].reason).toContain('did not list the whole folder');
    });

    it('is a note, never a wait, when the pinned schema folder is missing or not in the v<x.y.z>-<flavour> shape (Copilot on #2222)', async () => {
      for (const dir of [null, '', 'v1.37.1', 'master-standalone-strict', 'v1.37-standalone-strict', 'v1.37.1-Standalone']) {
        const lines = envText.split('\n').filter((l) => !l.startsWith('KUBERNETES_JSON_SCHEMA_DIR='));
        if (dir !== null) lines.push(`KUBERNETES_JSON_SCHEMA_DIR=${dir}`);
        const result = await planImageTools({
          files: { ...files, [VERSIONS_ENV_PATH]: lines.join('\n') },
          http: makeHttp(fakeFetch({ ...routesFor({ newest: nextLine, inLine: env.KUBECTL_VERSION }), ...schemaTree(pinnedDirs) })),
        });
        expect(waitingLines(result), String(dir)).toEqual([]);
        expect(lineNotes(result), String(dir)).toHaveLength(1);
        expect(lineNotes(result)[0].reason, String(dir)).toContain('KUBERNETES_JSON_SCHEMA_DIR is');
      }
    });

    it('has nothing waiting when no newer line exists', async () => {
      const result = await plan(routesFor({ newest: nextPatch, inLine: nextPatch }));
      expect(result.waiting).toEqual([]);
      expect(lineNotes(result)).toEqual([]);
    });

    it('still moves a patch release of the pinned line when a newer line exists', async () => {
      const result = await plan(routesFor({ newest: nextLine, inLine: nextPatch }));
      expect(kubectlBump(result)).toMatchObject({ from: env.KUBECTL_VERSION, to: nextPatch });
      expect(lineNotes(result)).toHaveLength(1);
      for (const key of SCHEMA_KEYS) expect(readEnv(result.files[VERSIONS_ENV_PATH])[key]).toBe(env[key]);
    });

    it('is a note when the pinned line\'s own pointer names another line', async () => {
      const result = await plan(routesFor({ newest: nextLine, inLine: nextLine }));
      expect(kubectlBump(result)).toBeUndefined();
      const note = result.notes.find((n) => n.label === 'kubectl');
      expect(note.reason).toMatch(/which is not on the \d+\.\d+ line/);
      expect(result.files[VERSIONS_ENV_PATH]).toBe(envText);
    });

    it('is a note, not a bump, when the pinned line has no pointer', async () => {
      const routes = routesFor({ newest: env.KUBECTL_VERSION, inLine: env.KUBECTL_VERSION });
      delete routes[`https://dl.k8s.io/release/stable-${lineOf(env.KUBECTL_VERSION)}.txt`];
      const result = await plan(routes);
      expect(kubectlBump(result)).toBeUndefined();
      expect(result.notes.some((n) => n.label === 'kubectl' && n.reason.includes('404'))).toBe(true);
      expect(result.files[VERSIONS_ENV_PATH]).toBe(envText);
    });
  });
});

describe('the consumers\' digest plan', () => {
  const files = Object.fromEntries([CAPABILITIES_PATH, ...CODER_TEMPLATE_PATHS].map((p) => [p, real(p)]));
  const runnerManifest = JSON.stringify({ runner: 1 });
  const fullManifest = JSON.stringify({ full: 1 });
  const tag = 'f'.repeat(40);
  const routes = (fullServed = fullManifest) => ({
    'https://auth.docker.io/token?service=registry.docker.io&scope=repository:hybridcloudworks/hcw-lab-runner:pull': { token: 't' },
    'https://auth.docker.io/token?service=registry.docker.io&scope=repository:hybridcloudworks/hcw-lab:pull': { token: 't' },
    [`https://registry-1.docker.io/v2/hybridcloudworks/hcw-lab-runner/manifests/${tag}`]: runnerManifest,
    [`https://registry-1.docker.io/v2/hybridcloudworks/hcw-lab/manifests/${tag}`]: fullServed,
  });
  const runner = `docker.io/hybridcloudworks/hcw-lab-runner:${tag}@${sha(runnerManifest)}`;
  const full = `docker.io/hybridcloudworks/hcw-lab:${tag}@${sha(fullManifest)}`;

  it('pins both consumers to the digests Docker Hub serves for the published tag', async () => {
    const plan = await planImageDigests({ files, http: makeHttp(fakeFetch(routes())), runner, full });
    expect(plan.notes).toEqual([]);
    expect(plan.files[CAPABILITIES_PATH]).toContain(`'${runner}'`);
    expect(plan.files[CODER_TEMPLATE_PATH]).toMatch(new RegExp(`image_tag\\s*=\\s*"${tag}"`));
    expect(plan.files[CODER_TEMPLATE_PATH]).toMatch(new RegExp(`image_digest\\s*=\\s*"${sha(fullManifest)}"`));
    const before = files[CODER_TEMPLATE_PATH].split('\n');
    expect(plan.files[CODER_TEMPLATE_PATH].split('\n').filter((l, i) => l !== before[i])).toHaveLength(2);
  });

  it('moves every template that runs hcw-lab, not only hcw-lab (#1704)', async () => {
    const plan = await planImageDigests({ files, http: makeHttp(fakeFetch(routes())), runner, full });
    expect(CODER_TEMPLATE_PATHS).toHaveLength(3);
    for (const path of CODER_TEMPLATE_PATHS) {
      expect(plan.files[path], path).toMatch(new RegExp(`image_tag\\s*=\\s*"${tag}"`));
      expect(plan.files[path], path).toMatch(new RegExp(`image_digest\\s*=\\s*"${sha(fullManifest)}"`));
      const before = files[path].split('\n');
      expect(plan.files[path].split('\n').filter((l, i) => l !== before[i]), path).toHaveLength(2);
    }
  });

  it('moves a guided template left behind even when hcw-lab is already on the digest (#1704)', async () => {
    const digest = sha(fullManifest);
    const behind = 'lab-host/coder/templates/amo-guided-lab/main.tf';
    const onDigest = Object.fromEntries(
      Object.entries(files).map(([p, t]) => [
        p,
        p === behind || p === CAPABILITIES_PATH ? t : t.replace(/(image_digest\s*=\s*")sha256:[0-9a-f]{64}/, `$1${digest}`),
      ])
    );
    const plan = await planImageDigests({ files: onDigest, http: makeHttp(fakeFetch(routes())), runner, full });
    expect(plan.notes).toEqual([]);
    expect(plan.files[behind]).toMatch(new RegExp(`image_digest\\s*=\\s*"${digest}"`));
    expect(plan.files[CODER_TEMPLATE_PATH]).toBe(onDigest[CODER_TEMPLATE_PATH]);
    // The summary line names the digest the guided lab moved from, not hcw-lab's.
    const fullBump = plan.applied.find((b) => b.key === 'full');
    expect(fullBump.from).toBe(files[behind].match(/image_digest\s*=\s*"(sha256:[0-9a-f]{64})"/)[1].slice(0, 19));
    expect(fullBump.from).not.toBe(fullBump.to);
  });

  it('a note for a guided lab left behind names its own digest, not hcw-lab\'s (Copilot on #1710)', async () => {
    const digest = sha(fullManifest);
    const behind = 'lab-host/coder/templates/na-guided-lab/main.tf';
    const onDigest = Object.fromEntries(
      Object.entries(files).map(([p, t]) => [
        p,
        p === behind || p === CAPABILITIES_PATH ? t : t.replace(/(image_digest\s*=\s*")sha256:[0-9a-f]{64}/, `$1${digest}`),
      ])
    );
    // Docker Hub serves a different manifest, so the move becomes a note.
    const plan = await planImageDigests({ files: onDigest, http: makeHttp(fakeFetch(routes('{"other":1}'))), runner, full });
    const note = plan.notes.find((n) => n.label.startsWith('hcw-lab (Coder'));
    expect(note.from).toBe(files[behind].match(/image_digest\s*=\s*"(sha256:[0-9a-f]{64})"/)[1]);
    expect(note.from).not.toBe(note.to);
  });

  it('pins neither image whose registry digest disagrees with the publish job, and says so', async () => {
    const plan = await planImageDigests({ files, http: makeHttp(fakeFetch(routes('{"other":1}'))), runner, full });
    for (const path of CODER_TEMPLATE_PATHS) expect(plan.files[path], path).toBe(files[path]);
    expect(plan.notes[0].reason).toMatch(/not the .* the publish job reported/);
  });

  it('refuses references that are not the two lab images', async () => {
    await expect(planImageDigests({ files, http: null, runner: 'alpine:3', full })).rejects.toThrow(/--runner must be/);
  });
});

describe('the Coder templates that run hcw-lab (#1704)', () => {
  const TEMPLATES_DIR = 'lab-host/coder/templates';
  const pinsHcwLab = (text) => /docker\.io\/hybridcloudworks\/hcw-lab@/.test(text);

  it('lists every template under lab-host/coder/templates that pins the hcw-lab image', () => {
    const found = readdirSync(join(REPO, TEMPLATES_DIR), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => `${TEMPLATES_DIR}/${d.name}/main.tf`)
      .filter((p) => {
        try {
          return pinsHcwLab(real(p));
        } catch {
          return false;
        }
      });
    expect(found.length).toBeGreaterThan(0);
    expect([...found].sort()).toEqual([...CODER_TEMPLATE_PATHS].sort());
  });

  it('holds every such template to one image tag and digest', () => {
    const pins = CODER_TEMPLATE_PATHS.map((p) => {
      const text = real(p);
      return {
        p,
        tag: text.match(/^[ \t]*image_tag[ \t]*=[ \t]*"([^"]+)"/m)?.[1],
        digest: text.match(/^[ \t]*image_digest[ \t]*=[ \t]*"(sha256:[0-9a-f]{64})"/m)?.[1],
      };
    });
    for (const pin of pins) {
      expect(pin.tag, pin.p).toBeTruthy();
      expect(pin.digest, pin.p).toBeTruthy();
    }
    expect(new Set(pins.map((x) => x.digest)).size).toBe(1);
    expect(new Set(pins.map((x) => x.tag)).size).toBe(1);
  });
});
