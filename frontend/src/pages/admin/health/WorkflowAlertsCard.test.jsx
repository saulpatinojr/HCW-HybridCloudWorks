/**
 * The workflow alerts card names each alert in words (#2029). An alert's type
 * is a code such as `link_rot_detected`; until #2029 the card showed it as it
 * was stored and put it in the resolution box's spoken name, and an alert with
 * no type was read out as "Resolution note for workflow_alert".
 */
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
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
    />,
    { wrapper: MemoryRouter }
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

  it('says how to resolve each kind of open alert, naming what it is about with links', () => {
    renderCard([
      {
        id: 'a1',
        alertType: 'link_rot_detected',
        sampleBroken: [
          {
            docId: 'piece-9',
            kind: 'source',
            url: 'https://broken.example.test/page',
            status: 404,
          },
          { url: 'javascript:alert(1)', status: 0 },
        ],
      },
      {
        id: 'a2',
        alertType: 'publishing_pipeline_stalled_items',
        sampleOverdueIds: ['piece 1'],
        sampleStagedIds: ['piece-2'],
      },
      {
        id: 'a3',
        alertType: 'scheduled_publish_failures',
        failures: [{ contentId: 'piece-3', error: 'No cover image.' }],
      },
      { id: 'a4', alertType: 'something_new' },
    ]);
    const [links, stalled, failed, other] = screen.getAllByRole('group', {
      name: /^How to resolve/,
    });
    expect(within(links).getByRole('link', { name: /broken\.example/ })).toHaveAttribute(
      'href',
      'https://broken.example.test/page'
    );
    expect(links).toHaveTextContent('HTTP 404, the source of a piece');
    expect(within(links).getByRole('link', { name: 'Open the piece' })).toHaveAttribute(
      'href',
      expect.stringContaining('piece-9')
    );
    // A stored address that is not a web page is shown as text, never as a link.
    expect(within(links).queryByRole('link', { name: /javascript/ })).toBeNull();
    expect(links).toHaveTextContent('javascript:alert(1) (did not answer)');

    expect(within(stalled).getByRole('link', { name: 'piece 1' })).toHaveAttribute(
      'href',
      expect.stringContaining('piece%201')
    );
    expect(within(stalled).getByRole('link', { name: 'piece-2' })).toBeTruthy();
    expect(within(stalled).getByRole('link', { name: 'Publish' })).toHaveAttribute(
      'href',
      '/admin/publish'
    );
    expect(failed).toHaveTextContent('No cover image.');
    expect(within(other).getByRole('link', { name: 'Alerts' })).toHaveAttribute(
      'href',
      '/admin/health?tab=alerts'
    );
  });

  it('says nothing about fixing an alert that is resolved', () => {
    renderCard([{ id: 'a1', alertType: 'link_rot_detected', status: 'resolved' }]);
    expect(screen.queryByRole('group', { name: /^How to resolve/ })).toBeNull();
  });
});
