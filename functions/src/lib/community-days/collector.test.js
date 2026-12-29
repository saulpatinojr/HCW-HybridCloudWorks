/** The community events the owner marked, on the Calendar once each. */
import { describe, expect, it } from 'vitest';
import { collectOpportunities } from './collector.js';

const event = (over) => ({ title: 'Lakeside Cloud Day', startDate: '2027-03-11', endDate: '2027-03-12', city: 'Toronto', country: 'CA', callCloses: '2027-02-05', ...over });
const note = (id, status, over) => ({ id: `community_days_event_${id}`, status, event: event(over) });
const storeOf = (notes, talks = []) => ({ queryDocs: async (container) => (container === 'speakerevents' ? talks : notes) });
const february = { from: new Date('2027-02-01T00:00:00.000Z'), to: new Date('2027-03-01T00:00:00.000Z') };
const march = { from: new Date('2027-03-12T00:00:00.000Z'), to: new Date('2027-04-01T00:00:00.000Z') };

describe('collectOpportunities', () => {
  it('shows when the call closes for one marked Interested, and the days of one applied to', async () => {
    const store = storeOf([note('1', 'interested'), note('2', 'applied', { title: 'Second' }), note('3', 'accepted', { title: 'Third' }), note('4', 'declined', { title: 'Fourth' })]);
    const closing = await collectOpportunities({ store, ...february });
    expect(closing.map((i) => [i.kind, i.title, i.start])).toEqual([['cfp-deadline', 'CFP deadline: Lakeside Cloud Day', '2027-02-05T00:00:00.000Z']]);
    // The window opens on the event's second day, and it still shows.
    const days = await collectOpportunities({ store, ...march });
    expect(days.map((i) => [i.kind, i.title, i.status, i.start, i.end, i.meta.talkStatus])).toEqual([
      ['opportunity', 'Second', 'pending', '2027-03-11T00:00:00.000Z', '2027-03-12T00:00:00.000Z', 'proposed'],
      ['opportunity', 'Third', 'approved', '2027-03-11T00:00:00.000Z', '2027-03-12T00:00:00.000Z', 'accepted'],
    ]);
    expect(days[0].meta.location).toBe('Toronto, CA');
  });

  it('leaves an event that is already a talk to that talk', async () => {
    const talks = [{ eventName: ' lakeside cloud day ', date: '2027-03-11' }];
    expect(await collectOpportunities({ store: storeOf([note('1', 'applied')], talks), ...march })).toEqual([]);
  });

  it('answers nothing for no marks and for a note that keeps no event', async () => {
    expect(await collectOpportunities({ store: storeOf([]), ...march })).toEqual([]);
    expect(await collectOpportunities({ store: storeOf([{ id: 'x', status: 'applied', event: null }]), ...march })).toEqual([]);
  });
});
