import { describe, expect, it, vi } from 'vitest';
import { count, origin, readAikido, renderMarkdown, verdict } from './aikido-findings.mjs';

const NOW = Date.parse('2026-12-05T12:00:00Z');
const SECRET = 'not-a-real-aikido-workflow-secret-EXAMPLE-VALUE';
const ENV = { AIKIDO_WORKFLOW_CLIENT_ID: 'AIK_CLIENT_example', AIKIDO_WORKFLOW_CLIENT_SECRET: SECRET };

const ISSUES = [
  { severity: 'critical', type: 'leaked_secret', rule: 'Example key', affected_file: 'src/hidden.js', sla_remediate_by: NOW / 1000 - 1 },
  { severity: 'low', type: 'open_source', affected_package: 'example-package', how_to_fix: 'Upgrade' },
  { severity: 'odd', type: 'weird<type>' },
];

const answer = (status, body) => ({ ok: status < 300, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });

describe('aikido-findings', () => {
  it('counts severity, type and past due, and flags critical work', () => {
    const counts = count(ISSUES, NOW);
    expect(counts).toEqual({
      total: 3,
      bySeverity: { critical: 1, high: 0, medium: 0, low: 1 },
      byType: { leaked_secret: 1, open_source: 1, 'weird<type>': 1 },
      unclassified: 1,
      overdue: 1,
    });
    expect(verdict(counts)).toBe(1);
    expect(verdict(count([ISSUES[1]], NOW))).toBe(0);
  });

  it('writes whether attention is needed, and no count, severity, type or detail', () => {
    const md = renderMarkdown(count(ISSUES, NOW), { today: '2026-12-05' });
    for (const leak of ['Example key', 'src/hidden.js', 'example-package', 'Upgrade', 'weird', 'secret', 'ritical', 'Low', '| ', ' 1 ', ' 3 ']) {
      expect(md, leak).not.toContain(leak);
    }
    expect(md).toContain('**Attention needed.**');
    expect(renderMarkdown(count([ISSUES[1]], NOW), { today: '2026-12-05' })).toContain('Nothing needs attention.');
  });

  it('picks the region, defaulting to eu', () => {
    expect(origin(undefined)).toBe('https://app.aikido.dev');
    expect(origin('us')).toBe('https://app.us.aikido.dev');
    expect(origin('nowhere')).toBe('https://app.aikido.dev');
  });

  it('reports not configured, a refused sign-in and a non-list body without counting', async () => {
    expect(await readAikido({ env: {}, fetchImpl: vi.fn() })).toEqual({ notConfigured: true });
    const refused = await readAikido({ env: ENV, fetchImpl: vi.fn(async () => answer(401, { echo: SECRET })) });
    expect(refused).toEqual({ failure: 'sign-in answered 401' });
    const odd = vi.fn().mockResolvedValueOnce(answer(200, { access_token: 't' })).mockResolvedValueOnce(answer(200, { data: [] }));
    expect(await readAikido({ env: ENV, fetchImpl: odd })).toEqual({ failure: 'the issue export was not a list' });
  });

  it('signs in with Basic auth, then reads the open issues with the token', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(answer(200, { access_token: 'tok' })).mockResolvedValueOnce(answer(200, ISSUES));
    const result = await readAikido({ env: { ...ENV, AIKIDO_REGION: 'us' }, fetchImpl, nowMs: NOW });
    expect(result.counts.total).toBe(3);
    const [[tokenUrl, tokenInit], [listUrl, listInit]] = fetchImpl.mock.calls;
    expect(tokenUrl).toBe('https://app.us.aikido.dev/api/oauth/token');
    expect(tokenInit.headers.Authorization).toBe(`Basic ${Buffer.from(`AIK_CLIENT_example:${SECRET}`).toString('base64')}`);
    expect(listUrl).toBe('https://app.us.aikido.dev/api/public/v1/issues/export?format=json&filter_status=open');
    expect(listInit.headers.Authorization).toBe('Bearer tok');
  });
});
