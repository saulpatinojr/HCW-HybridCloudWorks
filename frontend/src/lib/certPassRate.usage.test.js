/**
 * A pass rate reaches a screen only through sourcedPassRate (certPassRate.js).
 * About fifty certification rows carry a `successRate` with no source; a
 * screen that read the field itself would show them again.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { sourcedPassRate } from './certPassRate';
import { certifications as awsCertifications } from '@/data/aws/certifications';
import { certifications as azureCertifications } from '@/data/azure/certifications';

// This file's own folder, the way the other tests that read source files find it.
const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(here, '..');

/** Every .jsx file under src/ that is not a test. */
function screens(dir = SRC, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) screens(full, out);
    else if (entry.name.endsWith('.jsx') && !entry.name.includes('.test.')) out.push(full);
  }
  return out;
}

describe('pass rates on screens', () => {
  it('no screen reads successRate itself', () => {
    const readers = screens()
      .filter((file) => /\.successRate\b/.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(SRC, file));
    expect(readers).toEqual([]);
  });

  it('shows a figure only for a row that records its source', () => {
    for (const cert of [...awsCertifications, ...azureCertifications]) {
      const shown = sourcedPassRate(cert);
      if (shown) expect(cert.successRateSource).toMatch(/^https:\/\//);
      else expect(shown).toBeNull();
    }
  });
});
