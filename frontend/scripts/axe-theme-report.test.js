/**
 * The report side of the contrast scanner (#1859). The scan itself needs a
 * running site and a browser, so it is not run here; what is held is what
 * the scanner writes from axe's answers: the row per route and the Markdown
 * report. The scanner's main function was split into smaller ones in #1859
 * to meet the linter's complexity limit, and these tests were written to
 * hold the report exactly as the single function wrote it.
 *
 * The helpers live in axe-theme-report.mjs, which loads no Playwright: the
 * scanner itself starts a browser as soon as it is loaded. Node environment,
 * because nothing here touches a page.
 *
 * @vitest-environment node
 */
import { describe, it, expect } from 'vitest';
import {
  NOTHING_TO_CHECK,
  buildMarkdown,
  contrastLooked,
  errorResult,
  routeResult,
  scanResult,
  undecidedContrast,
} from './axe-theme-report.mjs';

const node = (n, extra = {}) => ({
  target: [`#n${n}`],
  html: `<p   id="n${n}">\n  text</p>`,
  failureSummary: `fix ${n}`,
  any: [{ id: 'color-contrast', message: 'm', data: {} }],
  ...extra,
});

const axeAnswer = {
  violations: [
    {
      id: 'color-contrast',
      impact: 'serious',
      help: 'Contrast',
      helpUrl: 'https://example.test/contrast',
      nodes: [
        node(1, {
          any: [
            {
              id: 'color-contrast',
              message: 'low',
              data: {
                fgColor: '#777',
                bgColor: '#fff',
                contrastRatio: 4.48,
                expectedContrastRatio: '4.5:1',
              },
            },
          ],
        }),
        node(2),
        node(3),
        node(4, { html: undefined, target: undefined }),
      ],
    },
    {
      id: 'image-alt',
      impact: 'critical',
      help: 'Alt',
      helpUrl: 'https://example.test/alt',
      nodes: [node(5), node(6), node(7), node(8)],
    },
  ],
  incomplete: [{ id: 'x', impact: 'minor', nodes: [node(9), node(10)] }],
  passes: [{}, {}, {}],
};

describe('routeResult', () => {
  it('keeps every contrast node and the first three of any other rule', () => {
    const row = routeResult('dark', '/about', 'http://h/about', axeAnswer);
    expect(row).toMatchObject({
      theme: 'dark',
      route: '/about',
      url: 'http://h/about',
      passCount: 3,
      incomplete: [{ id: 'x', impact: 'minor', nodeCount: 2 }],
    });
    expect(row.violations.map((v) => [v.id, v.nodeCount, v.nodes.length])).toEqual([
      ['color-contrast', 4, 4],
      ['image-alt', 4, 3],
    ]);
    expect(row.violations[0]).toMatchObject({
      impact: 'serious',
      help: 'Contrast',
      helpUrl: 'https://example.test/contrast',
    });
    expect(row.violations[1].nodes[0]).toEqual({
      target: ['#n5'],
      html: '<p   id="n5">\n  text</p>',
      failureSummary: 'fix 5',
      any: [{ id: 'color-contrast', message: 'm', data: {} }],
    });
  });

  it('writes a route that could not be scanned as an empty row with the reason', () => {
    expect(errorResult('light', '/x', 'http://h/x', new Error('timed out'))).toEqual({
      theme: 'light',
      route: '/x',
      url: 'http://h/x',
      error: 'timed out',
      violations: [],
      incomplete: [],
      undecided: [],
      hiddenAreas: [],
      passCount: 0,
    });
  });
});

describe('scanResult', () => {
  // What axe answered on an admin page the instant the test sign-in came
  // back (#1953): the "Loading page…" spinner, with rules that passed but no
  // text for the contrast rule to look at.
  const loadingScreen = {
    violations: [],
    incomplete: [],
    passes: [
      { id: 'aria-allowed-role', nodes: [node(1)] },
      { id: 'document-title', nodes: [node(2)] },
    ],
  };

  it('writes a page with no text to check as an error row, not a clean one', () => {
    expect(contrastLooked(loadingScreen)).toBe(0);
    expect(scanResult('dark', '/admin/health', 'http://h/admin/health', loadingScreen)).toEqual({
      theme: 'dark',
      route: '/admin/health',
      url: 'http://h/admin/health',
      error: NOTHING_TO_CHECK,
      violations: [],
      incomplete: [],
      undecided: [],
      hiddenAreas: [],
      passCount: 0,
    });
  });

  it('writes the usual row once axe looked at any text, whatever it decided', () => {
    const contrast = (nodes) => [{ id: 'color-contrast', impact: 'serious', nodes }];
    const passed = { violations: [], incomplete: [], passes: contrast([node(1), node(2)]) };
    const undecided = { violations: [], incomplete: contrast([node(3)]), passes: [] };

    expect(contrastLooked(passed)).toBe(2);
    expect(contrastLooked(undecided)).toBe(1);
    expect(contrastLooked(axeAnswer)).toBe(4);
    expect(scanResult('light', '/', 'http://h/', passed)).toEqual(
      routeResult('light', '/', 'http://h/', passed)
    );
    expect(scanResult('light', '/', 'http://h/', undecided).error).toBeUndefined();
    expect(scanResult('light', '/', 'http://h/', axeAnswer)).toEqual(
      routeResult('light', '/', 'http://h/', axeAnswer)
    );
  });
});

