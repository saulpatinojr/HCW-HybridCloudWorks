/**
 * The workflow alerts card names each alert in words (#2029). An alert's type
 * is a code such as `link_rot_detected`; until #2029 the card showed it as it
 * was stored and put it in the resolution box's spoken name, and an alert with
 * no type was read out as "Resolution note for workflow_alert".
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WorkflowAlertsCard } from './WorkflowAlertsCard';
import { getAlertName } from './signalParts';

vi.mock('@/lib/api', () => ({ getJSON: vi.fn(), postJSON: vi.fn(), sendJSON: vi.fn() }));

const renderCard = (alerts) =>
  render(
    <WorkflowAlertsCard
      alertFilter="open"
      setAlertFilter={vi.fn()}
      filteredAlerts={alerts}
      alertActionId=""
      resolutionNotes={{}}
      setResolutionNotes={vi.fn()}
      handleAlertAction={vi.fn()}
    />
  );

describe('getAlertName', () => {
  it('writes the type as words, and a missing type as "Workflow alert"', () => {
    expect(getAlertName({ alertType: 'link_rot_detected' })).toBe('Link rot detected');
    expect(getAlertName({ alertType: '' })).toBe('Workflow alert');
    expect(getAlertName({})).toBe('Workflow alert');
  });
});

describe('the workflow alerts card', () => {
  it('names each resolution box after its alert in words, never by its code', () => {
    renderCard([
      { id: 'a1', alertType: 'link_rot_detected' },
      { id: 'a2', alertType: null },
    ]);
    expect(screen.getByRole('textbox', { name: 'Resolution note for Link rot detected' })).toBe(
      screen.getAllByRole('textbox')[0]
    );
    expect(screen.getByRole('textbox', { name: 'Resolution note for Workflow alert' })).toBe(
      screen.getAllByRole('textbox')[1]
    );
    expect(screen.getByText('Link rot detected')).toBeTruthy();
    expect(screen.queryByText(/_/)).toBeNull();
  });
});
