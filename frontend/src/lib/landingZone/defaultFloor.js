/**
 * The monthly cost floor the Landing Zone Builder shows when it opens, in
 * whole US dollars, as a plain number in a file with no imports.
 *
 * The homepage card shows this figure. Working it out there would make the
 * homepage download the Builder's whole cost and component logic for one
 * number, so the number is written here and defaultFloor.test.js fails
 * the moment it stops equalling what the Builder itself works out
 * (`estimateMonthlyBaseline()` in presets.js). Change the Builder's costs
 * and that test names the new figure to write here.
 */
export const DEFAULT_BUILD_FLOOR_USD = 1151;

/**
 * The same figure by part, for the home page's drawing of the default build:
 * take a part out there and its cost goes with it. `spoke` is for each
 * network joined to the hub. defaultFloor.test.js holds these to the
 * Builder's own prices.
 */
export const DEFAULT_BUILD_PARTS_USD = Object.freeze({
  management: 35,
  hub: 140,
  dns: 28,
  firewall: 912,
  spoke: 12,
});
