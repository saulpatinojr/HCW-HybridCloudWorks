/**
 * The news count and the shadow rules (#2476, step 5), on their own. What the
 * owner's window makes of them is in window.test.js. Everything said here is
 * invented for the test.
 */
import { describe, expect, it, vi } from 'vitest';
import { memoryStore } from '../../../test/memory-store.js';
import { RECORDS } from '../brain/model.js';
import { COUNT_FOR_MS, DAY_MS, SIGNAL_DAYS_KEPT, createNewsCounter, newsSignalOf } from './news-signals.js';
import { firstMet, wouldBeTags } from './shadow-rules.js';

const NOW = new Date('2026-12-30T10:00:00.000Z');
const OWNER = '00000000-0000-0000-0000-000000000001';
const at = (days, ms = 0) => NOW.getTime() - days * DAY_MS + ms;
const signal = (fields) => newsSignalOf({ url: 'https://news.example/a', title: 'Terraform news', ...fields }, NOW);

describe('one record of news', () => {
  it('holds the site, the day, the tags and two hashes, and none of the words or the address', () => {
    const record = signal({ url: 'https://www.news.example/Secret-Path?utm_source=x', summary: 'About kubernetes.', publishedAt: '2026-12-29T23:00:00Z' });
    expect(record).toEqual({
      id: expect.stringMatching(/^newssignal_[a-f0-9]{40}$/),
      type: 'news-signal',
      site: 'news.example',
      day: '2026-12-29',
      tags: ['topic/kubernetes', 'topic/devops'],
      story: expect.stringMatching(/^[a-f0-9]{16}$/),
      ttl: SIGNAL_DAYS_KEPT * 24 * 60 * 60,
    });
    expect(JSON.stringify(record)).not.toMatch(/secret|utm|news of|about/i);
  });

  it('matches whole words only, with the router\'s own table', () => {
    expect(signal({ title: 'Maintaining trains in Spain' })).toBeNull();
    expect(signal({ title: 'What AI means for trains' }).tags).toEqual(['topic/ai']);
  });

  it('is one story when two sites give it the same title, and one item when an address differs only in tracking', () => {
    const [one, two] = [signal({ title: 'Terraform 9: out now' }), signal({ title: 'Terraform 9 – Out Now!', url: 'https://other.example/b' })];
    expect(one.story).toBe(two.story);
    expect(one.id).not.toBe(two.id);
    expect(signal({ url: 'https://www.news.example/a/?utm_medium=rss#top' }).id).toBe(signal({}).id);
  });

  it('is on the day it was published, never later than today, and today when it gives none', () => {
    expect(signal({ publishedAt: '2027-02-01T00:00:00Z' }).day).toBe('2026-12-30');
    expect(signal({ publishedAt: 'not a date' }).day).toBe('2026-12-30');
    expect(signal({}).day).toBe('2026-12-30');
  });

  it('is not made for something without a web address, or older than records are kept', () => {
    expect(signal({ url: 'not an address' })).toBeNull();
    expect(signal({ url: 'mailto:someone@example.com' })).toBeNull();
    expect(signal({ publishedAt: new Date(at(SIGNAL_DAYS_KEPT)).toISOString() })).not.toBeNull();
    expect(signal({ publishedAt: new Date(at(SIGNAL_DAYS_KEPT + 1)).toISOString() })).toBeNull();
  });
});

