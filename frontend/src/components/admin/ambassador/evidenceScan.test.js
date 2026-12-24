/**
 * An evidence item filled from a document's reading (evidenceScan.js). The
 * talk and its numbers are made up.
 */
import { describe, expect, it } from 'vitest';
import { evidenceForm } from './EvidenceEditor';
import { boxesOf, fillEvidence, foundIn } from './evidenceScan';

const FIELDS = {
  title: 'Example Talk',
  date: '2026-04-02',
  url: 'https://example.com/talk',
  technology: ['Azure', 'Terraform'],
  tags: ['keynote'],
  metrics: { attendees: 120 },
};

describe('foundIn', () => {
  it('turns lists into comma text and numbers into text, and leaves the rest empty', () => {
    expect(foundIn(FIELDS)).toEqual({
      title: 'Example Talk',
      date: '2026-04-02',
      url: 'https://example.com/talk',
      description: '',
      technology: 'Azure, Terraform',
      tags: 'keynote',
      reach: '',
      attendees: '120',
      views: '',
      credits: '',
    });
    expect(Object.values(foundIn(null)).every((value) => value === '')).toBe(true);
  });
});

describe('fillEvidence', () => {
  it('fills the empty boxes, the reach numbers too, and says which', () => {
    const { form, words } = fillEvidence(evidenceForm(null), {}, FIELDS, 'doc-1');
    expect(form.title).toBe('Example Talk');
    expect(form.technology).toBe('Azure, Terraform');
    expect(form.metrics).toEqual({ reach: '', attendees: '120', views: '', credits: '' });
    expect(words).toBe('Filled from this document: Title, Date, URL, Technology, Tags, Attendees.');
  });

  it('keeps what was typed and names it', () => {
    const typed = { ...evidenceForm(null), title: 'My own title' };
    const { form, words } = fillEvidence(typed, {}, FIELDS, 'doc-1');
    expect(form.title).toBe('My own title');
    expect(words).toMatch(/Already filled, left as it was: Title\.$/);
  });

  it('changes nothing else on the form', () => {
    const start = { ...evidenceForm(null), notes: 'Keep', programIds: ['program-example'] };
    const { form } = fillEvidence(start, {}, FIELDS, 'doc-1');
    expect(form.notes).toBe('Keep');
    expect(form.programIds).toEqual(['program-example']);
    expect(boxesOf(start).title).toBe('');
  });
});
