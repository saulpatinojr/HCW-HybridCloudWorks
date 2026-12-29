/**
 * A talk's hours in the form. They are sent together and only when they
 * changed, so a server that does not know them yet still takes every other
 * save; and the Calendar's Add a date opens an empty form.
 */
import { describe, expect, it } from 'vitest';
import { EMPTY_FORM, buildSpeakingEventPayload, formFromManual } from './eventModel';
import { findLinkedTalk } from './linkedTalk';

const HOURS = { startTime: '10:30', endTime: '11:15', timeZone: 'America/Toronto' };
const stored = { eventName: 'A talk', date: '2027-02-17', status: 'accepted' };
const saved = (row, change) => {
  const opened = formFromManual(row);
  return buildSpeakingEventPayload(null, { ...opened, ...change }, opened);
};

describe('a talk’s hours', () => {
  it('are left out of a save that did not touch them', () => {
    expect(saved(stored, { topic: 'x' })).not.toHaveProperty('startTime');
    expect(saved({ ...stored, ...HOURS }, { topic: 'x' })).not.toHaveProperty('timeZone');
    // A zone picked with no start says nothing yet.
    expect(saved(stored, { timeZone: 'America/Toronto' })).not.toHaveProperty('timeZone');
  });

  it('are sent together when one changed, and as nothing when the start was emptied', () => {
    expect(saved(stored, { startTime: '09:00' })).toMatchObject({
      startTime: '09:00',
      endTime: null,
      timeZone: 'America/Chicago',
    });
    expect(saved({ ...stored, ...HOURS }, { endTime: '12:00' })).toMatchObject({
      ...HOURS,
      endTime: '12:00',
    });
    expect(saved({ ...stored, ...HOURS }, { startTime: '' })).toMatchObject({
      startTime: null,
      endTime: null,
      timeZone: null,
    });
  });

  it('are sent with a new talk that has them', () => {
    const form = { ...EMPTY_FORM, _manualName: 'New', _manualDate: '2027-02-17', ...HOURS };
    expect(buildSpeakingEventPayload(null, form)).toMatchObject(HOURS);
    expect(buildSpeakingEventPayload(null, { ...form, startTime: '' })).not.toHaveProperty(
      'startTime'
    );
  });
});

it('opens an empty form for the link to a new talk', () => {
  expect(findLinkedTalk({ mergedEvents: [], manualEntries: [] }, 'new')).toEqual({
    kind: 'new',
    row: null,
    tab: 'upcoming',
  });
});
