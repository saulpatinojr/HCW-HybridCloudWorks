/**
 * The Events page's pure rules (#2228): the form round trip, amounts, totals
 * (estimate beside actual), who pays each line, and overlapping events. Every
 * value is made up.
 */
import { describe, expect, it } from 'vitest';
import { LINK_PARAMS } from '@/lib/itemLinks';
import {
  EVENT_PARAM,
  amountOf,
  coordsOf,
  costTotals,
  emptyForm,
  eventsGivingSession,
  fieldsWith,
  formFromEvent,
  formatMoney,
  mapLink,
  needsAttention,
  overlapping,
  payerOfLine,
  payloadFromForm,
} from './eventsModel';

const EVENT = {
  id: 'attend_event_1',
  name: 'Example Cloud Summit',
  startDate: '2031-05-12',
  endDate: '2031-05-14',
  city: 'Exampleville',
  venue: '',
  venueAddress: '',
  websiteUrl: 'https://example.com/',
  registrationUrl: '',
  sponsor: 'Example Sponsor',
  locationCoords: '41.88, -87.63',
  color: 'teal',
  status: 'registered',
  notes: '',
  keyDates: [{ label: 'Registration closes', date: '2031-04-30' }],
  currency: 'USD',
  priceWindows: [{ label: 'Early', amount: 100, endsOn: '2031-02-01' }],
  costs: {
    registration: { estimate: 150, actual: 150, payer: '' },
    travel: { estimate: 400.5, actual: null, payer: 'self' },
    hotel: { estimate: null, actual: 640, payer: '' },
  },
  payer: 'employer',
  approval: 'asked',
  reimbursementNotes: '',
  talks: [{ id: 'event-1', sessionIds: ['example-session'], needsDetails: true }],
  needsDetails: false,
  tripItems: [],
};

describe('eventsModel', () => {
  it('opens on the same link parameter the rest of the admin uses', () => {
    expect(EVENT_PARAM).toBe(LINK_PARAMS.event);
  });

  it('round-trips a saved event through the form unchanged', () => {
    const fields = payloadFromForm(formFromEvent(EVENT));
    for (const key of Object.keys(fields)) expect(fields[key]).toEqual(EVENT[key]);
  });

  it('starts a new event as interested, payer undecided, approval not asked', () => {
    expect(
      payloadFromForm({ ...emptyForm(), name: ' Example ', startDate: '2031-01-01' })
    ).toMatchObject({
      name: 'Example',
      status: 'interested',
      payer: 'undecided',
      approval: 'not_asked',
      keyDates: [],
      priceWindows: [],
    });
  });

  it('reads typed amounts as numbers, empty as null, and passes anything else for the server to refuse', () => {
    expect(amountOf('1,250.50')).toBe(1250.5);
    expect(amountOf(' ')).toBeNull();
    expect(amountOf('lots')).toBe('lots');
  });

  it('totals the estimates and the actuals apart', () => {
    expect(costTotals(EVENT)).toEqual({ estimate: 550.5, actual: 790 });
    expect(costTotals({ costs: {} })).toEqual({ estimate: null, actual: null });
  });

  it('says who pays each line: its own payer, else the event’s', () => {
    expect(payerOfLine(EVENT, 'registration')).toBe('employer');
    expect(payerOfLine(EVENT, 'travel')).toBe('self');
  });

  it('writes money in the event’s currency', () => {
    expect(formatMoney(640, 'USD')).toBe('$640.00');
    expect(formatMoney(null, 'USD')).toBe('');
    expect(formatMoney(12.5)).toBe('12.5');
  });

  it('finds events whose days overlap, leaving out declined ones', () => {
    const others = [
      EVENT,
      {
        id: 'b',
        name: 'Example Meetup',
        startDate: '2031-05-14',
        endDate: '',
        status: 'interested',
      },
      { id: 'c', name: 'Example Later', startDate: '2031-05-15', endDate: '', status: 'attending' },
      {
        id: 'd',
        name: 'Example Declined',
        startDate: '2031-05-13',
        endDate: '',
        status: 'declined',
      },
    ];
    expect(overlapping(EVENT, others).map((e) => e.id)).toEqual(['b']);
  });

  it('reads a map position, and links it only when it is one', () => {
    expect(coordsOf(' 41.88 , -87.63 ')).toEqual({ lat: 41.88, lng: -87.63 });
    expect(coordsOf('91, 0')).toBeNull();
    expect(coordsOf('Exampleville')).toBeNull();
    expect(mapLink('1.5, 2.5')).toBe(
      'https://www.openstreetmap.org/?mlat=1.5&mlon=2.5#map=15/1.5/2.5'
    );
    expect(mapLink('')).toBe('');
  });

  it('lays one change over the whole event, leaving the rest as stored', () => {
    const fields = fieldsWith(EVENT, { needsDetails: true });
    expect(fields.needsDetails).toBe(true);
    expect(fields.talks).toEqual(EVENT.talks);
    expect(fields).not.toHaveProperty('makeTalk');
  });

  it('knows when an event or one of its talks still needs details', () => {
    expect(needsAttention(EVENT)).toBe(true);
    expect(needsAttention({ ...EVENT, talks: [] })).toBe(false);
    expect(needsAttention({ needsDetails: true })).toBe(true);
    expect(needsAttention({})).toBe(false);
  });

  it('finds the events, and their talks, that give a library session', () => {
    const other = { ...EVENT, id: 'attend_event_2', talks: [{ id: 'event-2', sessionIds: [] }] };
    expect(eventsGivingSession([EVENT, other], 'example-session')).toEqual([
      { event: EVENT, talks: [EVENT.talks[0]] },
    ]);
    expect(eventsGivingSession([{ id: 'x' }], 'example-session')).toEqual([]);
  });
});
