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
