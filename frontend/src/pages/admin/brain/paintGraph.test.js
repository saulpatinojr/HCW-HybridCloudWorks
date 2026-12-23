import { describe, expect, it } from 'vitest';
import { movingParts, paintGraph } from './paintGraph';

const drawing = (label) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.innerHTML = `
    <g data-from="a" data-to="b"><line data-line=""/><g data-label="${label}"><text>part of</text></g></g>
    <g data-node="a"></g><g data-node="b"></g>`;
  return svg;
};
const bodies = (x) =>
  new Map([
    ['a', { id: 'a', x: 0, y: 0, r: 15, subject: 's' }],
    ['b', { id: 'b', x, y: 0, r: 15, subject: 's' }],
  ]);
const words = (svg) => svg.querySelector('[data-label]').getAttribute('visibility');

describe('painting the map', () => {
  it('hides the words of a link too short to hold them, from the first paint', () => {
    const svg = drawing('active');
    paintGraph(movingParts(svg), bodies(60), 1);
    expect(words(svg)).toBe('hidden');
    paintGraph(movingParts(svg), bodies(200), 1);
    expect(words(svg)).toBe('visible');
  });
  it('shows the words of a plain link only when the map is zoomed in', () => {
    const svg = drawing('near');
    paintGraph(movingParts(svg), bodies(200), 1);
    expect(words(svg)).toBe('hidden');
    paintGraph(movingParts(svg), bodies(200), 1.2);
    expect(words(svg)).toBe('visible');
  });
  it('leaves a node that has not moved alone', () => {
    const svg = drawing('near');
    const parts = movingParts(svg);
    paintGraph(parts, bodies(200));
    const node = svg.querySelector('[data-node="a"]');
    node.setAttribute('transform', 'untouched');
    paintGraph(parts, bodies(240));
    expect(node.getAttribute('transform')).toBe('untouched');
    expect(svg.querySelector('[data-node="b"]').getAttribute('transform')).toBe('translate(240,0)');
  });
});
