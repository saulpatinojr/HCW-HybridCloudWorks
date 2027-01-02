/**
 * The list of tools the Tools page and the homepage strip show
 * (data/tools/toolsIndex.js): what is on it, what is kept off it, and that the
 * two hand-written rows still say what their own pages say.
 */
import { describe, expect, it } from 'vitest';
import { addonPanePath, addons, availableAddons } from '@/data/addons/catalogue';
import { staticRoutes } from '@/lib/routeFactory';
import * as agentPacksPage from '@/pages/tools/AgentPacksPage';
import * as landingZonePage from '@/pages/tools/LandingZonePage';
import * as comparisonPage from '@/pages/tools/ComparisonPage';
import {
  ASSESS_NOTE,
  BUILT_IN_TOOLS,
  TOOL_GROUPS,
  TOOLS_INDEX_PATH,
  addonToolRows,
  assessmentTools,
  toolsInGroup,
  toolsIndex,
} from './toolsIndex';

/** A made-up AddOn row, for the cases the real catalogue does not have today. */
const exampleAddon = (overrides = {}) => ({
  id: 'example-tool',
  title: 'Example tool',
  summary: 'An example summary.',
  status: 'available',
  ...overrides,
});

describe('the tools list', () => {
  it('lists seven tools today: the three built into the site, then the four assessment tools', () => {
    expect(toolsIndex.map((tool) => tool.path)).toEqual([
      '/tools/agent-packs',
      '/tools/landing-zone',
      '/tools/comparison',
      '/tools/migration',
      '/tools/network-assessment',
      '/tools/cloud-assessment',
      '/tools/cloud-crawler',
    ]);
  });

  it('has three groups, AI then Design then Assess, and puts every tool in one of them', () => {
    expect(TOOL_GROUPS.map((group) => group.heading)).toEqual(['AI', 'Design', 'Assess']);
    expect(toolsInGroup('ai').map((tool) => tool.id)).toEqual(['agent-packs']);
    expect(toolsInGroup('design').map((tool) => tool.id)).toEqual(['landing-zone', 'comparison']);
    expect(toolsInGroup('assess').map((tool) => tool.id)).toEqual(
      availableAddons.map((addon) => addon.id)
    );
    expect(
      toolsInGroup('ai').length + toolsInGroup('design').length + toolsInGroup('assess').length
    ).toBe(toolsIndex.length);
    expect(assessmentTools).toEqual(toolsInGroup('assess'));
  });

  it('says the upload-only, two-hour note of the Assess group and of no other', () => {
    expect(TOOL_GROUPS.find((group) => group.id === 'assess').note).toBe(ASSESS_NOTE);
    expect(TOOL_GROUPS.find((group) => group.id === 'ai').note).toBeNull();
    expect(TOOL_GROUPS.find((group) => group.id === 'design').note).toBeNull();
    // The note is true because each assessment tool's own summary says so.
    for (const addon of availableAddons) {
      expect(addon.summary, addon.id).toContain('Nothing you upload is kept beyond two hours.');
    }
  });

  it('takes each assessment tool’s title, summary and address from the catalogue', () => {
    for (const addon of availableAddons) {
      const row = toolsIndex.find((tool) => tool.id === addon.id);
      expect(row, addon.id).toMatchObject({
        title: addon.title,
        summary: addon.summary,
        path: addonPanePath(addon),
        labEdition: true,
        hasSampleData: true,
      });
    }
  });

  it('marks neither built-in tool as a lab edition or as having sample data', () => {
    for (const tool of BUILT_IN_TOOLS) {
      expect(tool.labEdition, tool.id).toBe(false);
      expect(tool.hasSampleData, tool.id).toBe(false);
    }
  });

  it('leaves out an AddOn that is still coming', () => {
    const rows = addonToolRows([
      exampleAddon(),
      exampleAddon({ id: 'example-later', title: 'Example later', status: 'coming' }),
    ]);
    expect(rows.map((row) => row.id)).toEqual(['example-tool']);
    expect(rows[0].path).toBe('/tools/example-tool');
    // And every catalogue row that is not available today is off the real list.
    for (const addon of addons.filter((row) => row.status !== 'available')) {
      expect(toolsIndex.some((tool) => tool.id === addon.id)).toBe(false);
    }
  });

  it('leaves out the two placeholder pages that only say Coming Soon', () => {
    const paths = toolsIndex.map((tool) => tool.path);
    expect(paths).not.toContain(staticRoutes.resources);
    expect(paths).not.toContain(staticRoutes.decisions);
  });

  it('gives every tool a different address, each under the Tools page’s own', () => {
    const paths = toolsIndex.map((tool) => tool.path);
    expect(new Set(paths).size).toBe(paths.length);
    expect(TOOLS_INDEX_PATH).toBe(staticRoutes.tools);
    for (const path of paths) expect(path.startsWith(`${TOOLS_INDEX_PATH}/`), path).toBe(true);
  });
});

describe('the built-in rows are copies of what the tools’ own pages say', () => {
  // The list keeps its own copy so that reading it never downloads a tool.
  // These fail when a page's heading or description changes and the copy does not.
  it('Agent Packs', () => {
    const row = BUILT_IN_TOOLS.find((tool) => tool.id === 'agent-packs');
    expect(row.title).toBe(agentPacksPage.PAGE_TITLE);
    expect(row.summary).toBe(agentPacksPage.DESCRIPTION);
    expect(row.path).toBe(staticRoutes.agentPacks);
  });

  it('the Landing Zone Builder', () => {
    const row = BUILT_IN_TOOLS.find((tool) => tool.id === 'landing-zone');
    expect(row.title).toBe(landingZonePage.PAGE_TITLE);
    expect(row.summary).toBe(landingZonePage.DESCRIPTION);
    expect(row.path).toBe(staticRoutes.landingZone);
  });

  it('the cloud pricing comparison', () => {
    const row = BUILT_IN_TOOLS.find((tool) => tool.id === 'comparison');
    expect(row.title).toBe(comparisonPage.PAGE_TITLE);
    expect(row.summary).toBe(comparisonPage.DESCRIPTION);
    expect(row.path).toBe(staticRoutes.comparison);
  });
});
