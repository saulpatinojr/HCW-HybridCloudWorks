/**
 * What the Security findings tab renders for each state the hook can be in.
 * The hook's ordering is tested in useSecurityFindings.test.jsx; this is the view.
 */
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

import { toneClasses } from '@/lib/status';
import SecurityFindingsTab, { SEVERITY_TONE } from './SecurityFindingsTab';
import { SECURITY_FINDINGS } from './securityFindings.fixture';

const state = (overrides) => ({
  requested: true,
  loading: false,
  refreshing: false,
  data: null,
  notConfigured: null,
  error: '',
  refresh: vi.fn(),
  ...overrides,
});

const renderTab = (findings) =>
  render(
    <MemoryRouter>
      <SecurityFindingsTab findings={findings} />
    </MemoryRouter>
  );

describe('SecurityFindingsTab', () => {
  it('shows the total, severities most severe first, and past due', () => {
    renderTab(state({ data: SECURITY_FINDINGS }));

    const tiles = within(screen.getByRole('list', { name: 'Open findings by severity' }));
    const labels = tiles
      .getAllByRole('listitem')
      .map((tile) => tile.querySelector('p').textContent);
    expect(labels).toEqual(['Open findings', 'Critical', 'High', 'Medium', 'Low', 'Past due']);
    expect(tiles.getByText('57')).toBeTruthy();
    expect(tiles.getByText('Without a severity: 1')).toBeTruthy();
    expect(tiles.getByText('4')).toBeTruthy();
    expect(tiles.getByText('2').className).toContain(toneClasses('bad').text);
  });

  it('names types in plain words and an unknown type by its key', () => {
    renderTab(state({ data: SECURITY_FINDINGS }));
    const types = within(screen.getByRole('list', { name: 'Open findings by type' }));
    expect(types.getByText('Open-source dependencies')).toBeTruthy();
    expect(types.getByText('Leaked secrets')).toBeTruthy();
    expect(types.getByText('brand_new_type')).toBeTruthy();
  });

  it('links top rules and top locations to the issue list, as text only', () => {
    renderTab(state({ data: SECURITY_FINDINGS }));

    const rules = within(screen.getByRole('table', { name: 'Top rules' }));
    const link = rules.getByText('Unsanitised input reaches eval').closest('a');
    expect(link.getAttribute('href')).toBe(SECURITY_FINDINGS.issuesUrl);
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(rules.getAllByText('Code (static analysis)').length).toBeGreaterThan(0);
    expect(rules.getAllByText('critical').length).toBeGreaterThan(0);

    const places = within(screen.getByRole('table', { name: 'Top locations' }));
    expect(places.getByText('example-org/example-repo').closest('a').getAttribute('href')).toBe(
      SECURITY_FINDINGS.issuesUrl
    );
    expect(places.getByText('Container image')).toBeTruthy();

    expect(screen.getByRole('link', { name: /Open in Aikido/ }).getAttribute('href')).toBe(
      SECURITY_FINDINGS.dashboardUrl
    );
    expect(screen.getByText('Workspace: Example workspace')).toBeTruthy();
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('renders markup from the route as text, never as HTML', () => {
    const rule = '<img src=x onerror=alert(1)>';
    renderTab(
      state({
        data: {
          ...SECURITY_FINDINGS,
          topRules: [{ rule, type: 'sast', severity: 'high', count: 1 }],
        },
      })
    );
    expect(screen.getByText(rule)).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
  });

  it('drops a link that is not https', () => {
    renderTab(
      state({
        data: { ...SECURITY_FINDINGS, dashboardUrl: 'javascript:alert(1)', issuesUrl: '' },
      })
    );
    expect(screen.queryByRole('link', { name: /Open in Aikido/ })).toBeNull();
    expect(screen.getByText('Unsanitised input reaches eval').closest('a')).toBeNull();
  });

  it('warns when the read was truncated', () => {
    renderTab(state({ data: { ...SECURITY_FINDINGS, truncated: 'rows' } }));
    expect(screen.getByRole('note').textContent).toMatch(/may be higher/);
  });

  it('says Aikido is not configured, with the Keys tab and the dashboard link', () => {
    renderTab(
      state({
        notConfigured: {
          ok: false,
          code: 'INTEGRATION_NOT_CONFIGURED',
          dashboardUrl: SECURITY_FINDINGS.dashboardUrl,
        },
      })
    );
    expect(screen.getByText('Aikido is not configured.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Integrations Keys tab' }).getAttribute('href')).toBe(
      '/admin/integrations?tab=keys'
    );
    expect(screen.getByRole('link', { name: /Open Aikido/ }).getAttribute('href')).toBe(
      SECURITY_FINDINGS.dashboardUrl
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a refused read as an error with Try again', () => {
    const findings = state({ error: 'Aikido answered 502' });
    renderTab(findings);
    expect(screen.getByRole('alert').textContent).toContain('Aikido answered 502');
    fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
    expect(findings.refresh).toHaveBeenCalledTimes(1);
  });

  it('shows loading, and disables Refresh while a read is in flight', () => {
    renderTab(state({ loading: true }));
    expect(screen.getByText(/Reading Aikido/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Refresh/ }).disabled).toBe(true);
  });

  it('reads critical and high as bad, medium as a warning, low as grey', () => {
    const border = (tone) => toneClasses(tone).border;
    const text = (tone) => toneClasses(tone).text;
    expect(SEVERITY_TONE).toEqual({
      critical: `${border('bad')} ${text('bad')}`,
      high: `${border('bad')} ${text('bad')}`,
      medium: `${border('warn')} ${text('warn')}`,
      low: 'border-border text-muted-foreground',
    });
  });
});
