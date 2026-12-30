/**
 * The lab pin-bump pull requests (#949): what the opener may stage, how it
 * keeps one pull request per set, and what the two workflows that run it may
 * hold. The same tripwires as version-floors-workflow.test.mjs, for the same
 * reason: a job that pushes a branch with an App token must be held to the
 * paths it means to push.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOT, SETS, bodyTexts, changedPaths, decide, foreignIdentities, prBody } from './open-lab-pin-pr.mjs';
import {
  BOOTSTRAP_PATH,
  CADDY_TEST_PATH,
  CAPABILITIES_PATH,
  CODER_TEMPLATE_PATHS,
  DOCKERFILE_PATH,
  DOCKER_CLI_FIXTURE_PATH,
  DOCKER_GUIDE_PAGE_PATH,
  GROUP_VARS_PATH,
  README_PATH,
  SANDBOX_DOCKERFILE_PATH,
  VERSIONS_ENV_PATH,
} from './lib/lab-pin-bumps.mjs';
import { BUMP_SETS } from './lab-pins-upstream.mjs';
import { SET as CLOUDFLARE_SET, VARIABLES_PATH } from './cloudflare-ranges.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const workflow = (name) => readFileSync(join(REPO, '.github', 'workflows', name), 'utf8');
const commandLines = (source) => source.split(/\r?\n/).filter((line) => !/^\s*#/.test(line));
/**
 * One job's text, from its key to the next job's. Both keys must exist: a
 * missing one makes indexOf return -1, and the slice then runs to the end of
 * the file, so assertions about one job would read the jobs after it (the
 * removal of publish-dockerhub on 2026-10-08 did exactly that until review
 * caught it).
 */
const job = (source, name, next) => {
  const at = (key) => {
    const index = source.indexOf(`\n  ${key}:\n`);
    if (index === -1) throw new Error(`no job \`${key}\` in the workflow`);
    return index;
  };
  return source.slice(at(name), next ? at(next) : undefined);
};

