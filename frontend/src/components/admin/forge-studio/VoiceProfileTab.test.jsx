/**
 * The voice profile's Quality & automation card: the Auto-Forge switch and
 * the daily limit box name the line that says what they do, so a screen
 * reader reads it with each of them.
 */
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { expectDescriptionsResolve } from '@/components/admin/shared/describedByChecks';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn() }));

const { QualityAutomationCard } = await import('./VoiceProfileTab');

const HINT =
  'Auto-Forge is honoured by the scheduled forge timer; a daily limit of 0 pauses it without switching it off.';

describe('QualityAutomationCard', () => {
  it('reads the Auto-Forge line out with the switch and with the daily limit', () => {
    const { container } = render(
      <QualityAutomationCard
        form={{ publishThreshold: 70, autoForgeEnabled: false, autoForgeDailyLimit: 2 }}
        setField={vi.fn()}
      />
    );
    expect(screen.getByRole('switch', { name: 'Auto-Forge enabled' })).toHaveAccessibleDescription(
      HINT
    );
    expect(screen.getByLabelText('Daily limit (0–10)')).toHaveAccessibleDescription(HINT);
    // The threshold is explained by the card's heading, not by this line.
    expect(screen.getByLabelText('Publish threshold (0–100)')).not.toHaveAttribute(
      'aria-describedby'
    );
    expectDescriptionsResolve(container);
  });
});
