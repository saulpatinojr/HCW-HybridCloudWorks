/**
 * A framework written on the admin board publishes with no bypass.
 *
 * `__fixtures__/framework-board-save.json` is the exact record the board
 * sends when a framework is saved; the website's own test
 * (frontend/src/components/admin/FrameworkReviewBoard.test.jsx) fails if the
 * board stops sending it. Here that record goes through the two things that
 * stand between a save and a live page: the save's validation and the
 * publish check.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildContentQualityReport } from './content-quality.js';
import { validateAndNormalizeUpdateContentItemUpdates } from './content-update-validation.js';
import { FRAMEWORK_PARTS_FIELD, everyPartHasBody, partHasBody, partListOf } from './framework-shape.js';
import { CONTRACTS, getMissingContractFields } from './publish-contracts.js';

const boardSave = JSON.parse(
  readFileSync(new URL('./__fixtures__/framework-board-save.json', import.meta.url), 'utf8')
);

/** The stored record after the board's save lands on a framework draft. */
const storedAfter = (updates) => ({
  id: 'framework-1',
  type: 'framework',
  publishTarget: 'framework',
  ...validateAndNormalizeUpdateContentItemUpdates(updates),
});

describe('a framework as the admin board saves it', () => {
  it('is accepted by the save and passes the publish check', () => {
    const stored = storedAfter(boardSave);
    expect(stored[FRAMEWORK_PARTS_FIELD]).toEqual(boardSave[FRAMEWORK_PARTS_FIELD]);
    expect(getMissingContractFields(stored, CONTRACTS.framework)).toEqual([]);

    const report = buildContentQualityReport(stored, null, 'framework');
    expect(report.issues).toEqual([]);
    expect(report.ready).toBe(true);
  });

  it('did not pass in the shape the board used to save, one plain line for each part', () => {
    const oldShape = {
      ...boardSave,
      keyPillars: ['Discover', 'Assess', 'Prepare'],
      frameworkConcepts: ['Discover', 'Assess', 'Prepare'],
    };
    expect(getMissingContractFields(storedAfter(oldShape), CONTRACTS.framework)).toEqual([
      'a summary on every framework pillar',
    ]);
  });

  it('keeps a score list and a cleared older list as the board sends them', () => {
    const stored = storedAfter({
      ...boardSave,
      keyPillars: null,
      maturityScores: [
        {
          pillar: 'security',
          score: 4,
          source: 'https://example.com/source',
          checkedOn: '2026-12-30',
        },
      ],
    });
    expect(stored.keyPillars).toBeNull();
    expect(stored.maturityScores).toHaveLength(1);
    expect(getMissingContractFields(stored, CONTRACTS.framework)).toEqual([]);
  });
});

describe('the publish check reads the fields the public pages read, in their order', () => {
  const part = (label) => ({ label, summary: `${label} in a sentence.` });

  it('judges the parts a page shows when an older plain list is also stored', () => {
    const doc = {
      frameworkNodes: [part('One'), part('Two'), part('Three')],
      keyPillars: ['One', 'Two', 'Three'],
    };
    expect(getMissingContractFields(doc, CONTRACTS.framework)).toEqual([]);
  });

  it('reads a record whose parts are under frameworkPillars', () => {
    const doc = { frameworkPillars: [part('One'), part('Two'), part('Three')] };
    expect(getMissingContractFields(doc, CONTRACTS.framework)).toEqual([]);
  });
});

describe('framework-shape', () => {
  it('reads a list as it is and text one part per line', () => {
    expect(partListOf(['a', 'b'])).toEqual(['a', 'b']);
    expect(partListOf(' a \n\n b ')).toEqual(['a', 'b']);
    expect(partListOf(null)).toEqual([]);
    // An object or a number is not a list of parts, and is not read as text.
    expect(partListOf({ label: 'Security' })).toEqual([]);
    expect(partListOf(5)).toEqual([]);
  });

  it('counts a part as filled only when it is an object with text', () => {
    expect(partHasBody('Security')).toBe(false);
    expect(partHasBody({ label: 'Security' })).toBe(false);
    expect(partHasBody({ label: 'Security', summary: '  ' })).toBe(false);
    expect(partHasBody({ label: 'Security', description: 'Text.' })).toBe(true);
    expect(everyPartHasBody([])).toBe(false);
    expect(everyPartHasBody([{ summary: 'x' }, 'bare'])).toBe(false);
  });
});
