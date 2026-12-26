/**
 * Pipeline smoke tests: each run button names the line that says what it
 * does, so a screen reader reads that line with the button.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/lib/api', () => ({ postJSON: vi.fn() }));
vi.mock('@/lib/jobs', () => ({ runJob: vi.fn() }));

const { ACTION_CONFIG, SmokeActionsCard } = await import('./smokeActions');

describe('the smoke test tiles', () => {
  it('reads what each action does with its run button', () => {
    render(
      <SmokeActionsCard
        runningAction=""
        actionInfoOpen={{}}
        actionMessage=""
        actionError=""
        onRunAction={() => {}}
        onToggleActionInfo={() => {}}
      />
    );
    const actions = [ACTION_CONFIG.rss, ACTION_CONFIG.inspect, ACTION_CONFIG.digest];
    // The run button is the first button of each tile; the second opens its explanation.
    const runs = actions.map((config) =>
      screen.getByText(config.title).closest('.rounded-xl').querySelector('button')
    );
    actions.forEach((config, index) => {
      expect(runs[index]).toHaveAccessibleDescription(config.subtitle);
    });
    // Each button names its own line.
    expect(new Set(runs.map((run) => run.getAttribute('aria-describedby'))).size).toBe(3);
  });
});
