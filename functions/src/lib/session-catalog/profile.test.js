/**
 * The profile sheet's rules (#2451; design: docs/architecture/session-profiles.md,
 * sections 1, 3 and 4). Every value here is a placeholder; no real talk,
 * venue or person.
 */
import { describe, expect, it, vi } from 'vitest';
import { PROFILE_CHECKLIST, PROFILE_LIMITS, TRACKER_STATUSES } from './lists.js';
import { SLUG_PATTERN } from './model.js';
import {
  checkTrackerRow,
  countStatuses,
  defaultChecklist,
  resolveBasedOn,
  toProfileView,
  validateProfile,
} from './profile.js';

const NOW = '2026-12-29T10:00:00.000Z';
const opts = { nowIso: NOW, selfId: 'example-session-a', slugPattern: SLUG_PATTERN };
const check = (profile) => validateProfile(profile, opts);

describe('the submission tracker', () => {
  it('a tracker row keeps exactly venue, submittedOn and status', () => {
    const row = checkTrackerRow(
      { venue: 'Example Event', submittedOn: '2026-11-02', status: 'submitted', title: 'x', notes: 'y', __proto: 1 },
      'Row',
      { nowIso: NOW }
    );
    expect(Object.keys(row).sort()).toEqual(['status', 'submittedOn', 'venue']);
    expect(row).toEqual({ venue: 'Example Event', submittedOn: '2026-11-02', status: 'submitted' });
  });

  it('keeps every row with only its three keys, in the order given', () => {
    const { tracker } = check({
      tracker: [
        { venue: 'Example Event B', status: 'planned', extra: true },
        { venue: 'Example Event A', submittedOn: '2026-10-01', status: 'approved', sessionTitle: 'x' },
      ],
    });
    expect(tracker).toEqual([
      { venue: 'Example Event B', submittedOn: '', status: 'planned' },
      { venue: 'Example Event A', submittedOn: '2026-10-01', status: 'approved' },
    ]);
    for (const row of tracker) expect(Object.keys(row)).toHaveLength(3);
  });

  it('accepts each of the four statuses', () => {
    expect(TRACKER_STATUSES).toEqual(['planned', 'submitted', 'approved', 'not_approved']);
    for (const status of TRACKER_STATUSES) {
      expect(checkTrackerRow({ venue: 'Example Event', submittedOn: '2026-12-01', status }, 'Row', { nowIso: NOW }).status).toBe(status);
    }
  });

  it.each([
    ['no venue', { venue: '', status: 'planned' }],
    ['a status not in the list', { venue: 'Example Event', status: 'pending' }],
    ['a submitted row with no date', { venue: 'Example Event', status: 'submitted' }],
    ['an approved row with no date', { venue: 'Example Event', status: 'approved' }],
    ['a date that is not a day', { venue: 'Example Event', submittedOn: '2026-02-30', status: 'submitted' }],
    ['a date in the wrong shape', { venue: 'Example Event', submittedOn: '12/01/2026', status: 'submitted' }],
    ['a date more than a day ahead', { venue: 'Example Event', submittedOn: '2026-12-31', status: 'submitted' }],
    ['a venue longer than its limit', { venue: 'x'.repeat(PROFILE_LIMITS.venueChars + 1), status: 'planned' }],
    ['a row that is not a set of fields', 'Example Event'],
  ])('refuses %s', (_, row) => {
    expect(() => check({ tracker: [row] })).toThrow();
  });

  it('lets a planned row have no date, and a date of tomorrow', () => {
    expect(() => check({ tracker: [{ venue: 'Example Event', status: 'planned' }] })).not.toThrow();
    expect(() => check({ tracker: [{ venue: 'Example Event', submittedOn: '2026-12-30', status: 'submitted' }] })).not.toThrow();
  });

  it('refuses more rows than the limit', () => {
    const rows = Array.from({ length: PROFILE_LIMITS.trackerRows + 1 }, () => ({ venue: 'Example Event', status: 'planned' }));
    expect(() => check({ tracker: rows })).toThrow(/more than/);
  });

  it('counts the statuses, every one present', () => {
    expect(countStatuses(['approved', 'planned', 'approved', 'bogus'])).toEqual({
      planned: 1,
      submitted: 0,
      approved: 2,
      not_approved: 0,
    });
    expect(countStatuses(undefined)).toEqual({ planned: 0, submitted: 0, approved: 0, not_approved: 0 });
  });
});

