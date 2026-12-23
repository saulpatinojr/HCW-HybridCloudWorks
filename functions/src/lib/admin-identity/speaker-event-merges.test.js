/**
 * The two lists a talk keeps about duplicates of its event: what is stored,
 * what is refused, and that neither reaches the public snapshot.
 */
import { describe, expect, it } from 'vitest';
import { sanitizeSpeakerEvent } from '../snapshots-speaker-event.js';
import { validateSpeakerEventData } from './speaker-event-rules.js';
import { MERGED_FROM_MAX, NOT_DUPLICATE_MAX } from './speaker-event-merges.js';

const merged = (over = {}) => ({
  source: 'community-days',
  id: 'event-1',
  title: 'Example Community Day',
  url: 'https://example.org/day',
  ...over,
});

describe('mergedFrom', () => {
  it('keeps the source, id, title and address of each entry, and nothing else that was sent', () => {
    const { value } = validateSpeakerEventData({ mergedFrom: [merged({ extra: 'x', 'a.b': 1 })] });
    expect(value).toEqual({ mergedFrom: [merged()] });
  });

  it('keeps an entry once, and an address only when it is a web address', () => {
    const { value } = validateSpeakerEventData({
      mergedFrom: [merged(), merged({ url: 'javascript:alert(1)' }), merged({ source: 'talk' })],
    });
    expect(value.mergedFrom).toEqual([merged({ url: null }), merged({ source: 'talk' })]);
  });

  it('is cleared by null', () => {
    expect(validateSpeakerEventData({ mergedFrom: null }).value).toEqual({ mergedFrom: [] });
  });

  it.each([
    ['text', 'event-1'],
    ['an unknown source', [merged({ source: 'elsewhere' })]],
    ['no id', [merged({ id: ' ' })]],
    ['a null entry', [null]],
    ['too many', Array.from({ length: MERGED_FROM_MAX + 1 }, (_, i) => merged({ id: `event-${i}` }))],
  ])('refuses %s, without repeating it', (_name, mergedFrom) => {
    const { error } = validateSpeakerEventData({ mergedFrom });
    expect(error).toMatch(/^mergedFrom /);
    expect(error).not.toMatch(/event-|elsewhere/);
  });
});

describe('notDuplicateOf', () => {
  it('keeps each key once', () => {
    const { value } = validateSpeakerEventData({
      notDuplicateOf: ['community-days:event-1', 'talk:event-2', 'talk:event-2'],
    });
    expect(value.notDuplicateOf).toEqual(['community-days:event-1', 'talk:event-2']);
  });

  it.each([
    ['a key with no source', ['event-1']],
    ['an unknown source', ['elsewhere:event-1']],
    ['no id', ['talk:']],
    ['a number', [7]],
    ['too many', Array.from({ length: NOT_DUPLICATE_MAX + 1 }, (_, i) => `talk:${i}`)],
  ])('refuses %s', (_name, notDuplicateOf) => {
    expect(validateSpeakerEventData({ notDuplicateOf }).error).toMatch(/^notDuplicateOf /);
  });
});

it('publishes neither list', () => {
  const published = sanitizeSpeakerEvent({
    id: 'event-9',
    name: 'Example Conf',
    display: true,
    status: 'accepted',
    mergedFrom: [merged()],
    notDuplicateOf: ['talk:event-2'],
  });
  expect(published.name).toBe('Example Conf');
  expect(published).not.toHaveProperty('mergedFrom');
  expect(published).not.toHaveProperty('notDuplicateOf');
});
