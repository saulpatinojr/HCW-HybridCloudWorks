import { describe, expect, it } from 'vitest';
import { MAX_SUBJECTS, OTHER, linkLabel, subjectsOf } from './subjects';
import { PALETTES } from './mapPreferences';
const item = (id, ...tags) => ({ id, tags });
describe('the subjects on the map', () => {
  it('puts every item in one subject, the widest tag first', () => {
    const { list, of } = subjectsOf([
      item('a', 'docker'),
      item('b', 'docker'),
      item('c', 'docker'),
      item('d', 'ci'),
      item('e', 'ci', 'docker'),
      item('f', 'ci'),
      item('g', 'alone'),
      { id: 'h' },
    ]);
    expect(list.map((s) => [s.label, s.count])).toEqual([
      ['docker', 4],
      ['ci', 2],
      ['Other', 2],
    ]);
    expect(of.get('a')).toBe('tag:docker');
    expect(of.get('g')).toBe(OTHER);
    expect(of.get('h')).toBe(OTHER);
  });
  it('names no more subjects than there are colours, and keeps a tag called other apart', () => {
    const many = Array.from({ length: 20 }, (_, i) => item(`n${i}`, `tag-${i >> 1}`));
    expect(subjectsOf(many).list).toHaveLength(MAX_SUBJECTS + 1);
    for (const palette of Object.values(PALETTES))
      expect(palette.subjects).toHaveLength(MAX_SUBJECTS);
    const { list, of } = subjectsOf([item('a', 'other'), item('b', 'other'), item('c')]);
    expect(new Set(list.map((s) => s.key)).size).toBe(2);
    expect(of.get('a')).not.toBe(of.get('c'));
  });
  it('says what a link is, naming the tag behind a suggestion', () => {
    const byId = new Map([item('a', 'ci', 'docker'), item('b', 'docker')].map((n) => [n.id, n]));
    const edge = { from: 'a', to: 'b' };
    expect(linkLabel({ ...edge, kind: 'explicit' }, byId)).toBe('links to');
    expect(linkLabel({ ...edge, kind: 'membership' }, byId)).toBe('part of');
    expect(linkLabel({ ...edge, kind: 'suggested' }, byId)).toBe('#docker');
  });
});
