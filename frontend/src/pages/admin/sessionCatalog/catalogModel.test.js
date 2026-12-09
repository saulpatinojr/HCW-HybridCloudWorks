/**
 * The Session Catalog page's rules (#2161): its fixed lists are the server's,
 * and a stored entry survives the form unchanged.
 */
import { describe, expect, it } from 'vitest';
import * as serverLists from '../../../../../functions/src/lib/session-catalog/lists.js';
import {
  FORMATS,
  INTERNAL_FIELDS,
  LEVELS,
  SHORT_750_MAX,
  STATUSES,
  TRACKS,
  emptyForm,
  formFromItem,
  isDirty,
  payloadFromForm,
  slugFromTitle,
} from './catalogModel';

describe('the browser copy of the server lists', () => {
  it.each([
    ['STATUSES', STATUSES],
    ['LEVELS', LEVELS],
    ['FORMATS', FORMATS],
    ['TRACKS', TRACKS],
    ['INTERNAL_FIELDS', INTERNAL_FIELDS],
  ])('%s matches functions/src/lib/session-catalog/lists.js', (name, list) => {
    expect([...list]).toEqual([...serverLists[name]]);
  });

  it('has the same 750 limit', () => {
    expect(SHORT_750_MAX).toBe(serverLists.SHORT_750_MAX);
  });
});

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
