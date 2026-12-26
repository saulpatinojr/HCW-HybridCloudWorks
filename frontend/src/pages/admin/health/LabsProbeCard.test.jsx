/**
 * The Labs no-op probe card: both buttons name the line that says what
 * pressing one does, so a screen reader reads that line with each.
 */
import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { LabsProbeCard } from './probes';

describe('the Labs probe card', () => {
  it('reads what a press does with both probe buttons', () => {
    render(
      <LabsProbeCard
        labs={null}
        labsBusy={false}
        onLabs={() => {}}
        unauth={null}
        unauthBusy={false}
        onUnauth={() => {}}
      />
    );
    for (const name of ['Run authenticated probe', 'Run unauthenticated probe']) {
      expect(screen.getByRole('button', { name })).toHaveAccessibleDescription(
        'Each button submits one test job. The signed-in one reads it back, then cancels it.'
      );
    }
  });
});