describe('counting a run', () => {
  const item = (name) => ({ url: `https://news.example/${name}`, title: `Terraform ${name}` });
  const counter = (more = {}) => {
    const store = memoryStore();
    return { store, count: createNewsCounter({ createDoc: store.createDoc, ownerId: OWNER, now: () => NOW, ...more }) };
  };

  it('stores an item once, in the brain\'s container and the owner\'s partition', async () => {
    const { store, count } = counter();
    await count([item('a'), item('b'), { url: 'https://news.example/c', title: 'No tag here' }]);
    await count([item('b')]);
    expect(store.docs.size).toBe(2);
    for (const [container, doc] of store.createDoc.mock.calls) {
      expect(container).toBe(RECORDS);
      expect(doc.ownerId).toBe(OWNER);
    }
  });

  it('ends at the first write that fails, for the ingest to log', async () => {
    const createDoc = vi.fn(async () => {
      throw Object.assign(new Error('busy'), { code: 429 });
    });
    const { count } = counter({ createDoc });
    await expect(count([item('a'), item('b')])).rejects.toMatchObject({ code: 429 });
    expect(createDoc).toHaveBeenCalledTimes(1);
  });

  it('starts no write once the run was stopped or the count has taken too long', async () => {
    const stopped = counter();
    await stopped.count([item('a')], { signal: AbortSignal.abort() });
    expect(stopped.store.docs.size).toBe(0);
    const clock = [0, 0, COUNT_FOR_MS + 1];
    const slow = counter({ now: () => new Date(NOW.getTime() + clock.shift()) });
    await slow.count([item('a'), item('b'), item('c')]);
    expect(slow.store.docs.size).toBe(1);
  });

  it('refuses to be made without an owner', () => {
    expect(() => createNewsCounter({ createDoc: vi.fn(), ownerId: '' })).toThrow('not configured');
  });
});

describe('when a rule would have been met', () => {
  const link = (days, site, more = {}) => ({ at: at(days), topics: ['gardening'], address: `https://${site}/${days}`, site, ...more });
  const idea = (iso) => ({ at: Date.parse(iso), topics: ['gardening'] });
  const rules = (given) => wouldBeTags({ links: [], ideas: [], ...given });

  it('is the moment the completing item lands, whatever order they are given in', () => {
    const enough = (items) => items.length >= 2;
    expect(firstMet([{ at: at(1) }, { at: at(3) }, { at: at(2) }], 5, enough)).toBe(at(2));
    expect(firstMet([{ at: at(1) }], 5, enough)).toBeNull();
    expect(firstMet([], 5, enough)).toBeNull();
  });

  it('counts an item exactly as old as the window, and not one a moment older', () => {
    const links = (first) => [first, link(5, 'b.example'), link(4, 'a.example'), link(0, 'a.example')];
    expect(rules({ links: links(link(21, 'a.example')) })).toEqual([
      { topic: 'gardening', rule: 'saved-links', metAt: NOW.toISOString() },
    ]);
    expect(rules({ links: links({ ...link(21, 'a.example'), at: at(21, -1) }) })).toEqual([]);
  });

  it('needs four different links from two sites', () => {
    const three = [link(3, 'a.example'), link(2, 'b.example'), link(1, 'a.example')];
    expect(rules({ links: three })).toEqual([]);
    expect(rules({ links: [...three, { ...link(0, 'a.example'), address: 'https://a.example/3' }] })).toEqual([]);
    expect(rules({ links: [4, 3, 2, 1].map((days) => link(days, 'a.example')) })).toEqual([]);
    expect(rules({ links: [...three, link(0, 'a.example', { topics: ['beekeeping'] })] })).toEqual([]);
    expect(rules({ links: [...three, link(0, 'a.example')] })).toHaveLength(1);
  });

  it('needs an idea on three different days of the owner\'s own clock within 14 days', () => {
    // 03:00 UTC is still the evening before in the owner's time zone.
    const evening = [idea('2026-12-10T15:00:00Z'), idea('2026-12-11T03:00:00Z')];
    expect(rules({ ideas: [...evening, idea('2026-12-12T15:00:00Z')] })).toEqual([]);
    expect(rules({ ideas: [...evening, idea('2026-12-12T15:00:00Z'), idea('2026-12-24T15:00:00Z')] })).toEqual([
      { topic: 'gardening', rule: 'own-ideas', metAt: '2026-12-24T15:00:00.000Z' },
    ]);
    // The two on the tenth are a second too old for this one.
    expect(rules({ ideas: [...evening, idea('2026-12-12T15:00:00Z'), idea('2026-12-25T03:00:01Z')] })).toEqual([]);
  });

  it('lists the latest first', () => {
    const early = [4, 3, 2, 1].map((days) => link(days + 40, days % 2 ? 'a.example' : 'b.example', { topics: ['beekeeping'] }));
    const late = [4, 3, 2, 1].map((days) => link(days, days % 2 ? 'a.example' : 'b.example'));
    expect(rules({ links: [...early, ...late] }).map(({ topic }) => topic)).toEqual(['gardening', 'beekeeping']);
  });
});
