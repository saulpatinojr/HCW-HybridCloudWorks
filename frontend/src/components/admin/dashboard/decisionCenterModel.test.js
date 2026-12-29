/** The Decision Center's pure half (#1013, #1014). */
import { describe, expect, it } from 'vitest';
import {
  DECISION_TABS,
  EMPTY_TEXT,
  SOURCE_PAGES,
  itemsForTab,
  kindLabel,
  resolveDecisionTab,
  sourcesForTab,
  oldestLine,
  stageLabel,
  stageVerb,
  waitingLabel,
  waitingTitle,
} from './decisionCenterModel';
// items.js imports nothing, so this runs where only the frontend's packages
// are installed (the frontend CI job). That every source the API reads has a
// list page here is held from the other side: functions/src/lib/decision-center.test.js.
import { CATEGORIES } from '../../../../../functions/src/lib/decision-center/items.js';

const NOW = Date.parse('2026-10-08T12:00:00.000Z');

describe('decisionCenterModel', () => {
  it('has a chip for every category the API sorts into, plus Everything first', () => {
    expect(DECISION_TABS.map((tab) => tab.id)).toEqual(['all', ...CATEGORIES]);
    for (const tab of DECISION_TABS) expect(EMPTY_TEXT, tab.id).toHaveProperty(tab.id);
  });

  it('sends every source to a page inside the admin', () => {
    for (const [id, href] of Object.entries(SOURCE_PAGES)) expect(href, id).toMatch(/^\/admin\//);
  });

  it('resolves only known tabs', () => {
    expect(resolveDecisionTab('pipelines')).toBe('pipelines');
    expect(resolveDecisionTab('constructor')).toBe('all');
    expect(resolveDecisionTab(null)).toBe('all');
  });

  it('filters items and sources by tab, keeping the API’s order', () => {
    const items = [
      { id: 'a', category: 'queues' },
      { id: 'b', category: 'other' },
      { id: 'c', category: 'queues' },
    ];
    expect(itemsForTab(items, 'all')).toBe(items);
    expect(itemsForTab(items, 'queues').map((item) => item.id)).toEqual(['a', 'c']);
    expect(sourcesForTab([{ category: 'other' }], 'queues')).toEqual([]);
  });

  it('says how long something has waited', () => {
    expect(waitingLabel('2026-10-08T11:50:00.000Z', NOW)).toBe('waiting 10 minutes');
    expect(waitingLabel('2026-10-08T07:00:00.000Z', NOW)).toBe('waiting 5 hours');
    expect(waitingLabel('2026-10-05T12:00:00.000Z', NOW)).toBe('waiting 3 days');
    expect(waitingLabel('2026-10-10T12:00:00.000Z', NOW)).toBe('due in 2 days');
    expect(waitingLabel(null, NOW)).toBe('');
    expect(waitingLabel('not a date', NOW)).toBe('');
  });

  it('counts what waits in the heading of Home, a small number in words', () => {
    expect(waitingTitle(0)).toBe('You’re all caught up');
    expect(waitingTitle(1)).toBe('One thing is waiting for you');
    expect(waitingTitle(4)).toBe('Four things are waiting for you');
    expect(waitingTitle(12)).toBe('12 things are waiting for you');
  });

  it('says how long the oldest has waited, passing over what is not due yet', () => {
    const at = (waitingSince) => ({ waitingSince });
    expect(oldestLine([at('2026-10-08T07:00:00.000Z'), at('2026-10-06T12:00:00.000Z')], NOW)).toBe(
      'The oldest came in 2 days ago.'
    );
    expect(oldestLine([at('2026-10-08T11:00:00.000Z')], NOW)).toBe('It came in 1 hour ago.');
    expect(oldestLine([at('2026-10-10T12:00:00.000Z'), at(null)], NOW)).toBe('');
  });

  it('names a row’s button by what it lets you do', () => {
    expect(stageVerb('review')).toBe('Review');
    expect(stageVerb('editor')).toBe('Edit');
    expect(stageVerb('overdue')).toBe('Open');
  });

  it('labels kinds and stages, and words an unknown one rather than hiding it', () => {
    expect(kindLabel('coder_corner')).toBe('Coder Corner');
    expect(kindLabel('brand_new_kind')).toBe('Brand new kind');
    expect(stageLabel('approval')).toBe('Awaiting approval');
    expect(stageLabel('sync failed')).toBe('Sync failed');
    expect(stageLabel(undefined)).toBe('');
  });
});
