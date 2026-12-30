/**
 * One order for a whole group (groupOrderModel.js): it writes, for each task,
 * exactly the entry the Custom mode's editor would, keeps what each task
 * already chose, and changes nothing a task's own editor would not offer.
 */
import { describe, it, expect } from 'vitest';
import {
  changeOrder,
  changedCount,
  groupFollowsList,
  groupOrderPlan,
  groupProviders,
  planLineWords,
  withGroupOrder,
} from './groupOrderModel';
import { chainInWords } from './providerLabels';
import { storedEntry } from './selectionModel';

const PROVIDERS = [
  { id: 'anthropic', name: 'Claude' },
  { id: 'foundry', name: 'Microsoft Foundry' },
  { id: 'openai', name: 'OpenAI' },
];
const AVAILABILITY = {
  media: ['elevenlabs'],
  capabilities: {
    anthropic: ['text', 'json', 'vision', 'grounding'],
    foundry: ['text', 'json', 'vision'],
    openai: ['text', 'json', 'vision'],
    elevenlabs: ['tts'],
  },
};

const ROWS = [
  [
    'forgeDrafting',
    {
      label: 'Forge drafting',
      needs: ['text'],
      only: null,
      recommended: { provider: 'anthropic', model: 'claude-sonnet-5-6' },
      entry: {
        mode: 'custom',
        chain: [
          { provider: 'anthropic', model: 'claude-sonnet-5-6' },
          { provider: 'foundry', model: 'gpt-5-mini' },
        ],
        thenGlobal: false,
        exclude: ['openai'],
      },
    },
  ],
  [
    'draftWriter',
    {
      label: 'Draft writer',
      needs: ['text', 'json'],
      only: ['anthropic'],
      recommended: { provider: 'anthropic', model: 'claude-sonnet-5-6' },
      entry: {
        mode: 'custom',
        chain: [{ provider: 'anthropic', model: 'claude-sonnet-5-6' }],
        thenGlobal: false,
      },
    },
  ],
  [
    'socialCaption',
    {
      label: 'Social captions',
      needs: ['text'],
      only: null,
      recommended: { provider: 'anthropic', model: 'claude-haiku-5-5' },
      entry: { mode: 'global' },
    },
  ],
];

const plan = (order, thenGlobal = false, rows = ROWS) =>
  groupOrderPlan(rows, order, thenGlobal, PROVIDERS, AVAILABILITY);

describe('groupProviders', () => {
  it('offers every provider at least one task of the group can use, once', () => {
    expect(groupProviders(ROWS, PROVIDERS, AVAILABILITY).map((p) => p.id)).toEqual([
      'anthropic',
      'foundry',
      'openai',
    ]);
  });

  it('offers a locked group only its own provider, and a planned task nothing', () => {
    expect(groupProviders([ROWS[1]], PROVIDERS, AVAILABILITY).map((p) => p.id)).toEqual([
      'anthropic',
    ]);
    expect(
      groupProviders([['pageOcr', { planned: true, needs: ['ocr'] }]], PROVIDERS, AVAILABILITY)
    ).toEqual([]);
  });
});

describe('groupOrderPlan', () => {
  it('gives each task the order as a chain of its own, keeping the models it already named', () => {
    const lines = plan(['foundry', 'anthropic']);
    expect(lines[0].entry).toEqual({
      mode: 'custom',
      chain: [
        { provider: 'foundry', model: 'gpt-5-mini' },
        { provider: 'anthropic', model: 'claude-sonnet-5-6' },
      ],
      thenGlobal: false,
      // The task's "never use" ticks stay.
      exclude: ['openai'],
    });
    // A task that named no model gets the recommended one for the recommended
    // provider, and the provider's own default for any other.
    expect(lines[2].entry.chain).toEqual([
      { provider: 'foundry', model: null },
      { provider: 'anthropic', model: 'claude-haiku-5-5' },
    ]);
  });

  it('leaves out, for a locked task, the providers its own editor does not offer', () => {
    const [, line] = plan(['foundry', 'anthropic']);
    expect(line.entry.chain).toEqual([{ provider: 'anthropic', model: 'claude-sonnet-5-6' }]);
    expect(line.leftOut).toEqual(['foundry']);
    expect(planLineWords(line, PROVIDERS)).toBe(
      'Claude (claude-sonnet-5-6). No Priority list behind it. Left out for this task: Microsoft Foundry.'
    );
  });

  it('does not change a task none of the providers can serve, nor a planned one', () => {
    const [, locked] = plan(['openai']);
    expect(locked).toMatchObject({ entry: null, unchanged: 'no-provider' });
    expect(planLineWords(locked, PROVIDERS)).toMatch(/^Not changed/);
    const [planned] = plan(['openai'], false, [
      ['pageOcr', { label: 'Page OCR', planned: true, needs: ['ocr'] }],
    ]);
    expect(planned).toMatchObject({ entry: null, unchanged: 'planned' });
    expect(changedCount(plan(['openai']))).toBe(2);
  });

  it('carries "then the Priority list" to every task it changes', () => {
    expect(
      plan(['anthropic'], true)
        .filter((l) => l.entry)
        .every((l) => l.entry.thenGlobal)
    ).toBe(true);
  });

  it('writes only what the Custom editor writes: mode, chain, thenGlobal and the ticks', () => {
    for (const line of plan(['anthropic', 'foundry', 'openai'], true)) {
      expect(Object.keys(storedEntry(line.entry)).sort()).toEqual(
        line.entry.exclude.length
          ? ['chain', 'exclude', 'mode', 'thenGlobal']
          : ['chain', 'mode', 'thenGlobal']
      );
    }
  });
});

