/**
 * The Python packages the lab image replaces inside the Azure CLI's own
 * Python (`AZURE_CLI_PYTHON_OVERRIDES` in lab-image/versions.env, #1426).
 *
 * The Dockerfile downloads and installs these lines with pip in hash-checking
 * mode, and smoke.sh compares each installed version with its line, so a line
 * in any other shape fails late, in a Docker build, or not at all (a name
 * listed twice installs whichever pip reads last). This test holds every line
 * to `name==version --hash=sha256:<64 hex>`, with each name once and each
 * version a plain release, and holds the Dockerfile to the order that keeps a
 * newer Azure CLI from being downgraded: the check that the CLI ships an older
 * version comes before the install, in the same RUN that installs the CLI.
 * Building the image needs Docker and the network, so it is not done here.
 *
 * In the CI matrix this runs in the `scripts (operations)` row, whose filter
 * already covers lab-image/.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findBashTools } from './lib/workflow-text.mjs';

// The shadow floor test runs the Dockerfile's own loop, which needs bash and
// dpkg. Elsewhere (macOS, Windows) it is skipped with the reason; on GitHub
// Actions a separate test fails if either is missing, so CI never skips it.
const BASH_TOOLS = findBashTools();
const DPKG_READY = spawnSync('dpkg', ['--compare-versions', '1', 'lt', '2'], { encoding: 'utf8' }).status === 0;
const FLOOR_READY = BASH_TOOLS.ready && DPKG_READY;
const FLOOR_SKIPPED = FLOOR_READY ? '' : ` (SKIPPED here: ${BASH_TOOLS.ready ? 'dpkg is not on the path' : BASH_TOOLS.why}; it runs on GitHub Actions)`;

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const VERSIONS_ENV = readFileSync(join(REPO, 'lab-image', 'versions.env'), 'utf8');
const DOCKERFILE = readFileSync(join(REPO, 'lab-image', 'Dockerfile'), 'utf8');
const SANDBOX_DOCKERFILE = readFileSync(join(REPO, 'lab-image', 'sandbox-template', 'Dockerfile'), 'utf8');
const SMOKE = readFileSync(join(REPO, 'lab-image', 'smoke.sh'), 'utf8');
const PUBLISH_WORKFLOW = readFileSync(join(REPO, '.github', 'workflows', 'publish-lab-image.yml'), 'utf8');

const block = VERSIONS_ENV.match(/^AZURE_CLI_PYTHON_OVERRIDES='([^']*)'$/m);
const lines = (block?.[1] ?? '')
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean);
/** pip compares names this way (PEP 503), so `PyJWT` and `pyjwt` are one package. */
const normalise = (name) => name.replace(/[-_.]+/g, '-').toLowerCase();

describe('AZURE_CLI_PYTHON_OVERRIDES in versions.env', () => {
  it('is one block, if it is there at all', () => {
    expect(VERSIONS_ENV.match(/^AZURE_CLI_PYTHON_OVERRIDES=/gm)?.length ?? 0).toBeLessThanOrEqual(1);
    if (/^AZURE_CLI_PYTHON_OVERRIDES=/m.test(VERSIONS_ENV)) expect(block, 'a quoted block').not.toBeNull();
  });

  it('has each line as one pinned, hashed wheel', () => {
    for (const line of lines) {
      expect(line).toMatch(/^[a-z0-9][a-z0-9._-]*==[^\s=]+ --hash=sha256:[0-9a-f]{64}$/);
    }
  });

  it('names each package once', () => {
    const names = lines.map((line) => normalise(line.split('==')[0]));
    expect(new Set(names).size).toBe(names.length);
  });

  it('pins plain releases only, so the downgrade check compares like with like', () => {
    for (const line of lines) {
      const version = line.split('==')[1].split(' ')[0];
      expect(version, line).toMatch(/^\d+(\.\d+)*$/);
    }
  });
});

