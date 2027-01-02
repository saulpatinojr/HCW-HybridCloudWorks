/**
 * The list of tools the site shows a visitor: the Tools page (`/tools`,
 * pages/tools/ToolsIndexPage.jsx) and the "Assessment tools" strip on the
 * homepage (components/home/ToolsStrip.jsx) both read it, so the two cannot
 * list different things.
 *
 * PURE DATA, AND SMALL ON PURPOSE. A visitor downloads this file to read a
 * list, so it imports only the AddOn catalogue (an AddOn is an independently
 * built tool the site shows in a pane at `/tools/<id>`). It must never import
 * a tool's own page: that would make the visitor download the whole tool to
 * read its name. The two tools built into the site are therefore written out
 * by hand below, and toolsIndex.test.js fails when their title or description
 * stops matching what their own pages say.
 *
 * WHAT IS LISTED. The tools under `/tools` that work today (a provider's own
 * tools page, such as `/terraform/tools`, is reached from that provider): the
 * two built-in ones, and every
 * AddOn whose catalogue row is `available`. An AddOn marked `coming` is left
 * out, and so are the two placeholder pages (`/tools/resources` and
 * `/tools/decisions`), which only say "Coming Soon". Tools that are planned
 * and not built are a separate list, plannedTools.js.
 *
 * EVERY STRING HERE IS VISITOR COPY and names nothing behind the site;
 * public-copy.test.js scans this directory.
 */
import { addonPanePath, addons } from '../addons/catalogue';

/** The address of the Tools page itself. */
export const TOOLS_INDEX_PATH = '/tools';

/** The chip on a lab edition's card, and the longer words that explain it. */
export const LAB_EDITION_LABEL = 'Lab edition';
export const LAB_EDITION_MEANING = 'A learning tool, not a production service';

/** Shown on a card whose tool brings its own sample data. */
export const SAMPLE_DATA_SENTENCE =
  'Includes sample data, so you can try it without your own files.';

/** True of the assessment tools only: each reads an uploaded file and nothing else. */
export const ASSESS_NOTE =
  'The assessment tools read a file you upload, never your cloud account, and keep nothing beyond two hours.';

/** The groups, in the order the page shows them. */
export const TOOL_GROUPS = Object.freeze([
  Object.freeze({ id: 'ai', heading: 'AI', note: null }),
  Object.freeze({ id: 'design', heading: 'Design', note: null }),
  Object.freeze({ id: 'assess', heading: 'Assess', note: ASSESS_NOTE }),
]);

/**
 * The tools built into the site. `title` and `summary` are copies of what
 * each tool's own page says (its heading and its description); the test
 * compares them, so change the page and this row together.
 */
export const BUILT_IN_TOOLS = Object.freeze([
  Object.freeze({
    id: 'agent-packs',
    group: 'ai',
    title: 'Agent Packs',
    summary:
      'Browse specialist agent packs, inspect their core agents, instructions and skills in the browser, and install them with APM or download a release archive from GitHub.',
    path: '/tools/agent-packs',
    labEdition: false,
    hasSampleData: false,
  }),
  Object.freeze({
    id: 'landing-zone',
    group: 'design',
    title: 'Landing Zone Builder',
    summary:
      'Assemble an Azure landing zone component by component, read what each part is for, watch the diagram redraw, and download the Terraform it becomes, based on HashiCorp’s validated pattern “Use Terraform to build an Azure landing zone” and the Azure Verified Modules it uses.',
    path: '/tools/landing-zone',
    labEdition: false,
    hasSampleData: false,
  }),
  Object.freeze({
    id: 'comparison',
    group: 'design',
    title: 'Cloud pricing comparison',
    summary:
      'List prices for the same service shape on AWS, Azure and Google Cloud, side by side, per region and refreshed daily from each provider’s public price list.',
    path: '/tools/comparison',
    labEdition: false,
    hasSampleData: false,
  }),
]);

/**
 * The rows for a list of AddOn catalogue rows: one per `available` row, in the
 * order given. Every AddOn is a lab edition and offers sample data in its pane.
 */
export function addonToolRows(addonRows) {
  return addonRows
    .filter((addon) => addon.status === 'available')
    .map((addon) =>
      Object.freeze({
        id: addon.id,
        group: 'assess',
        title: addon.title,
        summary: addon.summary,
        path: addonPanePath(addon),
        labEdition: true,
        hasSampleData: true,
      })
    );
}

/** Every tool the site lists, built-in ones first, then the AddOns in catalogue order. */
export const toolsIndex = Object.freeze([...BUILT_IN_TOOLS, ...addonToolRows(addons)]);

/** The rows of one group, in list order. */
export function toolsInGroup(groupId, rows = toolsIndex) {
  return rows.filter((tool) => tool.group === groupId);
}

/** The assessment tools: what the homepage strip shows. */
export const assessmentTools = Object.freeze(toolsInGroup('assess'));
