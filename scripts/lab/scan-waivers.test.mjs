/**
 * The lab image scan waivers (#1650): the generator, and the committed file
 * the weekly scan reads.
 *
 * A waiver sets a finding aside, so these tests hold the lines that keep that
 * safe: every entry names the place it covers (an entry without one would set
 * the finding aside in every file of every image), names the maker the fix
 * waits on, and lapses within 31 days of being written, so it is looked at
 * again. The generator refuses a finding it cannot name a maker for.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { MAKERS, isCalendarDate, listOf, parseArgs, pinnedKubectl, placeOf, purlWithoutQualifiers, reasonFor, renderYaml, waiversFrom } from './scan-waivers.mjs';
import { kubernetesVersionOf } from './kubectl-waiver.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WAIVERS = join(REPO, '.github', 'lab-image-scan-waivers.yaml');
const DATES = { expires: '2026-12-12', checked: '2026-11-12' };

/** A Trivy JSON report with one result. */
const report = (result) => ({ Results: [result] });
const go = (target, ...ids) => ({ Target: target, Class: 'lang-pkgs', Type: 'gobinary', Vulnerabilities: ids.map((id) => ({ VulnerabilityID: id, PkgName: 'stdlib', PkgPath: '' })) });

describe('scan-waivers.mjs', () => {
  it('waives a Go finding in the program it was found in, with the maker the fix waits on', () => {
    const alz = 'opt/terraform/mirror/registry.terraform.io/azure/alz/0.22.1/linux_amd64/terraform-provider-alz_v0.22.1';
    const [entry] = waiversFrom([report(go(alz, 'CVE-2025-61726'))], DATES);
    expect(entry).toEqual({
      id: 'CVE-2025-61726',
      paths: [alz],
      purls: [],
      statement: 'Waits on Microsoft: Terraform provider Azure/alz 0.22.1 is its newest release and was built with these Go modules. Checked 2026-11-12.',
      expired_at: '2026-12-12',
    });
  });

  it('uses a Python package\'s METADATA path when it has one, and the package URL at its version when it has none', () => {
    const meta = 'opt/az/lib/python3.14/site-packages/oauthlib-3.2.2.dist-info/METADATA';
    expect(placeOf({ Type: 'python-pkg', Target: 'Python' }, { PkgPath: meta })).toEqual({ kind: 'paths', value: meta });
    const debian = { VulnerabilityID: 'CVE-1', PkgName: 'zlib1g', PkgIdentifier: { PURL: 'pkg:deb/debian/zlib1g@1.3.dfsg%2Breally1.3.1-1%2Bb1?arch=amd64&distro=debian-13.7&epoch=1' } };
    // Qualifiers go (they vary by build); the version stays, so the waiver ends when the package moves.
    expect(placeOf({ Type: 'debian', Target: 'img (debian 13.7)' }, debian)).toEqual({ kind: 'purls', value: 'pkg:deb/debian/zlib1g@1.3.dfsg%2Breally1.3.1-1%2Bb1' });
    expect(purlWithoutQualifiers('pkg:pypi/setuptools@70.3.0')).toBe('pkg:pypi/setuptools@70.3.0');
  });

  it('groups one finding id into one entry per maker, listing every place', () => {
    const entries = waiversFrom(
      [report(go('usr/bin/gh', 'CVE-2026-78661')), report(go('usr/bin/pebble', 'CVE-2026-78661')), report(go('usr/local/bin/helm', 'CVE-2026-78661'))],
      DATES
    );
    expect(entries).toHaveLength(2);
    expect(entries.find((e) => e.statement.startsWith('Waits on Docker')).paths).toEqual(['usr/bin/gh', 'usr/bin/pebble']);
    expect(entries.find((e) => e.statement.startsWith('Waits on the Helm project')).paths).toEqual(['usr/local/bin/helm']);
  });

  it('refuses a finding no rule names a maker for, and names it', () => {
    expect(() => waiversFrom([report(go('usr/local/bin/something-new', 'CVE-9'))], DATES)).toThrow(/no maker is named for 1 finding\(s\)[\s\S]*CVE-9 in usr\/local\/bin\/something-new/);
  });

  it('refuses dates that are not YYYY-MM-DD, and a run with no report', () => {
    expect(() => waiversFrom([], { expires: 'next month', checked: '2026-11-12' })).toThrow(/YYYY-MM-DD/);
    // The right shape but no such day (Copilot on #1701).
    expect(() => waiversFrom([], { expires: '2026-02-31', checked: '2026-11-12' })).toThrow(/real YYYY-MM-DD/);
    expect(() => waiversFrom([], { expires: '2026-12-12', checked: '2026-11-31' })).toThrow(/real YYYY-MM-DD/);
    expect(isCalendarDate('2028-02-29')).toBe(true);
    expect(isCalendarDate('2026-02-29')).toBe(false);
    expect(isCalendarDate('2026-13-01')).toBe(false);
    expect(() => parseArgs(['--expires', '2026-12-12'])).toThrow(/at least one Trivy JSON report/);
  });

  // One place each rule is for, in MAKERS order; a new rule needs its sample here.
  const SAMPLES = [
    'opt/terraform/mirror/registry.terraform.io/azure/azapi/2.13.0/linux_amd64/terraform-provider-azapi_v2.13.0',
    'opt/terraform/mirror/registry.terraform.io/hashicorp/random/3.9.1/linux_amd64/terraform-provider-random_v3.9.1_x5',
    'usr/local/bin/terraform',
    'usr/local/bin/helm',
    'usr/local/bin/kubeconform',
    'usr/local/bin/kubectl',
    'opt/az/lib/python3.14/site-packages/cryptography-48.0.1.dist-info/METADATA',
    'pkg:pypi/setuptools@70.3.0',
    'usr/bin/pebble',
    'usr/libexec/docker/cli-plugins/docker-compose',
  ];

  // A finding and run context every rule can answer for; only the kubectl
  // rule reads them (#2196).
  const SAMPLE_FINDING = { VulnerabilityID: 'CVE-2026-1', PkgName: 'stdlib', FixedVersion: '1.26.1' };
  const SAMPLE_CONTEXT = { kubectl: { pinned: '1.37.4', fixedIn: '1.38.0', cves: ['CVE-2026-1'] } };

  it('every rule matches its own sample place and names who the fix waits on', () => {
    expect(SAMPLES).toHaveLength(MAKERS.length);
    MAKERS.forEach((rule, i) => {
      const m = SAMPLES[i].match(rule.match);
      expect(m, `rule ${i} does not match its sample ${SAMPLES[i]}`).not.toBeNull();
      expect(rule.reason(m, SAMPLE_FINDING, SAMPLE_CONTEXT)).toMatch(/^Waits on [^:]+: .+\.$/);
      // The first rule to match is the one used, so no earlier rule may claim this sample.
      expect(MAKERS.findIndex((r) => r.match.test(SAMPLES[i]))).toBe(i);
    });
    expect(reasonFor({ value: 'usr/local/bin/unknown' })).toBeNull();
  });

  it('names Docker for the other programs its sandbox base image brings, and nothing beside them', () => {
    for (const value of ['usr/bin/gh', 'usr/local/bin/clipboard-bridge', 'usr/local/go/bin/go', 'usr/local/go/pkg/tool/linux_amd64/vet']) {
      expect(reasonFor({ value }), value).toMatch(/^Waits on Docker: this program comes with the docker\/sandbox-templates base image/);
    }
    // The docker CLI is not part of that rule: Docker's apt source has a newer docker-ce-cli, so its fix is an upgrade here (#2196).
    for (const value of ['usr/bin/docker', 'usr/local/bin/clipboard-bridge2', 'usr/local/gofmt']) expect(reasonFor({ value }), value).toBeNull();
  });

  it('renders YAML that a YAML reader returns unchanged', () => {
    const entries = waiversFrom([report(go('usr/local/bin/helm', 'CVE-2026-1'))], DATES);
    expect(parse(renderYaml(entries, DATES)).vulnerabilities).toEqual([
      { id: 'CVE-2026-1', paths: ['usr/local/bin/helm'], statement: entries[0].statement, expired_at: '2026-12-12' },
    ]);
  });
});

