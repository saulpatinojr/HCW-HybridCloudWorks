import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import WorkspaceHome, { connectionValues } from './WorkspaceHome';

const status = {
  tenantId: '00000000-0000-0000-0000-000000000001',
  syncClientId: '00000000-0000-0000-0000-000000000002',
  // A bare GUID: the plugin accepts only that and builds api://<guid>/brain_sync itself.
  audience: '00000000-0000-0000-0000-000000000003',
};

const renderHome = (extra = {}) =>
  render(
    <WorkspaceHome
      notes={[]}
      collections={[]}
      status={{ ...status, ...extra }}
      busy={false}
      onRefresh={() => {}}
      onReindex={() => {}}
    />
  );

describe('Second Brain Home: connecting the Obsidian plugin', () => {
  it('names each value as the plugin settings tab does, in the same order', () => {
    expect(connectionValues(status).map(([name]) => name)).toEqual([
      'Tenant ID',
      'Desktop client ID',
      'API audience',
    ]);
  });

  it('opens the panel with a Copy button for every value until the first sync', () => {
    const { container } = renderHome();
    expect(container.querySelector('details').open).toBe(true);
    for (const name of ['Tenant ID', 'Desktop client ID', 'API audience'])
      expect(screen.getByRole('button', { name: `Copy ${name}` })).toBeTruthy();
    for (const value of Object.values(status)) expect(screen.getByText(value)).toBeTruthy();
  });

  it('stays closed once the plugin has synced, and offers no copy for a missing value', () => {
    const { container } = renderHome({
      syncClientId: null,
      sync: { lastSuccessfulSync: '2026-12-15T12:00:00Z', pending: 0, conflicts: 0, error: 'none' },
    });
    expect(container.querySelector('details').open).toBe(false);
    expect(screen.getByText('Not configured')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Copy Desktop client ID' })).toBeNull();
  });
});
