/**
 * The colours an admin chart is drawn with.
 *
 * A chart is drawn as SVG, which takes a colour as a value, not a class.
 * These read the theme tokens, so a chart is grey and follows the theme. A
 * chart with more than one series tells them apart by drawing (solid and
 * dashed, filled and outlined), not by colour: see "A chart with two series"
 * in docs/standards/admin-design-system.md.
 */
export const CHART_INK = 'hsl(var(--foreground))';
export const CHART_GREY = 'hsl(var(--muted-foreground))';
// In rem, so a chart's words follow the portal's size (`html[data-admin]` in index.css).
const CHART_TEXT = '0.75rem';
export const CHART_TICK = Object.freeze({ fontSize: CHART_TEXT, fill: CHART_GREY });

/**
 * The box that appears when the pointer is over a chart. The chart library's
 * own box is white in both themes, and it writes each row in that series'
 * colour, so pass this as `contentStyle` and `CHART_TOOLTIP_ITEM` as
 * `itemStyle`: an ink series would otherwise be pale text on a white
 * box in the dark theme.
 */
export const CHART_TOOLTIP = Object.freeze({
  fontSize: CHART_TEXT,
  backgroundColor: 'hsl(var(--popover))',
  borderColor: 'hsl(var(--border))',
  color: 'hsl(var(--popover-foreground))',
});
export const CHART_TOOLTIP_ITEM = Object.freeze({ color: CHART_TOOLTIP.color });
