/**
 * The new-creator gate for the Second Brain allowlist (#2177). Every source
 * in SOURCES ends up as notes in the owner's Obsidian vault, so a source is
 * not added until it has a folder in the vault convention
 * (obsidian-plugin/src/vault-convention.js SOURCE_LABELS), an entry in the
 * creator registry, and a row on docs/standards/vault-convention.md. This
 * test fails when any of the three is missing, or left behind after a
 * source is removed.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { SOURCES } from './sources.js';
import {
  CREATORS,
  SOURCE_LABELS,
} from '../../../../obsidian-plugin/src/vault-convention.js';

const containers = SOURCES.map(([container]) => container);
const spec = readFileSync(
  new URL('../../../../docs/standards/vault-convention.md', import.meta.url),
  'utf8',
);

describe('vault convention: brain sources', () => {
  it('gives every source a folder name, and keeps none for a removed source', () => {
    expect(Object.keys(SOURCE_LABELS).sort()).toEqual([...containers].sort());
  });

  it('lists every source under the reference creator in the registry', () => {
    const references = CREATORS.find((c) => c.id === 'brain-references');
    expect([...references.sources].sort()).toEqual([...containers].sort());
  });

  it('describes every source on the convention page, with its folder', () => {
    for (const container of containers)
      expect(spec).toContain(`| \`${container}\` | ${SOURCE_LABELS[container]} |`);
  });
});
