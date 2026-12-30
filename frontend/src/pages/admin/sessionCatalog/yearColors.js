/**
 * The colour of the box that shows the year a session was created (#2451,
 * owner decision 2026-12-28). It is the coloured box on the owner's own sheet.
 *
 * The map holds exactly the years the owner has sessions from. When a session
 * from another year appears, the owner decides its colour and it is added here
 * as one line. Until then `yearColor` answers null and the box is grey.
 *
 * The colour says which year, never a state, and the year is always written
 * in the box, so the colour is never the only sign. The words on yellow are
 * dark, so they can be read. The box looks the same in both themes.
 */
export const YEAR_COLORS = Object.freeze({
  2025: Object.freeze({ name: 'red', className: 'border-red-800 bg-red-700 text-red-50' }),
  2026: Object.freeze({ name: 'green', className: 'border-green-900 bg-green-800 text-green-50' }),
  2027: Object.freeze({
    name: 'yellow',
    className: 'border-yellow-600 bg-yellow-300 text-yellow-950',
  }),
});

/** The colour of a year's box, or null for a year with none chosen. */
export const yearColor = (year) =>
  Object.hasOwn(YEAR_COLORS, String(year)) ? YEAR_COLORS[year] : null;