describe('the pin sets', () => {
  it('are the sets lab-pins-upstream.mjs can bump plus the Cloudflare ranges set, each on its own branch', () => {
    expect(Object.keys(SETS).sort()).toEqual([...BUMP_SETS, CLOUDFLARE_SET].sort());
    const branches = Object.values(SETS).map((s) => s.branch);
    expect(new Set(branches).size).toBe(branches.length);
    for (const [name, s] of Object.entries(SETS)) {
      expect(s.branch).toMatch(name === CLOUDFLARE_SET ? /^chore\/cloudflare-ranges$/ : /^chore\/lab-pins-/);
    }
  });

  it('may touch exactly the files their planners edit, and each exists', () => {
    // The dependents ride their set: the cosign pin in bootstrap.sh, the caddy
    // test's SHA512 and the Docker CLI fixture with the host pins, the guide
    // page with the image base.
    expect(SETS.host.paths).toEqual([GROUP_VARS_PATH, BOOTSTRAP_PATH, CADDY_TEST_PATH, DOCKER_CLI_FIXTURE_PATH]);
    expect(SETS['image-base'].paths).toEqual([VERSIONS_ENV_PATH, DOCKERFILE_PATH, SANDBOX_DOCKERFILE_PATH, DOCKER_GUIDE_PAGE_PATH, README_PATH]);
    expect(SETS['image-tools'].paths).toEqual([VERSIONS_ENV_PATH, README_PATH]);
    expect(SETS['image-digests'].paths).toEqual([CAPABILITIES_PATH, ...CODER_TEMPLATE_PATHS]);
    expect(SETS[CLOUDFLARE_SET].paths).toEqual([VARIABLES_PATH]);
    for (const s of Object.values(SETS)) for (const p of s.paths) expect(existsSync(join(REPO, p)), p).toBe(true);
  });

  // The workflow refuses a run whose checkout changed outside every set's
  // paths, so a planner that edits a file its set does not list fails the week
  // for every set at once. The cosign pin in bootstrap.sh did that from #1240
  // until the host set listed the file: nothing noticed, because cosign had not
  // released since. The files the host planners edit are read from their source.
  it('list every file the host planners edit', () => {
    const source = readFileSync(join(REPO, 'scripts', 'lib', 'lab-pin-bumps.mjs'), 'utf8');
    const start = source.indexOf('export const HOST_BUMPERS');
    const end = source.indexOf('/** What a check row asks of its bumper');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const named = new Set([...source.slice(start, end).matchAll(/\bfile:\s*([A-Z][A-Z0-9_]*_PATH)\b/g)].map((m) => m[1]));
    expect(named.size).toBeGreaterThan(0);
    const known = { BOOTSTRAP_PATH, CADDY_TEST_PATH, DOCKER_CLI_FIXTURE_PATH, GROUP_VARS_PATH };
    for (const name of named) {
      expect(known[name], `${name} is edited by a host planner; add it to this test and to SETS.host.paths`).toBeDefined();
      expect(SETS.host.paths, name).toContain(known[name]);
    }
  });

  // A PostgreSQL release can ask for REINDEX in its notes (18.7 did, #1714),
  // and installing it does not rebuild anything. The host body says so and
  // names the runbook section that holds the commands, which must exist.
  it('reminds the host pull request to read PostgreSQL notes for REINDEX, naming a runbook section that exists', () => {
    const heading = "After Coder's PostgreSQL moves: rebuild the indexes its notes name";
    const reminder = SETS.host.after.find((line) => line.includes('REINDEX'));
    expect(reminder).toBeDefined();
    expect(reminder).toContain(`"${heading}"`);
    expect(reminder).toContain('https://www.postgresql.org/docs/release/');
    // The list reaches the reader only through the generated body.
    const body = prBody({ set: 'host', evidence: 'x', notes: '', runUrl: 'u' });
    expect(body).toContain(reminder);
    const runbook = readFileSync(join(REPO, 'docs', 'runbooks', 'labs-host.md'), 'utf8');
    expect(runbook.split('\n')).toContain(`## ${heading}`);
  });

  it('writes the Cloudflare ranges body in its own terms, with no lab-pin claim in it, and leaves the lab sets theirs', () => {
    const body = prBody({ set: CLOUDFLARE_SET, evidence: '| `198.51.100.0/24` | published, not declared | the apply adds its Allow rule |\n', notes: '', runUrl: 'https://example/run/2' });
    expect(body).toContain('node scripts/cloudflare-ranges.mjs --bump');
    expect(body).toContain('Refs #970');
    expect(body).toContain('https://app.terraform.io/app/hcw/workspaces/hcw-azure/runs');
    expect(body).toContain('assert-origin-lock.mjs');
    expect(body).toContain('- [ ] Dependency update');
    expect(body).toContain('- [x] Infrastructure or deployment change');
    expect(body).toContain('- [ ] No automated path can activate, approve, sign, file, or make an authoritative write unless explicitly approved. *(Not ticked:');
    for (const lab of ['lab-pins-upstream.mjs', '#949', 'docs/runbooks/labs-host.md', 'Runtime advisories', 'bootstrap.sh', 'checksum', 'digest', 'pin move', 'host or image run', 'moved pins']) {
      expect(body, lab).not.toContain(lab);
    }
    const headings = [...body.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(headings).toEqual([
      'Summary',
      'Evidence',
      'Related issue or decision',
      'Type of change',
      'Scope and impact',
      'Verification',
      'Infrastructure changes only',
      'Security and data review',
      'Documentation and operations',
      'Author checklist',
    ]);
    expect(bodyTexts(CLOUDFLARE_SET, 'https://example/run/2').commitTrailer).toBe('Read from Cloudflare by node scripts/cloudflare-ranges.mjs --bump (https://example/run/2). Refs #970.');
    for (const set of BUMP_SETS) {
      const lab = prBody({ set, evidence: 'x', notes: '', runUrl: 'u' });
      expect(lab).toContain(`node scripts/lab-pins-upstream.mjs --bump ${set}`);
      expect(lab).toContain('Refs #949');
      expect(lab).toContain('- [x] Dependency update');
      expect(lab).not.toContain('cloudflare-ranges.mjs');
      expect(bodyTexts(set, 'u').commitTrailer).toBe(`Read from each publisher by node scripts/lab-pins-upstream.mjs --bump ${set} (u). Refs #949.`);
    }
  });

  it('keeps one pull request per set: open, refresh, push, or comment when someone else committed', () => {
    const pull = { number: 7 };
    expect(decide({ pull: null, remote: null, localTree: 'a' })).toBe('push-and-open');
    expect(decide({ pull: null, remote: { tree: 'a', foreignAuthors: [] }, localTree: 'a' })).toBe('open');
    expect(decide({ pull, remote: { tree: 'a', foreignAuthors: [] }, localTree: 'a' })).toBe('refresh');
    expect(decide({ pull, remote: { tree: 'b', foreignAuthors: [] }, localTree: 'a' })).toBe('push-and-refresh');
    expect(decide({ pull, remote: { tree: 'b', foreignAuthors: ['owner@example.com'] }, localTree: 'a' })).toBe('comment');
    // An abandoned branch with no open pull request is the bot's to reuse.
    expect(decide({ pull: null, remote: { tree: 'b', foreignAuthors: ['owner@example.com'] }, localTree: 'a' })).toBe('push-and-open');
  });

  it('counts a person as the committer of an amended bot commit, not only as an author', () => {
    const bot = { email: BOT.email };
    expect(foreignIdentities([{ commit: { author: bot, committer: bot } }])).toEqual([]);
    expect(foreignIdentities([{ commit: { author: bot, committer: { email: 'owner@example.com' } } }])).toEqual(['owner@example.com']);
    expect(
      foreignIdentities([
        { commit: { author: { email: 'owner@example.com' }, committer: { email: 'owner@example.com' } } },
        { commit: { author: bot, committer: { email: 'owner@example.com' } } },
      ])
    ).toEqual(['owner@example.com']);
    expect(foreignIdentities(undefined)).toEqual([]);
  });

  it('reads changed paths from git status --porcelain', () => {
    expect(changedPaths(' M lab-image/versions.env\n?? x.txt\n')).toEqual(['lab-image/versions.env', 'x.txt']);
    // git() trims its output, so the first line arrives without its leading
    // space; the path must survive that (the 2026-10-07 digest PR refusal).
    expect(changedPaths('M lab-host/coder/templates/hcw-lab/main.tf\n M vps-agent/lib/capabilities.js')).toEqual([
      'lab-host/coder/templates/hcw-lab/main.tf',
      'vps-agent/lib/capabilities.js',
    ]);
    expect(changedPaths('R  old.txt -> new.txt\n?? "with space.txt"')).toEqual(['new.txt', 'with space.txt']);
  });

  it('writes a body with the evidence, the notes, the owner\'s next step and the issue', () => {
    const body = prBody({ set: 'host', evidence: '### Caddy: 2.11.4 → 2.11.7\n', notes: '- **Coder** 2.38.0 → 2.39.0: HTTP 404\n', runUrl: 'https://example/run/1' });
    expect(body).toContain('## Evidence\n\n### Caddy');
    expect(body).toContain('## Not bumped\n\n- **Coder**');
    expect(body).toContain('ssh -t hcw-lab "sudo /opt/hcw-src/lab-host/bootstrap.sh"');
    expect(body).toContain('Refs #949');
    expect(body).not.toMatch(/Closes #|THE_|<your/);
    // The template's sections, in its order, with only true boxes ticked
    // (CodeRabbit's Description check warned on #1122 without them).
    const headings = [...body.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
    expect(headings).toEqual([
      'Summary',
      'Evidence',
      'Not bumped',
      'Related issue or decision',
      'Type of change',
      'Scope and impact',
      'Verification',
      'Infrastructure changes only',
      'Security and data review',
      'Documentation and operations',
      'Author checklist',
    ]);
    expect(body).toContain('- [x] Dependency update');
    expect(body).toContain('- [x] Infrastructure or deployment change');
    expect(body).toContain('- [ ] Breaking change');
    expect(body).toContain('coder-postgres-backup');
    // Nothing is claimed that has not happened when the body is written: the
    // checks have not run, no plan was previewed, and the workflow does file
    // the pull request (CodeRabbit on #1131).
    expect(body).toContain('- Evidence level: [ ] Static [ ] Local [ ] CI [ ] Staging [ ] Production — none ticked at opening');
    expect(body).toContain('- [ ] Plan or preview was reviewed; no unexpected destroy/recreate operations exist. *(Not ticked: no plan or preview exists for an Ansible pin move.');
    // Each set says why in its own terms: the digest set updates the image consumers, not Ansible pins.
    const digestsBody = prBody({ set: 'image-digests', evidence: 'x', notes: '', runUrl: 'u' });
    expect(digestsBody).toContain('*(Not ticked: this digest-only update of the consumers creates no Terraform or Coder plan or preview.');
    expect(digestsBody).not.toContain('Ansible pin move');
    expect(body).toContain('- [ ] No automated path can activate, approve, sign, file, or make an authoritative write unless explicitly approved. *(Not ticked:');
    expect(body).not.toMatch(/\[x\] Plan or preview|\[x\] No automated path|\[x\] CI/);
    // The image base is a build input, not infrastructure: no infrastructure section, box unticked.
    const base = prBody({ set: 'image-base', evidence: 'x', notes: '', runUrl: 'u' });
    expect(base).not.toContain('## Infrastructure changes only');
    expect(base).toContain('- [ ] Infrastructure or deployment change');
    expect(base).toContain('CHECKED_ON');
    // An ansible-core move rides this set and reaches the host through bootstrap.sh (LAB-13, #959): the body says so.
    expect(base).toContain('`ANSIBLE_CORE_VERSION` and `ANSIBLE_CORE_SHA256`');
    expect(base).toContain('**An ansible-core move reaches the lab host too.**');
    expect(base).toContain('ssh -t hcw-lab "sudo /opt/hcw-src/lab-host/bootstrap.sh"');
    expect(base).toContain('this pull request does not move it');
    const digests = prBody({ set: 'image-digests', evidence: 'x', notes: '', runUrl: 'u' });
    // The host publishes the templates itself with its rotation credential
    // (seeded 2026-10-10): the body asks for no token and no manual push.
    const task = 'Publish the Coder templates with the rotation credential when they changed';
    expect(digests).toContain(task);
    expect(digests).not.toMatch(/hcw-setup|Read-Host|hcw-coder-template-push/);
    // The task the body names is the coder role's own, so a rename fails here, not in the owner's run.
    const tasks = readFileSync(join(REPO, 'lab-host/ansible/roles/coder/tasks/main.yml'), 'utf8');
    expect(tasks).toContain(`- name: ${task}`);
    expect(digests).not.toContain('## Not bumped');
  });

  it('commits as the same App identity the other scheduled pull requests use', () => {
    expect(BOT.email).toBe('hcw-manifest[bot]@users.noreply.github.com');
  });
});

describe('open-lab-pin-pr.mjs', () => {
  const source = readFileSync(join(REPO, 'scripts', 'open-lab-pin-pr.mjs'), 'utf8');

  it('stages the set\'s paths by name, never everything', () => {
    expect(source).toContain("git('add', '--', ...s.paths)");
    expect(source).not.toMatch(/'add',\s*'(-A|--all|\.)'/);
    expect(source).not.toMatch(/'commit',\s*'-a/);
  });

  it('refuses to run when a path outside the set changed', () => {
    expect(source).toContain('paths outside the');
  });

  it('opens ready for review, never as a draft, and force-pushes only with a lease', () => {
    expect(source).toContain('draft: false');
    expect(source).not.toContain('draft: true');
    expect(source).toMatch(/--force-with-lease=refs\/heads\//);
    expect(source).not.toMatch(/'--force'[,)]/);
  });
});

describe('lab-supply-chain.yml', () => {
  const source = workflow('lab-supply-chain.yml');

  it('scans once to JSON, renders the full table for the run summary and a compact table for the issue, and cuts an oversize body', () => {
    const check = source.slice(source.indexOf('  check:'));
    const scan = check.slice(check.indexOf('- name: Scan the published lab images the host runs'), check.indexOf('- name: Open, update or close the issue'));
    expect(scan).toContain('--format json -o "$report"');
    expect(scan).toContain('{ echo \'```\'; trivy convert --quiet --format table "$report" 2>&1; echo \'```\'; } >> "$table"');
    expect(scan).toContain('cat "$table" >> "$GITHUB_STEP_SUMMARY"');
    expect(scan).toContain('| Found in | Package | Installed | Fixed in | Severity | Vulnerabilities |');
    // One row per installation, never one per package name (CodeRabbit on #1132).
    expect(scan).toContain('group_by([.target, .pkg, .inst])');
    expect(scan).toContain('head -40');
    const issue = check.slice(check.indexOf('- name: Open, update or close the issue'), check.indexOf('- name: Fail the run when the pin check could not evaluate'));
    expect(issue).toContain('cat "${RUNNER_TEMP}/scan-summary.md"');
    expect(issue).not.toContain('cat "${RUNNER_TEMP}/scan.md"');
    expect(issue).toContain('-gt 60000');
    expect(issue).toContain('head -c 60000');
  });

  it('scans the tool add-on images the host runs too, read from the pins and not from a tag (#1367)', () => {
    const check = source.slice(source.indexOf('  check:'));
    const scan = check.slice(check.indexOf('- name: Scan the published lab images the host runs'), check.indexOf('- name: Open, update or close the issue'));
    // The reader stops on a pin it cannot read and the step refuses an empty list, so a broken read is a failure and not a quiet pass.
    expect(scan).toContain('addon_images="$(node scripts/lab/read-addon-pins.mjs | jq -r \'.include[].image\')"');
    expect(scan).toContain('test -n "$addon_images"');
    expect(scan).toContain('for image in "$runner" $fulls $addon_images $sandbox; do');
    // The issue says what an add-on finding needs, because the lab images' fix path does not apply to it.
    expect(check).toContain('For an add-on image the fix is a new release of that add-on');
  });

  it('builds the Docker Sandboxes template and scans it, and says so when it did not build (#1473)', () => {
    const check = source.slice(source.indexOf('  check:'));
    const build = check.slice(check.indexOf('- name: Build the Docker Sandboxes template'), check.indexOf('- name: Scan the published lab images the host runs'));
    // The same command the template's README gives a learner, without last week's layers.
    expect(build).toContain('docker build --no-cache --platform linux/amd64 -f lab-image/sandbox-template/Dockerfile -t hcw-lz-sandbox:scan lab-image');
    // A failed build must not skip the scan of the published images.
    expect(build).toContain('continue-on-error: true');
    const scan = check.slice(check.indexOf('- name: Scan the published lab images the host runs'), check.indexOf('- name: Open, update or close the issue'));
    expect(scan).toContain('sandbox="hcw-lz-sandbox:scan"');
    // A template that did not build is a failed scan, named in the issue, never a quiet pass.
    expect(scan).toContain('if ! docker image inspect --format \'{{.Id}}\' "$sandbox" > /dev/null 2>&1; then');
    expect(scan).toMatch(/if ! docker image inspect[^\n]*\n\s*failed=1\n\s*sandbox=""/);
    expect(scan).toContain('did not build this week, so it was not scanned');
    const issue = check.slice(check.indexOf('- name: Open, update or close the issue'), check.indexOf('- name: Fail the run when the pin check could not evaluate'));
    expect(issue).toContain('hcw-lz-sandbox:scan\\` is the Docker Sandboxes template');
  });

  it('records the sets\' paths before the downloaded CLI runs, refuses any change outside them, and judges the patch before the token job applies it', () => {
    const propose = source.slice(source.indexOf('  propose:'), source.indexOf('  pull-request:'));
    const order = [
      'Record each set\'s paths before anything downloaded runs',
      'Plan and make the bumps',
      'Re-record the Docker CLI fixture when the engine pin moved',
      'Nothing outside the sets\' paths changed',
      'One patch per set',
    ].map((name) => propose.indexOf(`- name: ${name}`));
    expect(order.every((at) => at !== -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // The patch step reads the recorded lists, never the script again.
    const patchStep = propose.slice(propose.indexOf('- name: One patch per set'));
    expect(patchStep).toContain('mapfile -t paths < "${RUNNER_TEMP}/lab-pins/paths-${set}.txt"');
    expect(patchStep).not.toContain('open-lab-pin-pr.mjs --paths');
    expect(propose).toContain('record-docker-cli-fixture.mjs | tee');
    expect(propose).toMatch(/set -euo pipefail\n\s+node scripts\/lab\/record-docker-cli-fixture\.mjs/);

    const pr = source.slice(source.indexOf('  pull-request:'), source.indexOf('  check:'));
    const judge = pr.indexOf("- name: The patch touches only this set's recorded paths, and no code this job runs");
    const apply = pr.indexOf("- name: Apply this set's patch");
    // The token comes from the shared action (app-token-action.test.mjs holds its masking), after the patch is applied.
    const mint = pr.indexOf("- name: Get the App's token");
    expect(mint).toBeGreaterThan(-1);
    expect(judge).toBeGreaterThan(-1);
    expect(judge).toBeLessThan(apply);
    expect(apply).toBeLessThan(mint);
    expect(pr).toContain('git apply --numstat "${patch}"');
    expect(pr).toContain(`grep -E '^(\\.github/|scripts/)' "\${RUNNER_TEMP}/lab-pins/patched.txt" | grep -vE '^scripts/fixtures/'`);
  });
  const lines = commandLines(source);
  const propose = job(source, 'propose', 'pull-request');
  const pullRequest = job(source, 'pull-request', 'check');
  const check = job(source, 'check');

  it('runs on Tuesdays at 06:45 UTC and by hand, once', () => {
    expect(lines.filter((l) => /cron:/.test(l))).toEqual(["    - cron: '45 6 * * 2'"]);
    expect(lines.some((l) => /^\s*workflow_dispatch:/.test(l))).toBe(true);
  });

  it('plans every set in a job that can read and nothing more', () => {
    expect(propose).toContain('contents: read');
    expect(propose).not.toMatch(/secrets\./);
    expect(propose).toContain('node scripts/lab-pins-upstream.mjs --bump "$set"');
    expect(propose).toContain('node scripts/lab-pins-upstream.mjs --bump host');
  });

  // image-tools was built (#1145, #1213) with its tests and its pull-request
  // text, and the weekly workflow never named it, so tool and provider
  // releases arrived only when someone ran the bumper by hand. Every set the
  // bumper can plan is run here except image-digests, which
  // publish-lab-image.yml opens after each publish.
  it('names every set the bumper plans, except the one the publish workflow opens, in every loop over sets', () => {
    const loops = [...source.matchAll(/for set in ([a-z -]+); do/g)].map(([, list]) => list.trim().split(/\s+/));
    const all = ['host', 'image-base', 'image-tools'];
    // In order of appearance: record the paths, plan the image sets (host is
    // planned by name after them), cut the patches, collect the notes. Each
    // loop is held to its own list, so one that drops a set is caught here,
    // and the behavioural tests in lab-supply-chain-steps.test.mjs run them.
    expect(loops).toEqual([all, ['image-base', 'image-tools'], all, all]);
    expect([...new Set(loops.flat())].sort()).toEqual(BUMP_SETS.filter((name) => name !== 'image-digests').sort());
    // The notes of a pin that could not be verified reach the weekly issue for each of them.
    expect(check).toContain('for set in host image-base image-tools; do');
  });

  // image-base and image-tools both edit lab-image/versions.env, and the
  // pull-request job applies one set's patch to a pristine checkout. Cut after
  // all the bumps, each of the two patches would also carry the other's lines.
  it('cuts each image set’s patch from the pristine tree before putting its files back, and plans host last', () => {
    expect(SETS['image-base'].paths).toContain(VERSIONS_ENV_PATH);
    expect(SETS['image-tools'].paths).toContain(VERSIONS_ENV_PATH);
    const bumps = propose.slice(
      propose.indexOf('- name: Plan and make the bumps'),
      propose.indexOf('- name: Re-record the Docker CLI fixture when the engine pin moved')
    );
    expect(bumps).toContain('for set in image-base image-tools; do');
    const own = bumps.indexOf('The ${set} bump changed paths outside its own set');
    const cut = bumps.indexOf('git diff --binary -- "${paths[@]}" > "${RUNNER_TEMP}/lab-pins/${set}.patch"');
    const restore = bumps.indexOf('git checkout -- "${paths[@]}"');
    const pristine = bumps.indexOf('The checkout is not pristine after the ${set} patch');
    const host = bumps.indexOf('--bump host');
    for (const at of [own, cut, restore, pristine, host]) expect(at).toBeGreaterThan(-1);
    expect([own, cut, restore, pristine, host]).toEqual([own, cut, restore, pristine, host].sort((a, b) => a - b));
    // Only the host patch is cut in the last step; the image patches already exist.
    const patchStep = propose.slice(propose.indexOf('- name: One patch per set'));
    expect(patchStep).toContain('if [ "$set" = host ]; then');
    expect(patchStep).toContain('for set in host image-base image-tools; do');
  });

  it('opens the pull requests from the automation environment with the App token, masked first and revoked after', () => {
    expect(pullRequest).toContain('environment: automation');
    expect(pullRequest).toContain('contents: read');
    expect(pullRequest).toContain('node scripts/open-lab-pin-pr.mjs --set "$SET"');
    expect(pullRequest).toContain('uses: ./.github/actions/app-token');
    expect(pullRequest).toContain("if: always() && steps.app.outputs.token != ''");
    expect(pullRequest).toContain('node scripts/github-app-token.mjs --revoke');
    expect(pullRequest).toContain("if: needs.propose.outputs.sets != '[]'");
  });

  it('puts the notes of pins it could not verify into the weekly issue', () => {
    expect(check).toContain('needs: propose');
    expect(check).toContain('if: always()');
    // A note alone makes the week due: the clean branch needs no notes at all (#1673).
    expect(check).toContain('NOTES_PRESENT: ${{ steps.notes.outputs.present }}');
    expect(check).toContain('[ "${NOTES_PRESENT}" = "false" ]');
    expect(check).toContain('Not bumped automatically');
  });

  it('holds no write grant on contents or pull requests, and pins every action by SHA', () => {
    expect(lines.some((l) => /contents:\s*write/.test(l))).toBe(false);
    expect(lines.some((l) => /pull-requests:\s*write/.test(l))).toBe(false);
    expect(lines.some((l) => /^permissions:\s*\{\}/.test(l))).toBe(true);
    // The repository's own action is named by its path and read from the same commit as this file: there is no SHA to pin.
    // The line is matched whole, with the scanner note app-token-action.test.mjs holds it to.
    const APP_TOKEN_CALL_LINE = 'uses: ./.github/actions/app-token # zizmor: ignore[self-repository] actionlint 1.7.12 rejects $/ (docs/security/scanner-triage.md)';
    const uses = lines.filter((l) => /^\s*(- )?uses:\s/.test(l) && l.trim() !== APP_TOKEN_CALL_LINE);
    expect(uses.length).toBeGreaterThan(5);
    for (const line of uses) expect(line, line.trim()).toMatch(/@[0-9a-f]{40}\s+#\s*v\d/);
  });

  it('never stages with git add', () => {
    expect(lines.filter((l) => /\bgit add\b/.test(l))).toEqual([]);
  });
});

describe('publish-lab-image.yml', () => {
  const source = workflow('publish-lab-image.yml');
  const lines = commandLines(source);
  const build = job(source, 'build', 'publish');
  const publish = job(source, 'publish', 'propose-pins');
  const propose = job(source, 'propose-pins', 'pin-pull-request');
  const pullRequest = job(source, 'pin-pull-request');

  it('rebuilds weekly on Tuesdays at 05:20 UTC, ahead of the supply-chain run', () => {
    expect(lines.filter((l) => /cron:/.test(l))).toEqual(["    - cron: '20 5 * * 2'"]);
  });

  it('says in its header what a rebuild changes and what it cannot change on its own', () => {
    expect(source).toContain('What a rebuild changes on its own');
    expect(source).toContain('What it cannot change on its own');
  });

  it('publishes a scheduled rebuild only when the full image\'s packages moved, under a tag of its own', () => {
    expect(build).toContain("if: github.event_name == 'schedule'");
    expect(build).toContain('dpkg-query');
    // Every build skips the layer cache on the schedule, or the apt layer is last week's:
    // runner and full in each of the two jobs, and the Docker Sandboxes template in `build` (#1473).
    const builds = source.split('uses: docker/build-push-action@').slice(1);
    expect(builds).toHaveLength(5);
    for (const b of builds) expect(b.slice(0, b.indexOf('\n      - name:'))).toContain("no-cache: ${{ github.event_name == 'schedule' }}");
    expect(build).toContain('rebuild: ${{ steps.rebuild.outputs.rebuild }}');
    expect(publish).toContain("(github.event_name == 'schedule' && needs.build.outputs.rebuild == 'true')");
    expect(publish).toContain('tag="${SHA}-rebuilt-$(date -u +%Y%m%d)"');
    expect(publish).not.toMatch(/docker push "\$\{(RUNNER|FULL)_IMAGE\}:\$\{SHA\}"/);
  });

  it('does not republish on the merge of its own digest pull request', () => {
    const push = source.slice(source.indexOf('\n  push:\n'), source.indexOf('\npermissions:'));
    expect(push).not.toContain("'vps-agent/lib/capabilities.js'");
    expect(push).not.toContain('lab-host/coder/');
  });

  it('pins the consumers after every publish, by pull request from the automation environment', () => {
    expect(propose).toContain('needs: publish');
    expect(propose).toContain('contents: read');
    expect(propose).toContain('--bump image-digests');
    expect(pullRequest).toContain('environment: automation');
    expect(pullRequest).toContain('node scripts/open-lab-pin-pr.mjs --set image-digests');
    expect(pullRequest.indexOf('::add-mask::')).toBeLessThan(pullRequest.indexOf('token=${token}'));
    expect(lines.some((l) => /contents:\s*write/.test(l))).toBe(false);
    expect(lines.some((l) => /pull-requests:\s*write/.test(l))).toBe(false);
  });
});
