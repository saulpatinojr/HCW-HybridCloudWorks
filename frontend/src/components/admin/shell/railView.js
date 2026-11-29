/**
 * What the admin rail is showing: a small state machine, kept apart from the
 * components so it can be tested without drawing anything.
 *
 * The owner's words: a Blade is a group of Pages, a Page is one screen, a Tab
 * is a section inside a Page. The rail drills down through them:
 *
 *   blades  every Blade
 *   pages   one Blade pinned at the top, its Pages beneath it
 *   (tabs)  the second sidebar, open beside the rail, listing a Page's Tabs
 *
 * Back steps out one level at a time: first it closes the Tabs sidebar, then
 * it returns the rail to every Blade. The Tabs sidebar has a Back of its own,
 * which closes that sidebar only. Back never changes the address; the
 * Page on screen stays where it is.
 *
 * State:
 *   view          'blades' or 'pages'
 *   bladeId       the Blade the rail is showing the Pages of
 *   routeBladeId  the Blade of the Page on screen (null off the registry)
 *   tabsOpen      whether the Tabs sidebar is open
 */

/** The rail's first state for the Page a visit lands on. */
export function initialRailView({ bladeId = null, hasTabs = false, drillable = true } = {}) {
  return railViewReducer(
    { view: 'blades', bladeId: null, routeBladeId: null, tabsOpen: false },
    { type: 'routeChanged', bladeId, hasTabs, drillable }
  );
}

/** A Blade was chosen on the rail: pin it and show its Pages. */
function selectBlade(state, action) {
  return { ...state, view: 'pages', bladeId: action.bladeId };
}

/**
 * One level out. The Tabs close first, but only when the rail is showing the
 * Blade of the Page on screen: while another Blade is being browsed, the Tabs
 * belong to a Page in a different column, and Back means "back to every
 * Blade". At every Blade there is nowhere further to go.
 */
function back(state) {
  if (state.view !== 'pages') return state;
  const closesTabs = state.tabsOpen && state.bladeId === state.routeBladeId;
  return closesTabs ? { ...state, tabsOpen: false } : { ...state, view: 'blades' };
}

/**
 * The Tabs sidebar's own Back: it closes that sidebar and nothing else,
 * whatever the rail is showing. On a Blade with one Page the rail shows every
 * Blade and has no Back of its own, so this is the only way to close it.
 */
function closeTabs(state) {
  return state.tabsOpen ? { ...state, tabsOpen: false } : state;
}

/**
 * The link of the Page already on screen was chosen again: the address does
 * not change, so this is what brings back Tabs that Back had closed.
 */
function openTabs(state) {
  return state.tabsOpen ? state : { ...state, tabsOpen: true };
}

/**
 * The address changed. A Blade with one Page the role can open (Home's
 * Dashboard; Platform for a viewer) has nothing to drill into, so the rail
 * shows every Blade; any other Page pins its Blade. A route off the registry,
 * or a Page the role cannot open, leaves the rail as it is.
 */
function routeChanged(state, action) {
  const tabsOpen = Boolean(action.hasTabs);
  const routeBladeId = action.bladeId ?? null;
  if (!routeBladeId) return { ...state, routeBladeId, tabsOpen };
  const view = action.drillable === false ? 'blades' : 'pages';
  return { view, bladeId: routeBladeId, routeBladeId, tabsOpen };
}

const HANDLERS = Object.freeze({ selectBlade, back, closeTabs, openTabs, routeChanged });

/**
 * @param {{ view: 'blades' | 'pages', bladeId: string | null, routeBladeId: string | null, tabsOpen: boolean }} state
 * @param {{ type: 'selectBlade', bladeId: string }
 *   | { type: 'back' }
 *   | { type: 'closeTabs' }
 *   | { type: 'openTabs' }
 *   | { type: 'routeChanged', bladeId: string | null, hasTabs: boolean, drillable?: boolean }} action
 * @returns the next state, or the same object for an action it does not know
 */
export function railViewReducer(state, action) {
  // Own entries only: an action named `constructor` must not reach Object.prototype.
  const handle = Object.hasOwn(HANDLERS, action.type) ? HANDLERS[action.type] : null;
  return handle ? handle(state, action) : state;
}
