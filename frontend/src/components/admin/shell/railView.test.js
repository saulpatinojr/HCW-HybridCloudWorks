/**
 * The rail's drill-down, as a state machine: every Blade, then one Blade's
 * Pages, with the Tabs sidebar beside them, and Back stepping out one level
 * at a time.
 */
import { describe, expect, it } from 'vitest';
import { initialRailView, railViewReducer } from './railView';

const step = (state, ...actions) => actions.reduce(railViewReducer, state);

describe('the rail on arrival', () => {
  it('shows every Blade for a Blade with one Page, which has nothing to drill into', () => {
    expect(initialRailView({ bladeId: 'home', hasTabs: false, drillable: false })).toEqual({
      view: 'blades',
      bladeId: 'home',
      tabsOpen: false,
    });
  });

  it('still opens the Tabs of that one Page', () => {
    // A viewer's Platform is Health alone: no drill-down, but Health has Tabs.
    expect(initialRailView({ bladeId: 'platform', hasTabs: true, drillable: false })).toEqual({
      view: 'blades',
      bladeId: 'platform',
      tabsOpen: true,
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
    const none = { view: 'blades', bladeId: null, tabsOpen: false };
    expect(initialRailView({ bladeId: null, hasTabs: false })).toEqual(none);
    expect(initialRailView()).toEqual(none);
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
    expect(once).toMatchObject({ view: 'pages', bladeId: 'platform', tabsOpen: false });

    const twice = railViewReducer(once, { type: 'back' });
    expect(twice).toMatchObject({ view: 'blades', bladeId: 'platform', tabsOpen: false });

    // Nowhere further out: the same object, so nothing re-renders.
    expect(railViewReducer(twice, { type: 'back' })).toBe(twice);
  });

  it('goes straight to every Blade from a Page without Tabs', () => {
    const start = initialRailView({ bladeId: 'pipeline', hasTabs: false });
    expect(railViewReducer(start, { type: 'back' })).toMatchObject({
      view: 'blades',
      bladeId: 'pipeline',
      tabsOpen: false,
    });
  });

  it('closes the Tabs first even while another Blade is being browsed, so they are never stranded', () => {
    // The Tabs belong to a Page of Platform; the rail is showing Pipeline.
    // Same order as always: this press closes the Tabs, the next returns to
    // every Blade. Going straight to every Blade would leave the Tabs open
    // with no Back on the rail to close them.
    const browsing = step(initialRailView({ bladeId: 'platform', hasTabs: true }), {
      type: 'selectBlade',
      bladeId: 'pipeline',
    });
    const once = railViewReducer(browsing, { type: 'back' });
    expect(once).toEqual({ view: 'pages', bladeId: 'pipeline', tabsOpen: false });
    expect(railViewReducer(once, { type: 'back' })).toEqual({
      view: 'blades',
      bladeId: 'pipeline',
      tabsOpen: false,
    });
  });

  it('closes the Tabs from every Blade too, on a Blade with one Page', () => {
    const single = initialRailView({ bladeId: 'platform', hasTabs: true, drillable: false });
    expect(railViewReducer(single, { type: 'back' })).toEqual({
      view: 'blades',
      bladeId: 'platform',
      tabsOpen: false,
    });
  });
});

describe('the Tabs sidebar’s own Back', () => {
  it('closes the Tabs and leaves the rail as it is', () => {
    const start = initialRailView({ bladeId: 'platform', hasTabs: true });
    expect(railViewReducer(start, { type: 'closeTabs' })).toEqual({ ...start, tabsOpen: false });
  });

  it('closes them on a Blade with one Page, where the rail shows every Blade and has no Back', () => {
    // A viewer's Platform is Health alone. The rail shows every Blade there
    // and draws no Back, so this is the control that closes them.
    const single = initialRailView({ bladeId: 'platform', hasTabs: true, drillable: false });
    expect(single).toMatchObject({ view: 'blades', tabsOpen: true });
    expect(railViewReducer(single, { type: 'closeTabs' })).toEqual({
      view: 'blades',
      bladeId: 'platform',
      tabsOpen: false,
    });
  });

  it('changes nothing when they are already closed', () => {
    const closed = initialRailView({ bladeId: 'pipeline', hasTabs: false });
    expect(railViewReducer(closed, { type: 'closeTabs' })).toBe(closed);
  });
});

describe('choosing the Page already on screen', () => {
  it('reopens Tabs that Back had closed, since the address does not change', () => {
    const closed = step(initialRailView({ bladeId: 'platform', hasTabs: true }), { type: 'back' });
    expect(closed.tabsOpen).toBe(false);
    expect(railViewReducer(closed, { type: 'openTabs' })).toMatchObject({
      view: 'pages',
      tabsOpen: true,
    });
  });

  it('changes nothing when the Tabs are already open', () => {
    const open = initialRailView({ bladeId: 'platform', hasTabs: true });
    expect(railViewReducer(open, { type: 'openTabs' })).toBe(open);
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

  it('returns to every Blade on a Blade with one Page', () => {
    const start = initialRailView({ bladeId: 'pipeline', hasTabs: false });
    expect(
      railViewReducer(start, {
        type: 'routeChanged',
        bladeId: 'home',
        hasTabs: false,
        drillable: false,
      })
    ).toEqual({ view: 'blades', bladeId: 'home', tabsOpen: false });
  });

  it('leaves the rail where it is for a route off the registry, and shows no Tabs', () => {
    const start = initialRailView({ bladeId: 'platform', hasTabs: true });
    expect(railViewReducer(start, { type: 'routeChanged', bladeId: null, hasTabs: false })).toEqual(
      { view: 'pages', bladeId: 'platform', tabsOpen: false }
    );
  });
});

it('ignores an action it does not know, and one named after an Object.prototype key', () => {
  const start = initialRailView({ bladeId: 'platform', hasTabs: true });
  for (const type of ['nope', 'constructor', 'toString', '__proto__', undefined]) {
    expect(railViewReducer(start, { type })).toBe(start);
  }
});
