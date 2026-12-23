import { describe, expect, it } from 'vitest';
import { graphLabels, labelLines, labelText } from './graphLabels';
const nodes = [
  { id: 'a', title: 'Docker delivery', type: 'note', x: 150, y: 180, r: 14 },
  { id: 'b', title: 'Pipeline research', type: 'reference', x: 210, y: 180, r: 14 },
  { id: 'c', title: 'Unrelated research', type: 'reference', x: 400, y: 290, r: 14 },
];
const neighbors = new Map([
  ['a', new Set(['b'])],
  ['b', new Set(['a'])],
  ['c', new Set()],
]);
describe('graph label readability', () => {
  it('breaks a title over at most two lines and cuts a longer one cleanly', () => {
    expect(labelLines('State Recovery Practice')).toEqual(['State Recovery', 'Practice']);
    expect(labelLines('Terraform')).toEqual(['Terraform']);
    expect(labelLines('Publishing to Docker Hub without a token, and why it matters')).toEqual([
      'Publishing to Docker',
      'Hub without a token…',
    ]);
    expect(labelLines('Supercalifragilisticexpialidocious')).toEqual(['Supercalifragilisticex…']);
  });
  it('prefers the short heading and leaves the title alone', () => {
    const item = { title: 'A long title', properties: { heading: 'Recovery Practice' } };
    expect(labelText(item)).toBe('Recovery Practice');
    expect(labelText({ title: 'A long title of many words' })).toBe('A long title of many words');
  });
  it('never writes one title over another, and finds room for more when zoomed in', () => {
    const options = { focusId: null, neighbors, showAll: true };
    const far = graphLabels(nodes, options);
    const near = graphLabels(nodes, { ...options, scale: 3 });
    expect(far.size).toBeLessThan(near.size);
    expect(near.size).toBe(3);
    const boxes = [...far.values()].map((label) => label.box);
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1))
        expect(a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top).toBe(
          false
        );
  });
  it('leaves out a title that would cover something already written', () => {
    const options = { focusId: null, neighbors, showAll: true, scale: 3 };
    const { box } = graphLabels(nodes, options).get('c');
    expect(graphLabels(nodes, { ...options, taken: [box] }).has('c')).toBe(false);
  });
  it('names only the selected item and its neighbours, even with labels off', () => {
    const labels = graphLabels(nodes, { focusId: 'a', neighbors, showAll: false, scale: 3 });
    expect([...labels.keys()].sort()).toEqual(['a', 'b']);
    expect(graphLabels(nodes, { focusId: null, neighbors, showAll: false }).size).toBe(0);
  });
});
