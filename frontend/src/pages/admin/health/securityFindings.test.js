/**
 * Reading the Security findings summary, and the report section built from
 * it. Unknown types and odd values are tolerated; the section appears only
 * for a successful read.
 */
import { describe, it, expect } from 'vitest';

import {
  SEVERITIES,
  locationKindLabel,
  safeHref,
  securityFindingsReportLines,
  severitySummary,
  truncatedNote,
  typeLabel,
  typeRows,
  withSecurityFindings,
} from './securityFindings';
import { SECURITY_FINDINGS } from './securityFindings.fixture';

describe('the small readers', () => {
  it('lists the four severities, worst first', () => {
    expect(SEVERITIES).toEqual(['critical', 'high', 'medium', 'low']);
  });

  it('names known types in plain words and shows an unknown one by its key', () => {
    expect(typeLabel('open_source')).toBe('Open-source dependencies');
    expect(typeLabel('leaked_secret')).toBe('Leaked secrets');
    expect(typeLabel('sast')).toBe('Code (static analysis)');
    expect(typeLabel('iac')).toBe('Infrastructure as code');
    expect(typeLabel('cloud')).toBe('Cloud configuration');
    expect(typeLabel('docker_container')).toBe('Container images');
    expect(typeLabel('eol')).toBe('End-of-life runtimes');
    expect(typeLabel('brand_new_type')).toBe('brand_new_type');
    // An inherited property name is not a known type.
    expect(typeLabel('constructor')).toBe('constructor');
    expect(typeLabel(undefined)).toBe('unknown');
  });

  it('names location kinds, and falls back for an odd one', () => {
    expect(locationKindLabel('code')).toBe('Code repository');
    expect(locationKindLabel('vm')).toBe('Virtual machine');
    expect(locationKindLabel('satellite')).toBe('satellite');
    expect(locationKindLabel(null)).toBe('Other');
  });

  it('orders types largest first, ties by label', () => {
    expect(typeRows(SECURITY_FINDINGS.byType).map((row) => row.type)).toEqual([
      'open_source',
      'sast',
      'iac',
      'docker_container',
      'brand_new_type',
      'leaked_secret',
    ]);
    expect(typeRows(null)).toEqual([]);
  });

  it('reads a missing severity as zero', () => {
    expect(severitySummary({ critical: 1 })).toBe('critical 1, high 0, medium 0, low 0');
    expect(severitySummary(undefined)).toBe('critical 0, high 0, medium 0, low 0');
  });

  it('lets only https links through', () => {
    expect(safeHref(SECURITY_FINDINGS.dashboardUrl)).toBe(SECURITY_FINDINGS.dashboardUrl);
    expect(safeHref('javascript:alert(1)')).toBeNull();
  });

  it('warns for a row-capped read and not for a complete one', () => {
    expect(truncatedNote('rows')).toMatch(/may be higher/);
    expect(truncatedNote(false)).toBeNull();
    expect(truncatedNote('constructor')).toBeNull();
  });
});

describe('the report section', () => {
  it('says it was not loaded when there is no successful read', () => {
    expect(securityFindingsReportLines(null)).toEqual([
      'Security findings: not loaded in this session.',
    ]);
    expect(
      securityFindingsReportLines({ ok: false, code: 'INTEGRATION_NOT_CONFIGURED' })
    ).toHaveLength(1);
  });

  it('summarises totals, past due, types and the top five rules', () => {
    const text = securityFindingsReportLines(SECURITY_FINDINGS).join('\n');
    expect(text).toContain('### Security findings — Aikido');
    expect(text).toContain('- As of: 2026-12-05T10:00:00.000Z');
    expect(text).toContain(
      '- Open findings: 57 (critical 2, high 9, medium 30, low 15, unclassified 1)'
    );
    expect(text).toContain('- Past due: 4');
    expect(text).toContain('- By type: Open-source dependencies 31, Code (static analysis) 12');
    expect(text).toContain(
      '  - Unsanitised input reaches eval (Code (static analysis), critical) — 2'
    );
    expect(text).not.toContain('Unpinned action');
    expect(text).not.toContain('- Note:');
  });

  it('adds the note for a truncated read', () => {
    const text = securityFindingsReportLines({ ...SECURITY_FINDINGS, truncated: 'rows' }).join(
      '\n'
    );
    expect(text).toContain('- Note: ');
  });

  it('appends to the diagnostics report', () => {
    expect(withSecurityFindings('## Admin diagnostics', null)).toBe(
      '## Admin diagnostics\n\nSecurity findings: not loaded in this session.'
    );
  });
});
