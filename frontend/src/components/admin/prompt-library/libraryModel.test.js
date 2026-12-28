import { describe, expect, it } from 'vitest';
import { jobRows, matches, setRows, writingPrompt } from './libraryModel';

const set = (fields) => ({ name: 'A set', prompts: [], version: 1, ...fields });

describe('what the Prompt Library shows', () => {
  it('finds a row when every word is somewhere in it', () => {
    expect(matches('', ['Cover'])).toBe(true);
    expect(matches('  azure COVER ', ['Cover', undefined, 'for Azure posts'])).toBe(true);
    expect(matches('azure podcast', ['Cover', 'for Azure posts'])).toBe(false);
  });

  it('lists the sets in use, and a style pack only once', () => {
    const rows = setRows({
      sets: [
        set({ name: 'Used', purpose: 'Covers', primaryPrompt: ' A cloud. ', prompts: [{}, {}] }),
        set({ name: 'Old', archivedAt: '2026-10-01' }),
        set({ name: 'A pack', layout: 'style-pack' }),
      ],
    });
    expect(rows).toEqual([
      { name: 'Used', use: 'Covers', prompt: 'A cloud.', variations: 2, version: 1 },
    ]);
    expect(setRows(null)).toEqual([]);
  });

  it('puts the rules that are on under the writing prompt', () => {
    const prompts = {
      masterPrompt: 'Write plainly.',
      styleRules: { noEmDash: true, noHyphenTells: false, custom: ['Short titles.'] },
      extraBannedPhrases: ['game changer', 'deep dive'],
    };
    expect(writingPrompt(prompts)).toBe(
      'Write plainly.\n\nRules:\n- No long dashes.\n- Short titles.\n- Never write: game changer, deep dive.'
    );
    expect(writingPrompt({ masterPrompt: 'Write plainly.' })).toBe('Write plainly.');
  });

  it('lists the jobs from A to Z', () => {
    const rows = jobRows({ b: { label: 'Voice' }, a: { label: 'Alt text' } });
    expect(rows.map(({ id }) => id)).toEqual(['a', 'b']);
    expect(jobRows(undefined)).toEqual([]);
  });
});
