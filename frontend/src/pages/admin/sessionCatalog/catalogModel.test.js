/**
 * The Session catalog page's rules (#2161): a stored entry survives the form
 * unchanged. That its fixed lists are the server's is held by
 * functions/src/lib/session-catalog/lists-mirror.test.js.
 */
import { describe, expect, it } from 'vitest';
import {
  PROFILE_CHECKLIST,
  PROFILE_LIMITS,
  TRACKER_LABELS,
  TRACKER_STATUSES,
  emptyForm,
  formFromItem,
  isDirty,
  payloadFromForm,
  profileRoute,
  scoreFromForm,
  sheetRoute,
  slugFromTitle,
} from './catalogModel';

describe('slugFromTitle', () => {
  it('makes a catalog id from a title', () => {
    expect(slugFromTitle('Placeholder Session Title: Part 2!')).toBe(
      'placeholder-session-title-part-2'
    );
    expect(slugFromTitle('  ')).toBe('');
    expect(slugFromTitle('x'.repeat(100))).toHaveLength(80);
  });
});

describe('form and payload', () => {
  const ITEM = {
    catalogId: 'placeholder-session',
    status: 'alternate',
    title: 'Placeholder Session Title',
    sessionFormat: 'workshop',
    durations: [45, 90],
    level: 200,
    tracks: ['Networking'],
    suggestedTrack: 'Networking',
    solutionAreas: ['Placeholder area'],
    audienceCompanyTypes: [],
    audienceRoles: ['Placeholder role'],
    learningObjectives: ['Objective one', 'Objective two'],
    gistUrls: ['https://example.com/gist'],
    technicalReferences: [
      { label: 'Example docs', url: 'https://example.com/docs' },
      { label: '', url: 'https://example.com/bare' },
    ],
    speaker: {
      name: 'Placeholder Speaker',
      displayEmail: 'speaker@example.com',
      titleCompany: 'Example Co',
      bio: 'Bio.',
      headshotRef: '',
    },
    coSpeakers: [
      { name: 'Placeholder Co-speaker', displayEmail: 'cospeaker@example.com', titleCompany: '' },
    ],
    acceptanceScore: 64.5,
    reviewerNotes: 'Placeholder notes',
    programFitTags: ['example'],
  };

  it('turns a stored entry into the form and back without losing a value', () => {
    const fields = payloadFromForm(formFromItem(ITEM));
    expect(fields).toMatchObject({
      status: 'alternate',
      sessionFormat: 'workshop',
      durations: [45, 90],
      level: 200,
      tracks: ['Networking'],
      suggestedTrack: 'Networking',
      learningObjectives: ['Objective one', 'Objective two'],
      technicalReferences: ITEM.technicalReferences,
      coSpeakers: ITEM.coSpeakers,
      speaker: ITEM.speaker,
      acceptanceScore: 64.5,
      programFitTags: ['example'],
    });
  });

  it('sends empty values as empty, not as text the server would refuse', () => {
    const fields = payloadFromForm(emptyForm());
    expect(fields).toMatchObject({
      status: 'primary',
      sessionFormat: null,
      level: null,
      durations: [],
      acceptanceScore: null,
      suggestedTrack: null,
      gistUrls: [],
    });
  });

  it('knows when the form has changed', () => {
    const form = formFromItem(ITEM);
    expect(isDirty(form, formFromItem(ITEM))).toBe(false);
    expect(isDirty({ ...form, title: 'Changed' }, formFromItem(ITEM))).toBe(true);
  });
});

describe('scoreFromForm', () => {
  it('sends a blank box as no score', () => {
    expect(scoreFromForm('')).toBeNull();
    expect(scoreFromForm('   ')).toBeNull();
  });

  it('sends a number as a number', () => {
    expect(scoreFromForm('64.5')).toBe(64.5);
    expect(scoreFromForm(' 0 ')).toBe(0);
  });

  it('sends anything else as typed, so the server refuses it rather than clearing the score', () => {
    expect(scoreFromForm('abc')).toBe('abc');
    expect(JSON.parse(JSON.stringify({ s: scoreFromForm('abc') })).s).toBe('abc');
    expect(payloadFromForm({ ...emptyForm(), acceptanceScore: '12x' }).acceptanceScore).toBe('12x');
  });
});

describe('the session profile lists (#2451)', () => {
  it('has words of its own for each tracker status', () => {
    const labels = TRACKER_STATUSES.map((status) => TRACKER_LABELS[status]);
    expect(labels.every(Boolean)).toBe(true);
    expect(new Set(labels).size).toBe(TRACKER_STATUSES.length);
  });

  it('has a checklist with no key twice, that fits the limit', () => {
    const keys = PROFILE_CHECKLIST.map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.length).toBeLessThanOrEqual(PROFILE_LIMITS.checklistItems);
    // `own-` marks an item the owner added, so a standard item never starts with it.
    expect(keys.filter((key) => key.startsWith('own-'))).toEqual([]);
  });

  it('names the profile and sheet routes of one entry', () => {
    expect(profileRoute('example-session-a')).toBe('cms/session-catalog/example-session-a/profile');
    expect(sheetRoute('example-session-a')).toBe('cms/session-catalog/example-session-a/sheet');
  });

  it('sends no profile with the entry form, whose save must never touch one', () => {
    const fields = payloadFromForm(formFromItem({ catalogId: 'example-session-a', profile: {} }));
    expect(fields).not.toHaveProperty('profile');
  });
});