// kubectl's findings are waived only while their fix sits on a newer
// Kubernetes line whose schemas are not published (Copilot on #2222).
describe('scan-waivers.mjs: kubectl findings', () => {
  const KUBECTL = 'usr/local/bin/kubectl';
  const FIVE = ['CVE-2026-97044', 'CVE-2026-97047', 'CVE-2026-97048', 'CVE-2026-97049', 'CVE-2026-97053'];
  const finding = (id, extra = {}) => ({ VulnerabilityID: id, PkgName: 'stdlib', InstalledVersion: 'v1.26.0', FixedVersion: '1.26.1', ...extra });
  const scan = (...vulns) => [report({ Target: KUBECTL, Class: 'lang-pkgs', Type: 'gobinary', Vulnerabilities: vulns })];
  const listed = ['CVE-2026-2', 'CVE-2026-3', 'CVE-2026-4', 'CVE-2026-5', 'CVE-2026-6'];
  const next = { pinned: '1.37.4', fixedIn: '1.38.0', cves: [...FIVE, ...listed] };

  it('waives the five Go findings of kubectl 1.37.4 when 1.38.0 fixes them, naming the publisher it waits on', () => {
    const entries = waiversFrom(scan(...FIVE.map((id) => finding(id))), { ...DATES, kubectl: next });
    expect(entries.map((e) => e.id)).toEqual(FIVE);
    for (const e of entries) {
      expect(e.paths).toEqual([KUBECTL]);
      expect(e.statement).toMatch(/^Waits on kubernetes-json-schema: kubectl 1\.38\.0 fixes this on the 1\.38 line, .+ a renewal checks that publisher again\. Checked 2026-11-12\.$/);
    }
  });

  it('does not waive a kubectl finding the renewer did not list, even in Go itself (Copilot on #2222)', () => {
    expect(() => waiversFrom(scan(finding('CVE-2026-9')), { ...DATES, kubectl: next })).toThrow(/CVE-2026-9 in usr\/local\/bin\/kubectl/);
    expect(() => waiversFrom(scan(finding(FIVE[0])), { ...DATES, kubectl: { pinned: '1.37.4', fixedIn: '1.38.0' } })).toThrow(/usr\/local\/bin\/kubectl/);
    expect(listOf(' CVE-1, CVE-2 ,,')).toEqual(['CVE-1', 'CVE-2']);
    expect(listOf(null)).toEqual([]);
  });

  it('does not waive a Kubernetes module finding fixed only on a later line than the release named', () => {
    const later = finding('CVE-2026-6', { PkgName: 'k8s.io/client-go', InstalledVersion: 'v0.37.4', FixedVersion: 'v0.39.0' });
    expect(() => waiversFrom(scan(later), { ...DATES, kubectl: next })).toThrow(/CVE-2026-6 in usr\/local\/bin\/kubectl/);
  });

  it('does not waive a kubectl finding when nobody stated the new line still waits on its schemas', () => {
    expect(() => waiversFrom(scan(finding(FIVE[0])), { ...DATES, kubectl: { pinned: '1.37.4', cves: FIVE } })).toThrow(/no maker is named for 1 finding\(s\)[\s\S]*usr\/local\/bin\/kubectl/);
    expect(() => waiversFrom(scan(finding(FIVE[0])), DATES)).toThrow(/usr\/local\/bin\/kubectl/);
  });

  it('does not waive a kubectl finding whose named fix is on the pinned line, or an older one', () => {
    for (const fixedIn of ['1.37.5', '1.36.9', 'latest']) {
      expect(() => waiversFrom(scan(finding(FIVE[0])), { ...DATES, kubectl: { pinned: '1.37.4', fixedIn, cves: FIVE } }), fixedIn).toThrow(/usr\/local\/bin\/kubectl/);
    }
  });

  it('does not waive a Kubernetes module finding that a release on the pinned line fixes, or a finding in any other module', () => {
    const onLine = finding('CVE-2026-2', { PkgName: 'k8s.io/client-go', InstalledVersion: 'v0.37.4', FixedVersion: 'v0.37.5, v0.38.0' });
    expect(() => waiversFrom(scan(onLine), { ...DATES, kubectl: next })).toThrow(/usr\/local\/bin\/kubectl/);
    const unknown = finding('CVE-2026-3', { PkgName: 'k8s.io/kubernetes', FixedVersion: '' });
    expect(() => waiversFrom(scan(unknown), { ...DATES, kubectl: next })).toThrow(/usr\/local\/bin\/kubectl/);
    // A module that is neither Go nor Kubernetes' own is not tied to the line (Copilot on #2222).
    const other = finding('CVE-2026-5', { PkgName: 'golang.org/x/net', InstalledVersion: 'v0.40.0', FixedVersion: '0.41.0' });
    expect(() => waiversFrom(scan(other), { ...DATES, kubectl: next })).toThrow(/usr\/local\/bin\/kubectl/);
    const newerOnly = finding('CVE-2026-4', { PkgName: 'k8s.io/kubernetes', InstalledVersion: 'v1.37.4', FixedVersion: 'v1.38.0' });
    expect(waiversFrom(scan(newerOnly), { ...DATES, kubectl: next })).toHaveLength(1);
  });

  it('reads a Kubernetes release from a module version, and the pin from versions.env', () => {
    expect(kubernetesVersionOf('v0.38.0')).toBe('1.38.0');
    expect(kubernetesVersionOf('v1.38.2')).toBe('1.38.2');
    expect(kubernetesVersionOf('1.26.1-rc')).toBeNull();
    expect(pinnedKubectl('A=1\nKUBECTL_VERSION=1.37.4\nKUBECTL_SHA256=x\n')).toBe('1.37.4');
    expect(pinnedKubectl()).toMatch(/^\d+\.\d+\.\d+$/);
    expect(parseArgs(['--kubectl-fixed-in', '1.38.0', 'a.json']).kubectlFixedIn).toBe('1.38.0');
    expect(parseArgs(['--kubectl-cves', 'CVE-1,CVE-2', 'a.json'])).toMatchObject({ kubectlCves: 'CVE-1,CVE-2', files: ['a.json'] });
  });

  // The second case: no newer kubectl exists, so the finding waits on Kubernetes (2026-12-31).
  const net = (extra = {}) => ({ ...finding('CVE-2026-97044'), PkgName: 'golang.org/x/net', FixedVersion: '0.64.0', ...extra });
  const newest = { pinned: '1.38.0', newest: '1.38.0', cves: ['CVE-2026-97044'] };

  it('waives a finding in a module kubectl is built with when the pinned kubectl is the newest there is', () => {
    const entries = waiversFrom(scan(net()), { ...DATES, kubectl: newest });
    expect(entries).toHaveLength(1);
    expect(entries[0].statement).toBe('Waits on Kubernetes: kubectl 1.38.0 is the newest Kubernetes release and was built with this Go module. Checked 2026-11-12.');
    expect(parseArgs(['--kubectl-newest', '1.38.0', 'a.json']).kubectlNewest).toBe('1.38.0');
  });

  it('does not waive it when a newer kubectl exists, nobody listed it, or it is in Kubernetes itself', () => {
    const refused = [
      [net(), { ...newest, newest: '1.38.1' }],
      [net(), { ...newest, newest: undefined }],
      [net(), { ...newest, cves: [] }],
      [net({ PkgName: 'k8s.io/client-go' }), newest],
      [net({ PkgName: '' }), newest],
    ];
    for (const [found, kubectl] of refused) expect(() => waiversFrom(scan(found), { ...DATES, kubectl })).toThrow(/CVE-2026-97044 in usr\/local\/bin\/kubectl/);
  });

  it('leaves the committed kubectl waivers on the line versions.env pins', () => {
    const entries = parse(readFileSync(WAIVERS, 'utf8')).vulnerabilities.filter((e) => (e.paths ?? []).includes(KUBECTL));
    const pinned = pinnedKubectl();
    for (const e of entries) {
      const newestThen = /^Waits on Kubernetes: kubectl (\S+) is the newest/.exec(e.statement)?.[1];
      if (newestThen) {
        expect(newestThen, `${e.id}: kubectl moved, so scan again and drop or renew this waiver`).toBe(pinned);
        continue;
      }
      const fixedIn = /kubectl (\d+\.\d+\.\d+) fixes this/.exec(e.statement)?.[1];
      expect(fixedIn, e.id).toBeDefined();
      expect(e.statement, e.id).toContain(`from the ${pinned.split('.').slice(0, 2).join('.')} line`);
    }
  });
});

