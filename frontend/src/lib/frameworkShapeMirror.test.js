/**
 * The two copies of "what a framework's parts look like": the server's
 * functions/src/lib/cms/framework-shape.js, which the publish check uses, and
 * this build's lib/frameworkShape.js, which the admin board and the public
 * pages use. If they differ, the board can save a framework the check
 * refuses, which is the fault this pair of files was written to end.
 */
import { describe, it, expect } from 'vitest';
import * as server from '../../../functions/src/lib/cms/framework-shape.js';
import * as browser from './frameworkShape';

const CASES = [
  undefined,
  null,
  '',
  'Security\nReliability\n\n Cost ',
  [],
  ['Security', 'Reliability', 'Cost'],
  [{ label: 'Security' }],
  [{ label: 'Security', summary: '   ' }],
  [{ label: 'Security', summary: 'Text.' }, 'Reliability'],
  [
    { label: 'A', summary: 'x' },
    { title: 'B', description: 'y' },
    { name: 'C', details: 'z' },
  ],
  [
    { label: 'A', implementation: 'x' },
    { label: 'B', guidance: 'not a body key' },
  ],
  [null, 7, { summary: 'x' }],
  // Not a list and not text: no parts, never a part named "[object Object]" or "5".
  { label: 'Security', summary: 'Text.' },
  5,
  true,
];

describe("the server's framework shape and this build's copy", () => {
  it('name the same fields, in the same order, and the same numbers', () => {
    expect(browser.FRAMEWORK_PARTS_FIELD).toBe(server.FRAMEWORK_PARTS_FIELD);
    expect([...browser.FRAMEWORK_PART_FIELDS]).toEqual([...server.FRAMEWORK_PART_FIELDS]);
    expect([...browser.PART_BODY_KEYS]).toEqual([...server.PART_BODY_KEYS]);
    expect(browser.MIN_FRAMEWORK_PARTS).toBe(server.MIN_FRAMEWORK_PARTS);
    expect(browser.FRAMEWORK_STRUCTURE_FIELD).toBe(server.FRAMEWORK_STRUCTURE_FIELD);
    expect([...browser.FRAMEWORK_STRUCTURES]).toEqual([...server.FRAMEWORK_STRUCTURES]);
    expect([...browser.FRAMEWORK_PART_KINDS]).toEqual([...server.FRAMEWORK_PART_KINDS]);
  });

  it('the server file exports nothing the copy lacks', () => {
    for (const name of Object.keys(server)) expect(browser, name).toHaveProperty(name);
  });

  it.each(CASES.map((value, index) => [index, value]))(
    'read case %i the same way',
    (_index, value) => {
      expect(browser.partListOf(value)).toEqual(server.partListOf(value));
      expect(browser.everyPartHasBody(value)).toBe(server.everyPartHasBody(value));
      for (const entry of server.partListOf(value)) {
        expect(browser.partHasBody(entry)).toBe(server.partHasBody(entry));
      }
    }
  );
});
