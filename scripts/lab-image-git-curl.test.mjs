/**
 * The full lab image's git and curl are built from their makers' source in
 * the toolbuild stage of lab-image/Dockerfile, not installed from Debian:
 * Debian 13's git and curl carried security flaws Debian had not fixed, and
 * its git pulled in libexpat1, which had more. This file keeps the pieces of
 * that in place without Docker (the real proof is the image build and
 * smoke.sh in publish-lab-image.yml):
 *
 *   - versions.env pins both, each with a SHA256, and no comment beside the
 *     pins names a version or a digest the weekly bump would leave stale;
 *   - a toolpins stage hands toolbuild only those four lines, so a pin
 *     change for another tool does not rebuild git and curl;
 *   - the toolbuild stage starts from the pinned base, checks both tarballs
 *     against those sums, and builds git without Perl, expat or Rust;
 *   - the full stage's one COPY is the only use of toolbuild;
 *   - the full stage installs neither from Debian, copies the built tools in
 *     before anything uses curl, and fails the build if a Debian git, curl,
 *     libcurl, libexpat1 or perl package comes back;
 *   - the runner stage gets none of it;
 *   - smoke.sh checks the same pins, the same libcurl and the same packages.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readEnv } from './lib/lab-pin-edits.mjs';
import { describePinCommentProblem, pinCommentProblems } from './lib/lab-pin-comments.mjs';

const repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(repo, file), 'utf8');
const ENV_PATH = 'lab-image/versions.env';
const ENV_TEXT = read(ENV_PATH);
const ENV = readEnv(ENV_TEXT);
const DOCKERFILE = read('lab-image/Dockerfile');
const SMOKE = read('lab-image/smoke.sh');

/** The text of one stage: from its FROM line to the next FROM line. */
function stage(name) {
  const start = DOCKERFILE.search(new RegExp(`^FROM \\S+ AS ${name}$`, 'm'));
  expect(start, `stage ${name}`).toBeGreaterThan(-1);
  const rest = DOCKERFILE.slice(start + 1);
  const next = rest.search(/^FROM /m);
  return next === -1 ? DOCKERFILE.slice(start) : DOCKERFILE.slice(start, start + 1 + next);
}

/** The Debian packages the built git and curl replace, or that only Debian's git pulled in. */
const REPLACED = ['curl', 'git', 'git-man', 'libcurl3t64-gnutls', 'libcurl4t64', 'libexpat1', 'liberror-perl', 'perl'];

