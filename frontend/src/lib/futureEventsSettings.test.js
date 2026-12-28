/** The server decides what may be saved; this build's choices must be the same ones. */
import { describe, it, expect } from 'vitest';
import { FUTURE_EVENTS_CHOICES as SERVER_CHOICES } from '../../../functions/src/lib/admin-integrations/future-events-settings.js';
import {
  FUTURE_EVENTS_CHOICES,
  FUTURE_EVENTS_DEFAULTS,
  knownSettings,
} from './futureEventsSettings';

describe('the Events to apply to settings', () => {
  it('offer exactly what the server accepts', () => {
    expect(FUTURE_EVENTS_CHOICES).toEqual(SERVER_CHOICES);
  });

  it('start on one of their own choices', () => {
    expect(knownSettings(FUTURE_EVENTS_DEFAULTS)).toEqual(FUTURE_EVENTS_DEFAULTS);
  });

  it('pass over anything stored that is not a choice', () => {
    expect(knownSettings({ view: 'left', daysKept: 60, match: '60', other: 1 })).toEqual({
      daysKept: 60,
    });
    expect(knownSettings({ view: '' })).toEqual({ view: '' });
    expect(knownSettings(null)).toEqual({});
  });
});