describe('undecidedContrast', () => {
  const row = (route, incomplete) => ({ route, violations: [], incomplete });
  const contrast = (nodeCount) => ({ id: 'color-contrast', impact: 'serious', nodeCount });

  it('adds up the contrast nodes axe could not decide, admin Pages apart from the rest', () => {
    const results = [
      row('/', [contrast(4)]),
      row('/about', [{ id: 'other-rule', impact: 'minor', nodeCount: 9 }, contrast(2)]),
      row('/admin/health', [contrast(5)]),
      row('/admin/health', [contrast(5)]),
      row('/admin', []),
    ];
    expect(undecidedContrast(results, ['/admin', '/admin/health'])).toEqual({
      admin: 10,
      publicPages: 6,
    });
  });

  it('is zero on both sides when axe decided everything', () => {
    expect(undecidedContrast([row('/', []), row('/admin', [])], ['/admin'])).toEqual({
      admin: 0,
      publicPages: 0,
    });
  });
});

describe('buildMarkdown', () => {
  it('writes the totals, a row per route and the detail of each contrast failure', () => {
    const results = [
      routeResult('light', '/', 'http://h/', axeAnswer),
      errorResult('dark', '/admin', 'http://h/admin', new Error('no')),
    ];
    const { markdown, totalContrast, totalAll } = buildMarkdown(results, {
      startedAt: '2026-11-25T00:00:00Z',
      baseUrl: 'http://h',
      routeCount: 3,
      themeCount: 2,
    });
    expect(totalContrast).toBe(4);
    expect(totalAll).toBe(8);
    const lines = markdown.split('\n');
    expect(lines[0]).toBe('# Axe Theme Scan Report');
    expect(lines[2]).toBe('- **Generated:** 2026-11-25T00:00:00Z');
    expect(lines[3]).toBe('- **Base URL:** http://h');
    expect(lines[4]).toBe('- **Routes scanned:** 3 × 2 themes = 6');
    expect(lines.slice(5)).toEqual([
      '- **Total contrast violation nodes:** 4',
      '- **Total violation nodes (all rules):** 8',
      '',
      '## Per-route summary',
      '',
      '| Theme | Route | Contrast | Other | Incomplete |',
      '| ----- | ----- | -------- | ----- | ---------- |',
      '| light | `/` | 4 | 4 | 2 |',
      '| dark | `/admin` | 0 | 0 | 0 |',
      '',
      '## Color-contrast failures (detailed)',
      '',
      '### light — `/` (4 nodes)',
      '- `#n1`',
      '  - fg: #777, bg: #fff, ratio: 4.48, expected: 4.5:1',
      '  - `<p id="n1"> text</p>`',
      '- `#n2`',
      '  - `<p id="n2"> text</p>`',
      '- `#n3`',
      '  - `<p id="n3"> text</p>`',
      '- ``',
      '',
    ]);
  });
});

describe('what the checker could not decide, and what a scrolling box hid (#2041)', () => {
  const undecided = (n, messageKey) =>
    node(n, { any: [{ id: 'color-contrast', message: 'm', data: { messageKey } }] });
  const answer = {
    violations: [],
    incomplete: [
      {
        id: 'color-contrast',
        impact: 'serious',
        nodes: [
          undecided(1, 'bgGradient'),
          undecided(2, 'somethingNew'),
          node(3),
          undecided(6, 'complexTextShadows'),
        ],
      },
      { id: 'other-rule', impact: 'minor', nodes: [node(4)] },
    ],
    passes: [{ id: 'color-contrast', nodes: [node(5)] }],
  };

  it('keeps each undecided piece of contrast by element, with its reason in plain words', () => {
    const row = routeResult('light', '/', 'http://h/', answer);
    expect(row.undecided).toEqual([
      { target: '#n1', reason: 'text over a gradient' },
      { target: '#n2', reason: 'somethingNew' },
      { target: '#n3', reason: 'no reason given' },
      { target: '#n6', reason: 'the text has a shadow too complex to judge' },
    ]);
    expect(row.hiddenAreas).toEqual([]);
  });

  it('passes the scrolling boxes that hid content through to the row', () => {
    const row = scanResult('dark', '/', 'http://h/', answer, ['<pre class="code">']);
    expect(row.hiddenAreas).toEqual(['<pre class="code">']);
  });

  it('lists both in the report, after the failures, and fails on neither', () => {
    const results = [
      scanResult('light', '/', 'http://h/', answer, ['<pre class="code">']),
      errorResult('dark', '/about', 'http://h/about', new Error('no')),
    ];
    const { markdown, totalContrast } = buildMarkdown(results, {
      startedAt: 't',
      baseUrl: 'http://h',
      routeCount: 2,
      themeCount: 2,
    });
    expect(totalContrast).toBe(0);
    const tail = markdown
      .split('\n')
      .slice(markdown.split('\n').indexOf('## Color-contrast failures (detailed)'));
    expect(tail).toEqual([
      '## Color-contrast failures (detailed)',
      '',
      '## Contrast the checker could not decide (listed, not failed)',
      '',
      expect.stringContaining('neither passed nor failed'),
      '',
      '### light — `/` (4)',
      '- `#n1`: text over a gradient',
      '- `#n2`: somethingNew',
      '- `#n3`: no reason given',
      '- `#n6`: the text has a shadow too complex to judge',
      '',
      '## Scrolling areas whose hidden part was not checked (listed, not failed)',
      '',
      expect.stringContaining('What they hide was not checked'),
      '',
      '### light — `/` (1)',
      '- `<pre class="code">`',
      '',
    ]);
  });
});
