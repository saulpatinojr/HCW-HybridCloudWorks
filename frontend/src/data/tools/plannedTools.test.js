/**
 * A planned tool is a name and what it is meant to do, and nothing that reads
 * as a working tool: no figure, no status, no address.
 *
 * Until 2026-12-30 `/finops/tools` and `/github/tools` showed these tools
 * with usage figures nobody measured ("Calls this month 45,231") and buttons
 * that did nothing. The last test holds that those words are in no public
 * file any more.
 */
import { describe, expect, it } from 'vitest';
import { PLANNED_TOOLS, PLANNED_TOOLS_PATH } from './plannedTools';
import { toolsIndex } from './toolsIndex';

/** The figures and button labels the two retired pages showed. */
const INVENTED = [
  '45,231',
  '98.5%',
  '0.02%',
  '124ms',
  'Next invoice',
  'Calls this month',
  'Your API Usage',
  '12 idle found',
  '~150MB/s',
  '+/- 5% variance',
  '$42.50/mo',
  '4m 12s',
  '200 monthly commits',
  'Potential AWS key found',
  'Launch Tool',
  'Launch Simulator',
  'Visualize Repo',
  'Request History',
];

/**
 * Every public source file as text: pages, components and data, without
 * tests and the admin portal. Read with a fixed pattern, so the build tool
 * knows which files this test depends on.
 */
const SOURCES = import.meta.glob(
  [
    '/src/pages/**/*.{js,jsx,ts,tsx}',
    '/src/components/**/*.{js,jsx,ts,tsx}',
    '/src/data/**/*.{js,jsx,ts,tsx}',
    '!/src/**/*.test.*',
    '!/src/**/*.spec.*',
    '!/src/**/*.fixture.*',
    '!/src/pages/admin/**',
    '!/src/components/admin/**',
  ],
  { query: '?raw', import: 'default', eager: true }
);

/** The same files by their path under `src/`. */
const publicSources = () => Object.keys(SOURCES).map((file) => file.replace(/^\/src\//, ''));

describe('the planned tools', () => {
  it('are the eight the two retired pages described', () => {
    expect(PLANNED_TOOLS.map((tool) => `${tool.area}: ${tool.title}`)).toEqual([
      'FinOps: FOCUS 1.4 Schema Validator',
      'FinOps: Zombie Resource Hunter',
      'FinOps: Unit Economics Simulator',
      'FinOps: Cloud Bill Decoder',
      'GitHub: Workflow Linter',
      'GitHub: Secret Scanner',
      'GitHub: Action Runner Estimator',
      'GitHub: Dependency Graph',
    ]);
    expect(new Set(PLANNED_TOOLS.map((tool) => tool.id)).size).toBe(PLANNED_TOOLS.length);
    expect(PLANNED_TOOLS_PATH).toBe('/tools#planned');
  });

  it('carry a name and a description and nothing else: no figure, status, address or button', () => {
    for (const tool of PLANNED_TOOLS) {
      expect(Object.keys(tool).sort(), tool.id).toEqual(['area', 'id', 'summary', 'title']);
      // A percentage, an amount of money or a measured quantity would be a figure.
      expect(tool.summary, tool.id).not.toMatch(/%|\$|\d+\s?(?:ms|s|MB|GB)\b|\d{2,}/);
      // What the tool will do, never an instruction to use it ("Upload…", "Scan your…").
      expect(tool.summary, tool.id).toMatch(/^Will /);
      expect(tool.summary, tool.id).not.toMatch(/\byour?\b/i);
    }
  });

  it('are none of the tools that work', () => {
    const working = new Set(toolsIndex.map((tool) => tool.id));
    expect(PLANNED_TOOLS.filter((tool) => working.has(tool.id))).toEqual([]);
  });
});

describe('the invented figures and dead buttons', () => {
  const sources = publicSources();

  it('reads a plausible set of public files', () => {
    expect(sources.length).toBeGreaterThan(300);
    expect(sources).toContain('data/tools/plannedTools.js');
  });

  it.each(INVENTED)('"%s" is in no public file', (words) => {
    const found = sources.filter((path) => SOURCES[`/src/${path}`].includes(words));
    expect(found).toEqual([]);
  });

  it('are not brought back by a page of their own', () => {
    expect(sources).not.toContain('pages/finops/ToolsPage.jsx');
    expect(sources).not.toContain('pages/github/ToolsPage.jsx');
    expect(sources).not.toContain('pages/shared/ToolConceptCard.jsx');
  });
});
