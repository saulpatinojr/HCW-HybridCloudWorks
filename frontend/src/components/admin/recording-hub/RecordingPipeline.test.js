/**
 * When the box offers the link to a draft made before the list existed: only
 * when the list, as shown, does not already hold that draft.
 */
import { describe, it, expect } from 'vitest';
import { earlierDraftId } from './RecordingPipeline';

const rec = { id: 'stored-1', contentId: 'c-old' };

describe('earlierDraftId', () => {
  it('offers the link when the list does not hold the draft', () => {
    expect(earlierDraftId(rec, { loading: false, data: [] })).toBe('c-old');
  });

  it('offers nothing when the list shows the draft', () => {
    expect(earlierDraftId(rec, { loading: false, data: [{ id: 'c-old' }] })).toBeNull();
  });

  it('offers the link when the draft in the list is soft-deleted, so is not shown', () => {
    const data = [{ id: 'c-old', softDeletedAt: '2026-12-01T00:00:00.000Z' }];
    expect(earlierDraftId(rec, { loading: false, data })).toBe('c-old');
  });

  it('offers the link when the list could not be read, and nothing while it is read', () => {
    expect(earlierDraftId(rec, { loading: false, error: 'x', data: [] })).toBe('c-old');
    expect(earlierDraftId(rec, { loading: true, data: [] })).toBeNull();
  });

  it('offers nothing for a recording with no earlier draft', () => {
    expect(earlierDraftId({ id: 'stored-2' }, { loading: false, data: [] })).toBeNull();
  });
});
