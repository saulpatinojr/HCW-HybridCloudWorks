/**
 * An architecture example that calls an Azure Verified Module names a version
 * the lab image carries (#1604).
 *
 * Each design page shows its Terraform example next to a browser-lab
 * button. The lab runs with no network, so it can only load the
 * modules the lab image vendors (keeps a copy of). `labResolution` in
 * `src/lib/landingZone/labImage.js` is the lab's own rule for that, in
 * JavaScript: which copy each `module` block resolves to, by the same
 * constraint rules and source spellings, and which it would leave for
 * `terraform init` to fail on. The hub-and-spoke example had `0.21.0` typed
 * in while the builder and the image had moved to the next release, so a
 * reader who pasted it into the lab got a version the lab does not have.
 * The versions are read from `AVM_MODULES` here, never typed in, so the
 * weekly bump that moves them keeps this test green.
 *
 * That example is gone: every design now has a `main.tf` of its own, built from
 * plain resources. None calls a module today, so what keeps the first test
 * honest is that the files are really read, and that the last test still
 * catches a wrong version.
 */
import { describe, it, expect } from 'vitest';
import { AVM_MODULES } from '../lib/landingZone/avmVersions';
import { labResolution } from '../lib/landingZone/labImage';
import { architecturesByProvider } from './architectures';

/** Every design's Terraform, as the lab would receive it. */
const files = Object.entries(
  import.meta.glob('./designDetails/*/*/main.tf', { query: '?raw', import: 'default', eager: true })
).map(([path, content]) => ({ path, content }));

/** What the lab would fail on, one line per module and constraint. */
const unresolved = (given) =>
  labResolution(given).unresolved.map(
    (row) => `${row.path}: ${row.module} "${row.constraint}" (the lab has ${row.have.join(', ')})`
  );

describe('architecture examples name module versions the lab image carries (#1604)', () => {
  it('resolves every Azure Verified Module call in every example to a vendored copy', () => {
    expect(unresolved(files)).toEqual([]);
  });

  it('reads the Terraform of every design, so the test above cannot pass on nothing', () => {
    const designs = Object.values(architecturesByProvider).flatMap(Object.values);
    expect(files).toHaveLength(designs.length);
    // No design carries a short example beside its whole file any more.
    expect(designs.filter(({ terraformCode }) => terraformCode)).toEqual([]);
    for (const { path, content } of files) expect(content, path).toMatch(/resource "/);
  });

  it('catches an example with 0.21.0 typed in, the version the hub-and-spoke example showed', () => {
    const { source, version } = AVM_MODULES['avm-ptn-alz'];
    const typed = (pin) => [
      {
        path: 'x/main.tf',
        content: `module "x" {\n  source  = "${source}"\n  version = "${pin}"\n}`,
      },
    ];
    expect(version).not.toBe('0.21.0');
    expect(labResolution(typed('0.21.0')).unresolved).toHaveLength(1);
    expect(unresolved(typed('0.21.0'))[0]).toContain('avm-ptn-alz "0.21.0"');
    expect(labResolution(typed(version)).ok).toBe(true);
  });
});
