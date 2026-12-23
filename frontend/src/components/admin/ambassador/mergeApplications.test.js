/**
 * Merging a program's applications into one: nothing the others hold is lost,
 * what will not fit is refused whole, and running it twice adds nothing.
 */
import { describe, expect, it } from 'vitest';
import { EVIDENCE_IDS_MAX } from '../../../../../functions/src/lib/ambassador/validate.js';
import { MERGE_LIMITS, duplicatePrograms, mergeApplications } from './mergeApplications';

const vaultFile = (id) => ({ name: `${id}.pdf`, vault: { documentId: id, attachmentId: 'a' } });
const KEEP = {
  id: 'a1',
  programId: 'p1',
  title: 'Example Program',
  status: 'active',
  evidenceIds: ['e1', 'e2'],
  files: [vaultFile('d1')],
  links: [{ label: 'One', url: 'https://example.com/1' }],
  responses: [
    { questionId: 'why', text: 'Because' },
    { questionId: 'how', text: '' },
  ],
  notes: 'Kept notes',
  startDate: '2026-01-01',
  updatedAt: '2026-02-01',
};
const OTHER = {
  id: 'a2',
  programId: 'p1',
  title: 'Earlier try',
  status: 'withdrawn',
  createdAt: '2025-05-01T00:00:00.000Z',
  evidenceIds: ['e2', 'e3'],
  files: [vaultFile('d1'), vaultFile('d2')],
  links: [{ label: 'Same', url: 'https://example.com/1' }],
  responses: [
    { questionId: 'why', text: 'Another reason' },
    { questionId: 'how', text: 'Like this' },
  ],
  notes: 'Other notes',
  startDate: '2025-06-01',
  renewalDate: '2027-01-01',
  history: [{ at: '2025-05-01T00:00:00.000Z', from: 'interested', to: 'withdrawn', note: 'Moved' }],
  updatedAt: '2026-01-01',
};

describe('duplicatePrograms', () => {
  it('names the programs with more than one, newest application first', () => {
    const groups = duplicatePrograms(
      [OTHER, KEEP, { id: 'b', programId: 'p2' }],
      [{ id: 'p1' }, { id: 'p2' }]
    );
    expect(groups.map((g) => [g.program.id, g.applications.map((a) => a.id)])).toEqual([
      ['p1', ['a1', 'a2']],
    ]);
  });
});

describe('mergeApplications', () => {
  it('joins the lists, fills the blanks, and writes the rest into the notes', () => {
    const { body, problem } = mergeApplications(KEEP, [OTHER]);
    expect(problem).toBeNull();
    expect(body.evidenceIds).toEqual(['e1', 'e2', 'e3']);
    expect(body.files.map((f) => f.name)).toEqual(['d1.pdf', 'd2.pdf']);
    expect(body.links).toEqual(KEEP.links);
    expect(body.responses).toEqual([
      { questionId: 'why', text: 'Because' },
      { questionId: 'how', text: 'Like this' },
    ]);
    expect(body.renewalDate).toBe('2027-01-01');
    expect(body).not.toHaveProperty('startDate');
    expect(body.notes).toMatch(/^Kept notes/);
    for (const text of ['Another reason', 'Other notes', 'start date 2025-06-01', 'Moved']) {
      expect(body.notes).toContain(text);
    }
  });

  it('writes a different badge and period into the notes, and fills a blank custom value', () => {
    const { body } = mergeApplications(
      { ...KEEP, badgeImageUrl: 'https://example.com/a.png', customValues: { tier: '' } },
      [
        {
          ...OTHER,
          badgeImageUrl: 'https://example.com/b.png',
          qualificationPeriod: { start: '2025-01-01', end: '2025-12-31' },
          customValues: { tier: 'Gold' },
        },
      ]
    );
    expect(body.badgeImageUrl).toBeUndefined();
    expect(body.notes).toContain('https://example.com/b.png');
    expect(body.notes).toContain('2025-01-01 to 2025-12-31');
    expect(body.customValues).toEqual({ tier: 'Gold' });
  });

  it('repeats no feedback when it is run again', () => {
    const keep = { ...KEEP, reviewerFeedback: 'one' };
    const other = { ...OTHER, reviewerFeedback: 'two' };
    const { body } = mergeApplications(keep, [other]);
    expect(body.reviewerFeedback).toBe('one\n\ntwo');
    const again = mergeApplications({ ...keep, ...body }, [other]).body;
    expect(again.reviewerFeedback).toBe(body.reviewerFeedback);
  });

  it('adds nothing the second time', () => {
    const { body } = mergeApplications(KEEP, [OTHER]);
    expect(mergeApplications({ ...KEEP, ...body }, [OTHER]).body.notes).toBe(body.notes);
  });

  it('refuses what one application could not hold', () => {
    const many = { ...OTHER, files: Array.from({ length: 100 }, (_, i) => vaultFile(`x${i}`)) };
    expect(mergeApplications(KEEP, [many]).problem).toMatch(
      /101 files, and one application keeps 100/
    );
    expect(mergeApplications(KEEP, [{ ...OTHER, notes: 'x'.repeat(20000) }]).problem).toMatch(
      /notes are too long/
    );
  });

  it('counts evidence as the server does', () => {
    expect(MERGE_LIMITS.evidenceIds).toBe(EVIDENCE_IDS_MAX);
  });
});
