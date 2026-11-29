/**
 * The rail's drill-down, as a state machine: every Blade, then one Blade's
 * Pages, with the Tabs sidebar beside them, and Back stepping out one level
 * at a time.
 */
import { describe, expect, it } from 'vitest';
import { initialRailView, railViewReducer } from './railView';

const step = (state, ...actions) => actions.reduce(railViewReducer, state);

describe('the rail on arrival', () => {
  it('shows every Blade on the Dashboard, which has nothing to drill into', () => {
    expect(initialRailView({ bladeId: 'home', hasTabs: false })).toEqual({
      view: 'blades',
      bladeId: 'home',
      tabsOpen: false,
    });
  });

  it("pins a Page's Blade and opens its Tabs", () => {
    expect(initialRailView({ bladeId: 'platform', hasTabs: true })).toEqual({
      view: 'pages',
      bladeId: 'platform',
      tabsOpen: true,
    });
  });

  it('shows every Blade for a route the registry does not name', () => {
    expect(initialRailView({ bladeId: null, hasTabs: false })).toEqual({
      view: 'blades',
      bladeId: null,
      tabsOpen: false,
    });
    expect(initialRailView()).toEqual({ view: 'blades', bladeId: null, tabsOpen: false });
  });
});

describe('choosing a Blade', () => {
  it('pins it and lists its Pages, without touching the Tabs of the Page on screen', () => {
    const start = initialRailView({ bladeId: 'platform', hasTabs: true });
    expect(railViewReducer(start, { type: 'selectBlade', bladeId: 'pipeline' })).toEqual({
      view: 'pages',
      bladeId: 'pipeline',
      tabsOpen: true,
    });
  });
});

describe('Back', () => {
  it('closes the Tabs first, then returns to every Blade, then does nothing', () => {
    const start = initialRailView({ bladeId: 'platform', hasTabs: true });

    const once = railViewReducer(start, { type: 'back' });
    expect(once).toEqual({ view: 'pages', bladeId: 'platform', tabsOpen: false });

    const twice = railViewReducer(once, { type: 'back' });
    expect(twice).toEqual({ view: 'blades', bladeId: 'platform', tabsOpen: false });

    // Nowhere further out: the same object, so nothing re-renders.
    expect(railViewReducer(twice, { type: 'back' })).toBe(twice);
  });

  it('goes straight to every Blade from a Page without Tabs', () => {
    const start = initialRailView({ bladeId: 'pipeline', hasTabs: false });
    expect(railViewReducer(start, { type: 'back' })).toEqual({
      view: 'blades',
      bladeId: 'pipeline',
      tabsOpen: false,
    });
  });
});

describe('a change of address', () => {
  it('pins the new Page’s Blade and reopens Tabs that Back had closed', () => {
    const closed = step(initialRailView({ bladeId: 'platform', hasTabs: true }), { type: 'back' });
    expect(
      railViewReducer(closed, { type: 'routeChanged', bladeId: 'spotlight', hasTabs: true })
    ).toEqual({ view: 'pages', bladeId: 'spotlight', tabsOpen: true });
  });

  it('follows the address even when another Blade was being browsed', () => {
    const browsing = step(initialRailView({ bladeId: 'platform', hasTabs: false }), {
      type: 'selectBlade',
      bladeId: 'amplify',
    });
    expect(
      railViewReducer(browsing, { type: 'routeChanged', bladeId: 'pipeline', hasTabs: false })
    ).toEqual({ view: 'pages', bladeId: 'pipeline', tabsOpen: false });
  });

  it('returns to every Blade on the Dashboard', () => {
    const start = initialRailView({ bladeId: 'pipeline', hasTabs: false });
    expect(
      railViewReducer(start, { type: 'routeChanged', bladeId: 'home', hasTabs: false })
    ).toEqual({ view: 'blades', bladeId: 'home', tabsOpen: false });
  });

  it('leaves the rail where it is for a route off the registry, and shows no Tabs', () => {
    const start = initialRailView({ bladeId: 'platform', hasTabs: true });
    expect(railViewReducer(start, { type: 'routeChanged', bladeId: null, hasTabs: false })).toEqual(
      { view: 'pages', bladeId: 'platform', tabsOpen: false }
    );
  });
});

it('ignores an action it does not know', () => {
  const start = initialRailView({ bladeId: 'platform', hasTabs: true });
  expect(railViewReducer(start, { type: 'nope' })).toBe(start);
});
