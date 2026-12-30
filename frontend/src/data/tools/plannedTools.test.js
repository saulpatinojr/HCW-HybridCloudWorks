/**
 * A planned tool is a name and what it is meant to do, and nothing that reads
 * as a working tool: no figure, no status, no address.
 *
 * Until 2026-12-30 `/finops/tools` and `/github/tools` showed these tools
 * with usage figures nobody measured ("Calls this month 45,231") and buttons
 * that did nothing. The last test holds that those words are in no public
 * file any more.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLANNED_TOOLS, PLANNED_TOOLS_PATH } from './plannedTools';
import { toolsIndex } from './toolsIndex';

const SRC = join(process.cwd(), 'src');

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

function walkFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walkFiles(path) : [path];
  });
}

/** Every public source file: pages, components and data, without tests and the admin portal. */
const publicSources = () =>
  ['pages', 'components', 'data']
    .flatMap((root) => walkFiles(join(SRC, root)))
    .map((path) => relative(SRC, path).replace(/\\/g, '/'))
    .filter((path) => /\.(?:jsx?|tsx?)$/.test(path))
    .filter((path) => !/\.(?:test|spec)\.|\.fixture\./.test(path))
    .filter((path) => !/^(?:pages|components)\/admin\//.test(path));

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
    const found = sources.filter((path) => readFileSync(join(SRC, path), 'utf8').includes(words));
    expect(found).toEqual([]);
  });

  it('are not brought back by a page of their own', () => {
    expect(sources).not.toContain('pages/finops/ToolsPage.jsx');
    expect(sources).not.toContain('pages/github/ToolsPage.jsx');
    expect(sources).not.toContain('pages/shared/ToolConceptCard.jsx');
  });
});
