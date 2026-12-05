import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The guarded talk save (#2016) replaces a record with replaceDocIfMatch, so
// the store this route file hands the handlers must carry it; a missing
// method would answer every guarded full save with a 500.
describe('admin-identity-http store', () => {
  const source = readFileSync(new URL('./admin-identity-http.js', import.meta.url), 'utf8');
  const store = source.match(/store:\s*\{([^}]*)\}/)?.[1] || '';

  it.each(['readDoc', 'createDoc', 'patchDoc', 'replaceDocIfMatch', 'deleteDoc'])('hands the handlers %s', (name) => {
    expect(store.split(',').map((part) => part.trim())).toContain(name);
  });
});