describe('.github/lab-image-scan-waivers.yaml, as committed', () => {
  const text = readFileSync(WAIVERS, 'utf8');
  const entries = parse(text).vulnerabilities;
  const written = text.match(/^# Written by scripts\/lab\/scan-waivers\.mjs on (\d{4}-\d{2}-\d{2});/m)?.[1];

  it('says when it was written', () => {
    expect(written).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('holds only vulnerability waivers, never misconfigurations, secrets or licences', () => {
    expect(Object.keys(parse(text))).toEqual(['vulnerabilities']);
    expect(entries.length).toBeGreaterThan(0);
  });

  it('names the place every waiver covers, so none sets a finding aside everywhere', () => {
    for (const e of entries) {
      expect((e.paths?.length ?? 0) + (e.purls?.length ?? 0), `${e.id} names no path or package`).toBeGreaterThan(0);
      for (const p of e.purls ?? []) expect(p, `${e.id}: a package URL without a version would cover every version`).toMatch(/@[^@]+$/);
    }
  });

  it('gives every waiver a reason naming who the fix waits on', () => {
    for (const e of entries) expect(e.statement, e.id).toMatch(/^Waits on .+\. Checked \d{4}-\d{2}-\d{2}\.$/);
  });

  it('ends every waiver within 31 days of being written, so each is looked at again', () => {
    const start = Date.parse(`${written}T00:00:00Z`);
    for (const e of entries) {
      const end = Date.parse(`${e.expired_at}T00:00:00Z`);
      expect(Number.isFinite(end), `${e.id} has no readable expired_at`).toBe(true);
      expect(end, e.id).toBeGreaterThan(start);
      expect((end - start) / 86400000, e.id).toBeLessThanOrEqual(31);
    }
  });

  it('is read by the weekly scan, which still fails on anything it does not cover', () => {
    const workflow = readFileSync(join(REPO, '.github', 'workflows', 'lab-supply-chain.yml'), 'utf8');
    expect(workflow).toContain('waivers=".github/lab-image-scan-waivers.yaml"');
    expect(workflow).toContain('test -s "$waivers"');
    expect(workflow).toContain('waive=(--ignorefile "$waivers" --show-suppressed)');
    expect(workflow).toContain('--ignore-unfixed "${waive[@]}" --exit-code 1');
  });
});