describe('year, sheet version and checklist', () => {
  it('takes a year from 2000 to next year, or none', () => {
    expect(check({ yearCreated: 2025 }).yearCreated).toBe(2025);
    expect(check({ yearCreated: '2027' }).yearCreated).toBe(2027);
    expect(check({}).yearCreated).toBeNull();
    for (const bad of [1999, 2028, 2026.5, true, 'abc', [2026]]) expect(() => check({ yearCreated: bad })).toThrow();
  });

  it('takes a sheet version such as 1.0 or 2.1, never the save counter', () => {
    expect(check({ sheetVersion: '2.0' }).sheetVersion).toBe('2.0');
    expect(check({}).sheetVersion).toBe('');
    for (const bad of ['2', 'v2.0', '2.0.1', '123.0', 2]) expect(() => check({ sheetVersion: bad })).toThrow();
  });

  it('starts with the default checklist, none ticked', () => {
    expect(check({}).checklist).toEqual(defaultChecklist());
    expect(defaultChecklist()).toHaveLength(PROFILE_CHECKLIST.length);
    expect(defaultChecklist().every((item) => item.done === false)).toBe(true);
  });

  it('keeps a default item under its own label, and takes items of the owner\'s own', () => {
    const { checklist } = check({
      checklist: [
        { key: 'demo-tested', label: 'Something else', done: true },
        { key: 'own-placeholder-step', label: 'A placeholder step', done: false },
      ],
    });
    expect(checklist).toEqual([
      { key: 'demo-tested', label: 'Demo tested end to end', done: true },
      { key: 'own-placeholder-step', label: 'A placeholder step', done: false },
    ]);
    expect(check({ checklist: [] }).checklist).toEqual([]);
  });

  it.each([
    ['an unknown key', [{ key: 'made-up', label: 'x' }]],
    ['an own item with no label', [{ key: 'own-x', label: '' }]],
    ['the same item twice', [{ key: 'demo-tested' }, { key: 'demo-tested' }]],
    ['a tick that is not true or false', [{ key: 'demo-tested', done: 'yes' }]],
  ])('refuses a checklist with %s', (_, checklist) => {
    expect(() => check({ checklist })).toThrow();
  });

  it('never reads the sheet file from a request', () => {
    const out = check({ sheetFile: { blobPath: 'session-catalog/other/x.pdf' } });
    expect(out).not.toHaveProperty('sheetFile');
  });
});

describe('Based on', () => {
  const entries = {
    'example-session-b': { id: 'example-session-b', title: 'Example Session B', profile: { basedOn: { catalogId: 'example-session-c' } } },
    'example-session-c': { id: 'example-session-c', title: 'Example Session C' },
  };
  const readEntry = vi.fn(async (id) => entries[id] ?? null);

  it('reads only the catalog id from the request, and refuses the entry itself', () => {
    expect(check({ basedOn: { catalogId: 'example-session-b', titleWhenLinked: 'forged' } }).basedOnId).toBe('example-session-b');
    expect(() => check({ basedOn: { catalogId: 'example-session-a' } })).toThrow(/itself/);
    expect(() => check({ basedOn: { catalogId: 'Not A Slug' } })).toThrow();
  });

  it('makes a new link with the earlier entry\'s title as it is now', async () => {
    const link = await resolveBasedOn({ basedOnId: 'example-session-c', current: null, selfId: 'example-session-a', readEntry, nowIso: NOW });
    expect(link).toEqual({ catalogId: 'example-session-c', titleWhenLinked: 'Example Session C', linkedAt: NOW });
  });

  it('refuses a new link to an entry that is not in the catalog', async () => {
    await expect(
      resolveBasedOn({ basedOnId: 'example-missing', current: null, selfId: 'example-session-a', readEntry, nowIso: NOW })
    ).rejects.toThrow(/in the catalog/);
  });

  it('keeps an existing link as it was, even when the earlier entry was deleted', async () => {
    const kept = { catalogId: 'example-missing', titleWhenLinked: 'Example Old Session', linkedAt: '2026-01-01T00:00:00.000Z' };
    const link = await resolveBasedOn({ basedOnId: 'example-missing', current: kept, selfId: 'example-session-a', readEntry, nowIso: NOW });
    expect(link).toBe(kept);
  });

  it('refuses a link that would go round in a circle', async () => {
    const circle = {
      'example-session-b': { id: 'example-session-b', title: 'B', profile: { basedOn: { catalogId: 'example-session-c' } } },
      'example-session-c': { id: 'example-session-c', title: 'C', profile: { basedOn: { catalogId: 'example-session-a' } } },
    };
    await expect(
      resolveBasedOn({ basedOnId: 'example-session-b', current: null, selfId: 'example-session-a', readEntry: async (id) => circle[id] ?? null, nowIso: NOW })
    ).rejects.toThrow(/circle/);
  });

  it('stops following a chain after the step limit', async () => {
    const chain = async (id) => ({ id, title: id, profile: { basedOn: { catalogId: `${id}-x` } } });
    await expect(
      resolveBasedOn({ basedOnId: 'example-b', current: null, selfId: 'example-session-a', readEntry: chain, nowIso: NOW })
    ).rejects.toThrow(/longer than/);
  });

  it('is nothing when nothing is named', async () => {
    expect(check({ basedOn: null }).basedOnId).toBeNull();
    expect(await resolveBasedOn({ basedOnId: null, current: null, selfId: 'x', readEntry, nowIso: NOW })).toBeNull();
  });
});

describe('the profile as the page reads it', () => {
  it('never carries where the sheet is stored', () => {
    const view = toProfileView({
      yearCreated: 2026,
      sheetVersion: '1.0',
      basedOn: null,
      checklist: [],
      tracker: [],
      sheetFile: { name: 'example.pdf', bytes: 1234, sha256: 'abc', blobPath: 'session-catalog/example-session-a/x.pdf', addedAt: NOW },
    });
    expect(view.sheet).toEqual({ name: 'example.pdf', bytes: 1234, addedAt: NOW });
    expect(JSON.stringify(view)).not.toContain('session-catalog/');
    expect(JSON.stringify(view)).not.toContain('sha256');
  });
});
