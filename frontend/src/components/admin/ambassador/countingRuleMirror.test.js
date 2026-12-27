/**
 * The rule for which evidence row counts toward which requirement is written
 * twice: on the server, which scores readiness, and here in the browser,
 * which draws an application's checklist. This runs both over the same table
 * of cases, so the two cannot drift apart without a failing test. The
 * server's file is the rule; change it first.
 *
 * Only values the server can store are used. It trims a requirement's name
 * and stores an empty source id as none, so a name with spaces around it or
 * a source id of `0` is not a case either copy has to agree on.
 */
import { describe, expect, it } from 'vitest';
import {
  evidenceCountsToward as serverCounts,
  isHandEntered as serverHandEntered,
  isUnfiled as serverUnfiled,
  readinessUnit as serverUnit,
} from '../../../../../functions/src/lib/ambassador/readiness.js';
import {
  evidenceCountsToward as browserCounts,
  isHandEnteredRow as browserHandEntered,
  isUnfiled as browserUnfiled,
  readinessUnit as browserUnit,
} from './ambassadorModel';

const SOURCES = ['manual', 'content', 'speakerevents'];
const SOURCE_IDS = [undefined, null, '', 'import-1'];
const NAMED = [undefined, null, '', 'talks', 'posts', 'not-a-requirement'];
const UNITS = ['items', 'credits'];
const REQUIREMENTS = [
  { id: 'talks', evidenceTypes: ['manual', 'speakerevents'] },
  { id: 'posts', evidenceTypes: ['content'] },
  { id: 'any', evidenceTypes: [] },
  { id: 'untyped' },
  { id: 'talks', evidenceTypes: ['manual'], filedOnly: true },
];

/** Every combination of the values above, as evidence rows. */
function rows() {
  const out = [];
  for (const sourceModule of SOURCES) {
    for (const sourceId of SOURCE_IDS) {
      for (const requirementId of NAMED) {
        out.push({ sourceModule, sourceId, requirementId });
      }
    }
  }
  return out;
}

const label = (row) => JSON.stringify(row);

describe('the counting rule, server and browser', () => {
  it('agree on whether a row counts toward a requirement, for every case', () => {
    const differences = [];
    for (const row of rows()) {
      for (const requirement of REQUIREMENTS) {
        for (const unit of UNITS) {
          const server = serverCounts(row, requirement, unit);
          const browser = browserCounts(row, requirement, unit);
          if (server !== browser) {
            differences.push(`${label(row)} → ${requirement.id} (${unit}): server ${server}`);
          }
        }
      }
    }
    expect(differences).toEqual([]);
  });

  it('agree on which rows are entered by hand and which are unfiled', () => {
    for (const row of rows()) {
      expect(browserHandEntered(row), label(row)).toBe(serverHandEntered(row));
      for (const unit of UNITS) {
        expect(browserUnfiled(row, unit), `${label(row)} ${unit}`).toBe(serverUnfiled(row, unit));
      }
    }
  });

  it('agree on the unit a program counts in', () => {
    const programs = [
      undefined,
      {},
      { scoring: {} },
      { scoring: { unit: 'credits' } },
      { scoring: { unit: 'items' } },
      { scoring: { unit: 'other' } },
    ];
    for (const program of programs) {
      expect(browserUnit(program)).toBe(serverUnit(program));
    }
  });
});
