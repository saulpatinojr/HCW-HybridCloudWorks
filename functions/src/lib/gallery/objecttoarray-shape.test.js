/**
 * Our Cosmos DB answered 400 to a function straight after IN
 * (`s IN OBJECTTOARRAY(c.x)`). A mock store accepts any text, so eleven gallery queries were
 * written that way and passed every test, while on the live site no picture
 * could be deleted (2026-12-24). The list goes in a subquery instead:
 * `s IN (SELECT VALUE OBJECTTOARRAY(c.x))`. Checked on Microsoft's Cosmos DB
 * emulator, which answers 400 to the first and the right rows to the second.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import * as usage from './usage.js';
import * as olderRecords from './legacy-blogs.js';
import { PICKED_IMAGE_STORES, pickedImageQuery } from './picked-image-stores.js';

/** In any letter case, or with the function's name put in by a template. */
const FUNCTION_AFTER_IN = /\bIN\s+(?:OBJECTTOARRAY|ARRAY_\w+|SET\w+|\$\{\w+\})\s*\(/i;
const SOURCE = join(import.meta.dirname, '..', '..');

describe('a list made by a function is read through a subquery', () => {
  it('in every query the gallery asks about where a picture is used', () => {
    const queries = [
      ...[usage, olderRecords]
        .flatMap(Object.values)
        .filter((value) => typeof value === 'string' && value.startsWith('SELECT')),
      ...PICKED_IMAGE_STORES.map((entry) => pickedImageQuery(entry, ['covers/a.png', '/a.png']).query),
    ];
    expect(queries.length).toBeGreaterThan(15);
    expect(queries.filter((query) => FUNCTION_AFTER_IN.test(query))).toEqual([]);
    expect(usage.ALL_REFERENCES_QUERY).toContain('s IN (SELECT VALUE OBJECTTOARRAY(c.aiImageUrls))');
  });

  it('and nowhere else in the server code', () => {
    const files = readdirSync(SOURCE, { recursive: true }).filter(
      (name) => name.endsWith('.js') && !name.endsWith('.test.js')
    );
    expect(files.length).toBeGreaterThan(100);
    const wrong = files.filter((name) => FUNCTION_AFTER_IN.test(readFileSync(join(SOURCE, name), 'utf8')));
    expect(wrong).toEqual([]);
  });
});