describe('the Dockerfile and smoke.sh around the block', () => {
  const run = DOCKERFILE.slice(DOCKERFILE.indexOf('FROM runner AS full'));
  const at = (text) => run.indexOf(text);

  it('checks for a downgrade before it installs, in the RUN that installs the CLI', () => {
    const apt = at('apt-get install -y --no-install-recommends "azure-cli=');
    const guard = at('already ships {name} {have}, not older than the {want} listed');
    const install = at('-Im pip install');
    const check = at('-Im pip check');
    const end = at('rm -rf /var/lib/apt/lists/* /tmp/versions.env');
    expect(apt).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(apt);
    expect(install).toBeGreaterThan(guard);
    expect(check).toBeGreaterThan(install);
    expect(end).toBeGreaterThan(check);
    // One RUN: no instruction starts between the CLI's install and the cleanup.
    expect(run.slice(apt, end)).not.toMatch(/^[A-Z]+ /m);
    expect(run).toContain('RUN --mount=type=bind,from=fetch,source=/out/az-wheels,target=/tmp/az-wheels');
  });

  it('keeps pip off the network for the install', () => {
    expect(run).toContain('--no-index --find-links /tmp/az-wheels');
    expect(run).toContain('--require-hashes -r /tmp/az-wheels/requirements.txt');
  });

  it('builds and smoke-tests with the block empty or removed', () => {
    expect(DOCKERFILE).toContain('"${AZURE_CLI_PYTHON_OVERRIDES-}"');
    expect(DOCKERFILE).toContain('if [ -s /out/az-wheels/requirements.txt ]; then');
    expect(DOCKERFILE).toContain('if [ -s /tmp/az-wheels/requirements.txt ]; then');
    expect(SMOKE).toContain('<<<"${AZURE_CLI_PYTHON_OVERRIDES-}"');
    expect(DOCKERFILE).not.toMatch(/\$\{AZURE_CLI_PYTHON_OVERRIDES\}/);
    expect(SMOKE).not.toMatch(/\$AZURE_CLI_PYTHON_OVERRIDES\b|\$\{AZURE_CLI_PYTHON_OVERRIDES\}/);
  });
});

