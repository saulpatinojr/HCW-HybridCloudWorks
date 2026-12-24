/**
 * The Overview's filter (owner request 2026-12-23): each item of the strip at the top shows only
 * its own cards, and Reset shows them all. The choice is `?show=` in the address, so it survives a
 * reload and can be linked. Choosing another tab drops it.
 */
export const SHOW_PARAM = 'show';

export const OVERVIEW_FILTERS = Object.freeze([
  { id: 'runtime', label: 'Runtime config' },
  { id: 'alerts', label: 'Open alerts' },
  { id: 'failures', label: 'Publish failures' },
  { id: 'identity', label: 'Identity' },
  { id: 'labs', label: 'Labs probe' },
]);

/** The filter a `?show=` value names, or null for all. */
export const resolveFilter = (value) =>
  OVERVIEW_FILTERS.find((filter) => filter.id === value) ?? null;