describe('"then the Priority list" is never turned off unseen', () => {
  const listed = (over) => [
    't',
    { label: 'T', needs: ['text'], only: null, recommended: null, ...over },
  ];

  it('starts on when any connected task of the group has the list behind it today', () => {
    // Forge drafting and Draft writer have none; Social captions follows the list.
    expect(groupFollowsList(ROWS)).toBe(true);
    expect(groupFollowsList([ROWS[0], ROWS[1]])).toBe(false);
    expect(
      groupFollowsList([listed({ entry: { mode: 'custom', chain: [], thenGlobal: true } })])
    ).toBe(true);
    expect(groupFollowsList([listed({ entry: { mode: 'recommended' } })])).toBe(true);
    expect(groupFollowsList([listed({ planned: true, entry: { mode: 'global' } })])).toBe(false);
    expect(groupFollowsList([])).toBe(false);
  });

  it('says on every changed line whether the list follows, and plainly when a task would lose it', () => {
    const on = plan(['anthropic'], true);
    expect(planLineWords(on[0], PROVIDERS)).toBe(
      'Claude (claude-sonnet-5-6). Then the Priority list.'
    );
    const off = plan(['anthropic'], false);
    // It had none: nothing is lost.
    expect(planLineWords(off[0], PROVIDERS)).toBe(
      'Claude (claude-sonnet-5-6). No Priority list behind it.'
    );
    // It follows the list today: the line says it would stop.
    expect(off[2].hadList).toBe(true);
    expect(planLineWords(off[2], PROVIDERS)).toBe(
      'Claude (claude-haiku-5-5). The Priority list is behind it today and would no longer follow.'
    );
  });
});

describe('withGroupOrder', () => {
  it('writes the changed tasks on the document and leaves every other task alone', () => {
    const selection = {
      version: 2,
      global: { priority: [{ provider: 'anthropic', model: null }] },
      tasks: { telegram: { mode: 'recommended' }, draftWriter: { mode: 'global' } },
      updatedAt: 'r1',
    };
    const next = withGroupOrder(selection, plan(['openai']));
    expect(next.tasks.telegram).toEqual({ mode: 'recommended' });
    // Not changed by the plan, so it stays as the document had it.
    expect(next.tasks.draftWriter).toEqual({ mode: 'global' });
    expect(next.tasks.socialCaption).toEqual({
      mode: 'custom',
      chain: [{ provider: 'openai', model: null }],
      thenGlobal: false,
    });
    expect(next.global).toEqual(selection.global);
    expect(next.updatedAt).toBe('r1');
  });
});

describe('the order itself', () => {
  it('adds once, moves within its ends and removes', () => {
    let order = changeOrder([], { type: 'add', provider: 'anthropic' });
    order = changeOrder(order, { type: 'add', provider: 'foundry' });
    order = changeOrder(order, { type: 'add', provider: 'foundry' });
    expect(order).toEqual(['anthropic', 'foundry']);
    expect(changeOrder(order, { type: 'move', provider: 'foundry', delta: -1 })).toEqual([
      'foundry',
      'anthropic',
    ]);
    expect(changeOrder(order, { type: 'move', provider: 'foundry', delta: 1 })).toEqual(order);
    expect(changeOrder(order, { type: 'remove', provider: 'anthropic' })).toEqual(['foundry']);
    expect(changeOrder(order, { type: 'nope' })).toEqual(order);
  });

  it('is said in words', () => {
    expect(
      chainInWords(
        [
          { provider: 'anthropic', model: 'm' },
          { provider: 'openai', model: null },
        ],
        PROVIDERS
      )
    ).toBe('Claude (m), then OpenAI');
    expect(chainInWords([], PROVIDERS)).toBe('No provider');
  });
});
