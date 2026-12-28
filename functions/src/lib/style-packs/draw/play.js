/**
 * play.js — draws a drawing. In a pack a drawing is a list of steps, each the
 * name of a brush stroke and its shape; the brush (look.js) gives it the
 * pack's colors and line. Steps are data that check.js has read, so nothing
 * from a pack is ever run.
 */

/**
 * @param {object[]} steps
 * @param {Record<string, Function>} brush
 * @param {string} [label] - what stands where a step says `{label}`
 * @returns {string} SVG
 */
export const play = (steps, brush, label = '') =>
  steps
    .map((step) => {
      if (step.op === 'move') return `<g transform="translate(${step.x} ${step.y}) rotate(${step.turn})">${play(step.steps, brush, label)}</g>`;
      if (step.text === undefined) return brush[step.op](step.d, step.width ?? undefined);
      const { op, text, ...at } = step;
      return brush[op](text === '{label}' ? label : text, at);
    })
    .join('');
