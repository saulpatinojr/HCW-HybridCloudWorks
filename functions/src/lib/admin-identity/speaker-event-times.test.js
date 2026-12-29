/** The hours of a talk: saved together, checked, and published only for a talk that is shown. */
import { describe, expect, it } from 'vitest';
import { sanitizeSpeakerEvent } from '../snapshots-speaker-event.js';
import { validateSpeakerEventData } from './speaker-event-rules.js';

const hours = { startTime: '10:30', endTime: '11:15', timeZone: 'America/Chicago' };

describe('a talk’s hours', () => {
  it('are kept as written, with Central when no zone was named, and nothing when emptied', () => {
    expect(validateSpeakerEventData(hours)).toEqual({ value: hours });
    expect(validateSpeakerEventData({ ...hours, endTime: '', timeZone: null }).value).toEqual({ ...hours, endTime: null });
    expect(validateSpeakerEventData({ startTime: null, endTime: null, timeZone: 'America/Toronto' }).value).toEqual({ startTime: null, endTime: null, timeZone: null });
  });

  it('are left alone by a save that names none, and refused when only some are named', () => {
    expect(validateSpeakerEventData({ topic: 'x' })).toEqual({ value: { topic: 'x' } });
    expect(validateSpeakerEventData({ endTime: '11:00' }).error).toMatch(/saved together/);
    expect(validateSpeakerEventData({ ...hours, endTime: '10:00' }).error).toMatch(/after the start/);
    expect(validateSpeakerEventData({ ...hours, timeZone: 'Nowhere' }).error).toMatch(/time zone/);
  });

  it('are published with a shown talk only', () => {
    const talk = { id: 't', name: 'A talk', date: '2027-02-17', status: 'accepted', display: true, ...hours };
    expect(sanitizeSpeakerEvent(talk)).toMatchObject(hours);
    expect(sanitizeSpeakerEvent({ ...talk, status: 'proposed' })).toBeNull();
    expect(sanitizeSpeakerEvent({ ...talk, startTime: null, endTime: null, timeZone: null })).not.toHaveProperty('startTime', '10:30');
  });
});
