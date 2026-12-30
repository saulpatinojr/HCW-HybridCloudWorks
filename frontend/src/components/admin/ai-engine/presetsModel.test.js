/** The words the Presets tab puts on the server's answers (presetsModel.js). */
import { describe, it, expect } from 'vitest';
import {
  canStore,
  changeSummary,
  historyWords,
  previewGroups,
  removesSummary,
  removesWords,
  rowNote,
  whenWords,
} from './presetsModel';
import { chainInWords as stepsInWords } from './providerLabels';

const PROVIDERS = [
  { id: 'anthropic', name: 'Claude' },
  { id: 'foundry', name: 'Microsoft Foundry' },
];

describe('presetsModel', () => {
  it('says a chain in words, with the provider’s own default when no model is named', () => {
    expect(
      stepsInWords(
        [
          { provider: 'anthropic', model: 'm1' },
          { provider: 'foundry', model: null },
        ],
        PROVIDERS
      )
    ).toBe('Claude (m1), then Microsoft Foundry');
    expect(stepsInWords([{ provider: 'elevenlabs', model: 'v' }], PROVIDERS)).toBe(
      'ElevenLabs (v)'
    );
    expect(stepsInWords([], PROVIDERS)).toBe('No provider');
  });

  it('says why a task is left alone, or which lock holds it', () => {
    expect(rowNote({ kept: { code: 'one-provider' } })).toMatch(/one provider/);
    expect(rowNote({ kept: { code: 'locked', only: ['anthropic', 'foundry'] } }, PROVIDERS)).toBe(
      'Locked to Claude or Microsoft Foundry, so it keeps its own order.'
    );
    expect(rowNote({ kept: { code: 'media' } })).toMatch(/Priority list/);
    expect(rowNote({ kept: { code: 'planned' } })).toBe('Not connected yet.');
    expect(rowNote({ kept: { code: 'a-code-added-later' } })).toBe('Left as it is.');
    expect(rowNote({ turnedAway: [{ provider: 'foundry', why: 'x' }] }, PROVIDERS)).toBe(
      'A lock keeps this task off Microsoft Foundry.'
    );
    expect(rowNote({ changed: false, only: ['anthropic'] }, PROVIDERS)).toBe('Locked to Claude.');
    expect(rowNote({ changed: true, only: null })).toBe('');
  });

  it('puts the rows under the page’s headings, a group this build does not know under Other tasks', () => {
    const groups = previewGroups([
      { task: 'telegram', group: 'own-tools' },
      { task: 'forgeDrafting', group: 'writing' },
      { task: 'new', group: 'a-group-added-later' },
      { task: 'newer', group: null },
    ]);
    expect(groups.map((g) => [g.label, g.rows.map((r) => r.task)])).toEqual([
      ['Writing', ['forgeDrafting']],
      ['Your own tools', ['telegram']],
      ['Other tasks', ['newer']],
    ]);
  });

  it('says what replaced an earlier version', () => {
    expect(historyWords({ kind: 'preset', label: 'Backup first' })).toBe(
      'before the preset “Backup first” was applied'
    );
    expect(historyWords({ kind: 'group', label: 'Writing' })).toBe(
      'before one order was set for “Writing”'
    );
    expect(historyWords({ kind: 'undo', label: '' })).toBe(
      'before an earlier version was put back'
    );
    expect(historyWords({ kind: 'edit', label: '' })).toMatch(/Tasks tab/);
    expect(historyWords({ kind: 'something-new' })).toMatch(/Tasks tab/);
  });

  it('sums a preview up, and allows a store only when something changes and nothing refuses it', () => {
    expect(changeSummary({ changed: 0, priority: { changed: false } })).toMatch(
      /Nothing would change/
    );
    expect(changeSummary({ changed: 1, priority: { changed: false } })).toBe(
      '1 task would change.'
    );
    expect(changeSummary({ changed: 3, priority: { changed: true } })).toBe(
      '3 tasks would change. The Priority list changes too.'
    );
    expect(canStore(null)).toBe(false);
    expect(canStore({ changed: 0, priority: { changed: false }, errors: [] })).toBe(false);
    expect(canStore({ changed: 2, errors: ['no model'] })).toBe(false);
    expect(canStore({ changed: 0, priority: { changed: true }, errors: [] })).toBe(true);
    expect(canStore({ changed: 2, errors: [] })).toBe(true);
  });

  it('says what a change would take away from a task, and counts the tasks above the list', () => {
    expect(removesWords({ removes: null })).toBe('');
    expect(removesWords({ removes: { providers: ['foundry'], list: false } }, PROVIDERS)).toBe(
      'This task would lose a backup: Microsoft Foundry.'
    );
    expect(removesWords({ removes: { providers: [], list: true } }, PROVIDERS)).toBe(
      'The Priority list would no longer follow its order.'
    );
    expect(
      removesWords({ removes: { providers: ['openai', 'foundry'], list: true } }, PROVIDERS)
    ).toBe(
      'This task would lose a backup: openai, Microsoft Foundry. The Priority list would no longer follow its order.'
    );
    expect(removesSummary({ removesFallback: 0 })).toBe('');
    expect(removesSummary({})).toBe('');
    expect(removesSummary({ removesFallback: 1 })).toBe(
      '1 task would lose a backup step. Each is marked below.'
    );
    expect(removesSummary({ removesFallback: 14 })).toBe(
      '14 tasks would lose a backup step. Each is marked below.'
    );
  });

  it('writes a date for a real time and nothing for none', () => {
    expect(whenWords('2026-12-30T12:00:00.000Z')).not.toBe('');
    expect(whenWords(null)).toBe('');
    expect(whenWords('not a date')).toBe('');
  });
});