// The Docker Sandboxes template installs the same Azure CLI release from
// Microsoft's apt repository, so it replaces the same packages, in the same
// order, in the one RUN that installs the CLI (#1473). It has no fetch stage:
// the CLI's own pip downloads the wheels in hash-checking mode in that RUN.
describe('the sandbox template around the block', () => {
  const at = (text) => SANDBOX_DOCKERFILE.indexOf(text);

  it('uses the same guard text as the full target, so the two cannot drift apart', () => {
    const guard = DOCKERFILE.match(/\/opt\/az\/bin\/python3 -I -c '[^']*already ships \{name\} \{have\}[^']*'/)?.[0];
    expect(guard).toBeDefined();
    expect(SANDBOX_DOCKERFILE).toContain(guard);
  });

  it('checks for a downgrade, downloads with hashes, installs offline and runs pip check, in the RUN that installs the CLI', () => {
    const apt = at('apt-get install -y --no-install-recommends "azure-cli=');
    const guard = at('already ships {name} {have}, not older than the {want} listed');
    const download = at('-Im pip download');
    const install = at('-Im pip install');
    const check = at('-Im pip check');
    const end = at('rm -rf /var/lib/apt/lists/* /tmp/terraform.zip /tmp/versions.env /tmp/az-wheels');
    expect(apt).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(apt);
    expect(download).toBeGreaterThan(guard);
    expect(install).toBeGreaterThan(download);
    expect(check).toBeGreaterThan(install);
    expect(end).toBeGreaterThan(check);
    // One RUN: no instruction starts between the CLI's install and the cleanup.
    expect(SANDBOX_DOCKERFILE.slice(apt, end)).not.toMatch(/^[A-Z]+ /m);
    expect(SANDBOX_DOCKERFILE).toContain('--only-binary=:all: --require-hashes --dest /tmp/az-wheels');
    expect(SANDBOX_DOCKERFILE).toContain('--no-index --find-links /tmp/az-wheels');
    expect(SANDBOX_DOCKERFILE).toContain('--require-hashes -r /tmp/az-wheels/requirements.txt');
  });

  // #1650, #1749: packages Ubuntu or Docker fixed after Docker built the template. The
  // guard loop fails the build for a name that is not installed, so it must
  // name exactly the packages the upgrade line does, inside the same RUN.
  it('upgrades the base packages it guards, and only those, after apt-get update', () => {
    const loop = SANDBOX_DOCKERFILE.match(/for pkg in ([^;]+); do/);
    const upgrade = SANDBOX_DOCKERFILE.match(/apt-get install -y --no-install-recommends --only-upgrade\s+([^;]+);/);
    expect(loop).not.toBeNull();
    expect(upgrade).not.toBeNull();
    // Each list may be wrapped over several lines; a line's closing `\` is not a name.
    const names = (m) => m[1].replace(/\\\n/g, ' ').trim().split(/\s+/).sort();
    expect(names(upgrade)).toEqual(names(loop));
    expect(names(upgrade)).toEqual([
      'apt',
      'docker-buildx-plugin',
      'docker-ce-cli',
      'docker-compose-plugin',
      'libapt-pkg7.0',
      'libbrotli1',
      'libc-bin',
      'libc-dev-bin',
      'libc-gconv-modules-extra',
      'libc6',
      'libc6-dev',
      'linux-libc-dev',
      'login.defs',
      'openjdk-25-jdk-headless',
      'openjdk-25-jre-headless',
      'passwd',
    ]);
    expect(SANDBOX_DOCKERFILE).toContain(`[ "$(dpkg-query -W -f='\${db:Status-Status}' "\${pkg}" 2> /dev/null)" = installed ]`);
    // Located by the commands themselves: the comment above the RUN names --only-upgrade too.
    const update = at('apt-get update;');
    const guard = at('for pkg in');
    const run = at('apt-get install -y --no-install-recommends --only-upgrade');
    expect(update).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(update);
    expect(run).toBeGreaterThan(guard);
    expect(at('rm -rf /var/lib/apt/lists/* /tmp/terraform.zip')).toBeGreaterThan(run);
  });

  // --only-upgrade exits 0 when the index offers nothing newer, so the fixes
  // added for #2196 are checked after it: a stale index fails the build.
  it("fails the build when docker-ce-cli or libc is still older than its maker's fix (#2196)", () => {
    const run = at('apt-get install -y --no-install-recommends --only-upgrade');
    const docker = at(`dpkg --compare-versions "$(dpkg-query -W -f='\${Version}' docker-ce-cli)" ge '5:29.10.2'`);
    expect(docker).toBeGreaterThan(run);
    const libc = SANDBOX_DOCKERFILE.match(/for pkg in (libc[^;]+); do \\\n\s+dpkg --compare-versions "\$\(dpkg-query -W -f='\$\{Version\}' "\$\{pkg\}"\)" ge '2\.43-2ubuntu2\.8'/);
    expect(libc).not.toBeNull();
    expect(libc[1].trim().split(/\s+/).sort()).toEqual(['libc-bin', 'libc-dev-bin', 'libc-gconv-modules-extra', 'libc6', 'libc6-dev']);
    expect(at(libc[0])).toBeGreaterThan(run);
    expect(at(libc[0])).toBeLessThan(at('mkdir -p /tmp/az-wheels;'));
  });

  // #2246: Ubuntu's shadow tools (CVE-2026-150246) are checked the same way.
  it("fails the build when login.defs or passwd is still older than Ubuntu's fix (#2246)", () => {
    const run = at('apt-get install -y --no-install-recommends --only-upgrade');
    const shadow = SANDBOX_DOCKERFILE.match(/for pkg in (login\.defs[^;]+); do \\\n\s+dpkg --compare-versions "\$\(dpkg-query -W -f='\$\{Version\}' "\$\{pkg\}"\)" ge '1:4\.17\.4-2ubuntu3\.2'/);
    expect(shadow).not.toBeNull();
    expect(shadow[1].trim().split(/\s+/).sort()).toEqual(['login.defs', 'passwd']);
    expect(at(shadow[0])).toBeGreaterThan(run);
    expect(at(shadow[0])).toBeLessThan(at('mkdir -p /tmp/az-wheels;'));
  });

  // Copilot on #2247: matching the text alone would pass if the failure
  // branch were swapped for `|| true`, so the loop itself is run against a
  // stand-in dpkg-query (the real `dpkg --compare-versions` does the sums).
  it.skipIf(process.env.GITHUB_ACTIONS !== 'true')('on GitHub Actions bash and dpkg are present, so the floor check below runs', () => {
    expect(BASH_TOOLS.ready, BASH_TOOLS.why).toBe(true);
    expect(DPKG_READY).toBe(true);
  });

  it.skipIf(!FLOOR_READY)(`the shadow floor check stops on an old version and passes on the fixed one (#2246)${FLOOR_SKIPPED}`, () => {
    const start = SANDBOX_DOCKERFILE.indexOf('for pkg in login.defs passwd; do');
    expect(start).toBeGreaterThan(-1);
    const end = SANDBOX_DOCKERFILE.indexOf('done;', start) + 'done;'.length;
    const loop = SANDBOX_DOCKERFILE.slice(start, end).replace(/\\\n/g, ' ');
    const bin = mkdtempSync(join(tmpdir(), 'shadow-floor-'));
    try {
      writeFileSync(
        join(bin, 'dpkg-query'),
        '#!/bin/sh\nfor last; do :; done\ncase "$last" in login.defs) echo "$LOGIN_DEFS";; passwd) echo "$PASSWD";; *) exit 1;; esac\n',
      );
      chmodSync(join(bin, 'dpkg-query'), 0o755);
      const run = (loginDefs, passwd) =>
        spawnSync('bash', ['-c', loop], {
          encoding: 'utf8',
          env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, LOGIN_DEFS: loginDefs, PASSWD: passwd },
        });
      expect(run('1:4.17.4-2ubuntu3.2', '1:4.17.4-2ubuntu3.2').status).toBe(0);
      expect(run('1:4.17.4-2ubuntu4', '1:4.17.4-2ubuntu3.2').status).toBe(0);
      const oldLoginDefs = run('1:4.17.4-2ubuntu3', '1:4.17.4-2ubuntu3.2');
      expect(oldLoginDefs.status).not.toBe(0);
      expect(oldLoginDefs.stderr).toContain('login.defs is still older');
      const oldPasswd = run('1:4.17.4-2ubuntu3.2', '1:4.17.4-2ubuntu3');
      expect(oldPasswd.status).not.toBe(0);
      expect(oldPasswd.stderr).toContain('passwd is still older');
    } finally {
      rmSync(bin, { recursive: true, force: true });
    }
  });

  it('builds with the block empty or removed', () => {
    expect(SANDBOX_DOCKERFILE).toContain('"${AZURE_CLI_PYTHON_OVERRIDES-}"');
    expect(SANDBOX_DOCKERFILE).toContain('if [ -s /tmp/az-wheels/requirements.txt ]; then');
    expect(SANDBOX_DOCKERFILE).not.toMatch(/\$\{AZURE_CLI_PYTHON_OVERRIDES\}/);
  });

  it('is built and smoke-tested by the publish workflow on every pull request that touches lab-image/', () => {
    const build = PUBLISH_WORKFLOW.slice(PUBLISH_WORKFLOW.indexOf('\n  build:\n'), PUBLISH_WORKFLOW.indexOf('\n  publish:\n'));
    const step = build.slice(build.indexOf('- name: Build the Docker Sandboxes template'), build.indexOf('- name: Smoke the Docker Sandboxes template'));
    expect(step).toContain('file: lab-image/sandbox-template/Dockerfile');
    expect(step).toContain('context: lab-image');
    expect(step).toContain('platforms: linux/amd64');
    expect(step).toContain('push: false');
    const smoke = build.slice(build.indexOf('- name: Smoke the Docker Sandboxes template'));
    // Each replaced package is read back at the version its line names, and the CLI's own consistency check runs.
    expect(smoke).toContain('<<<"${AZURE_CLI_PYTHON_OVERRIDES-}"');
    expect(smoke).toContain('/opt/az/bin/python3 -Im pip check');
    expect(smoke).toContain('--network none');
    expect(PUBLISH_WORKFLOW).toMatch(/pull_request:\n\s+paths:\n\s+- 'lab-image\/\*\*'/);
  });
});