describe('lab-image: git and curl built from source', () => {
  it('pins both in versions.env with a SHA256 each', () => {
    expect(ENV.GIT_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(ENV.GIT_SHA256).toMatch(/^[0-9a-f]{64}$/);
    expect(ENV.CURL_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(ENV.CURL_SHA256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('names no version or digest in the comment beside those pins, so the weekly bump cannot leave it stale (#1444)', () => {
    const pins = ['GIT_VERSION', 'GIT_SHA256', 'CURL_VERSION', 'CURL_SHA256'].map((where) => ({ file: ENV_PATH, where }));
    expect(pinCommentProblems({ [ENV_PATH]: ENV_TEXT }, pins).map(describePinCommentProblem)).toEqual([]);
  });

  it('builds them in a toolbuild stage on the pinned base, from tarballs checked against those sums', () => {
    const build = stage('toolbuild');
    expect(build.split('\n')[0]).toBe(`FROM ${ENV.BASE_IMAGE}@${ENV.BASE_DIGEST} AS toolbuild`);
    expect(build).toContain('https://curl.se/download/curl-${CURL_VERSION}.tar.gz');
    expect(build).toContain('echo "${CURL_SHA256}  /build/src/curl-${CURL_VERSION}.tar.gz" | sha256sum -c -');
    expect(build).toContain('https://www.kernel.org/pub/software/scm/git/git-${GIT_VERSION}.tar.gz');
    expect(build).toContain('echo "${GIT_SHA256}  /build/src/git-${GIT_VERSION}.tar.gz" | sha256sum -c -');
    for (const flag of ['NO_EXPAT=1', 'NO_PERL=1', 'NO_RUST=1', 'CURLDIR=/usr/local', 'sysconfdir=/etc']) expect(build).toContain(flag);
    expect(build).toContain("LDFLAGS='-Wl,-rpath,/usr/local/lib'");
  });

  it('hands toolbuild only the four git and curl pins, through toolpins, never the whole versions.env', () => {
    const pins = stage('toolpins');
    expect(pins.split('\n')[0]).toBe(`FROM ${ENV.BASE_IMAGE}@${ENV.BASE_DIGEST} AS toolpins`);
    expect(pins).toContain("grep -E '^(GIT|CURL)_(VERSION|SHA256)=' /tmp/versions.env > /toolpins.env");
    expect(pins).toContain('test "$(wc -l < /toolpins.env)" -eq 4');
    const build = stage('toolbuild');
    expect(build).toContain('COPY --from=toolpins /toolpins.env /build/toolpins.env');
    expect(build).not.toContain('versions.env /');
    expect(build).not.toMatch(/^COPY (?!--from=toolpins )/m);
    // What the four lines hold matches the grep: one each, nothing else.
    const lines = ENV_TEXT.split('\n').filter((line) => /^(GIT|CURL)_(VERSION|SHA256)=/.test(line));
    expect(lines.map((line) => line.split('=')[0]).sort()).toEqual(['CURL_SHA256', 'CURL_VERSION', 'GIT_SHA256', 'GIT_VERSION']);
  });

  it('uses toolbuild in one place only: the full stage copies /out/tools/usr/local into /usr/local', () => {
    const outside = DOCKERFILE.replace(stage('toolbuild'), '');
    // A use is a COPY --from, a RUN --mount from=, or a stage built FROM it.
    const uses = outside.split('\n').filter((line) => !/^\s*#/.test(line) && /from=toolbuild\b|^FROM toolbuild\b/i.test(line));
    expect(uses).toEqual(['COPY --from=toolbuild /out/tools/usr/local/ /usr/local/']);
    expect(stage('full')).toContain(uses[0]);
  });

  it('installs neither from Debian in the full stage, copies the built ones in before curl is used, and refuses the Debian packages', () => {
    const full = stage('full');
    const aptLines = full.split('\n').filter((line) => /apt-get install/.test(line));
    expect(aptLines.length).toBeGreaterThan(0);
    for (const line of aptLines) {
      expect(line, line).not.toMatch(/\s(curl|git)(\s|;|$)/);
    }
    const copy = full.indexOf('COPY --from=toolbuild /out/tools/usr/local/ /usr/local/');
    expect(copy).toBeGreaterThan(-1);
    expect(copy).toBeLessThan(full.indexOf("curl --proto '=https'"));
    expect(full).toContain(`for pkg in ${REPLACED.join(' ')}; do`);
  });

  it('gives the runner stage no git, curl or toolbuild output', () => {
    const runner = stage('runner');
    expect(runner).not.toContain('toolbuild');
    expect(runner).not.toMatch(/apt-get install[^\n]*\s(curl|git)(\s|;|$)/);
  });

  it('checks the same pins, libcurl and packages in smoke.sh, for the full target', () => {
    const fullOnly = SMOKE.slice(SMOKE.indexOf('if [ "$target" = full ]; then'));
    expect(fullOnly).toContain('"git version ${GIT_VERSION}"');
    expect(fullOnly).toContain('"curl ${CURL_VERSION} ("*" libcurl/${CURL_VERSION} "*)');
    expect(fullOnly).toContain('/git-remote-https"');
    expect(fullOnly).toContain('/usr/local/lib/libcurl.so.4');
    expect(fullOnly).toContain(`for pkg in ${REPLACED.join(' ')}; do`);
    expect(fullOnly).toContain('git init, add and commit work with no network');
    expect(fullOnly).toContain('[ "$protocols" = "file http https ws wss" ]');
    expect(fullOnly).toContain('timeout 20 git -c http.proxy= ls-remote https://127.0.0.1:1/x');
    expect(fullOnly).toContain("unable to access 'https://127.0.0.1:1/x/'");
  });
});
