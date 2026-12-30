/**
 * Tools the site describes but has not built. The Tools page (`/tools`,
 * pages/tools/ToolsIndexPage.jsx) lists them under "Planned", at
 * `/tools#planned`.
 *
 * WHY THEY ARE HERE. Until 2026-12-30 these eight were two pages of their
 * own, `/finops/tools` and `/github/tools`, drawn as if they worked: each
 * card had example figures nobody measured and buttons that did nothing.
 * Those pages are gone and their old addresses lead here. What is kept is
 * each tool's name and what it will do, never an instruction to use it.
 *
 * A ROW HAS NO FIGURE, NO STATUS AND NO ADDRESS, because a planned tool has
 * none of them; plannedTools.test.js fails when a row gains one. When a tool
 * is built it leaves this list and joins data/tools/toolsIndex.js.
 *
 * EVERY STRING HERE IS VISITOR COPY and names nothing behind the site;
 * public-copy.test.js scans this directory.
 */

/** The address of the list on the Tools page. */
export const PLANNED_TOOLS_ID = 'planned';
export const PLANNED_TOOLS_PATH = `/tools#${PLANNED_TOOLS_ID}`;

/** The heading, the label on each card, and the sentence under the heading. */
export const PLANNED_HEADING = 'Planned';
export const PLANNED_LABEL = 'Planned';
export const PLANNED_NOTE = 'These tools are not built yet. Each line says what the tool will do.';

const planned = (id, area, title, summary) => Object.freeze({ id, area, title, summary });

export const PLANNED_TOOLS = Object.freeze([
  planned(
    'focus-schema-validator',
    'FinOps',
    'FOCUS 1.4 Schema Validator',
    'Will validate billing data against the FinOps Open Cost & Usage Specification (FOCUS) 1.4 schema and report type mismatches and missing mandatory columns.'
  ),
  planned(
    'zombie-resource-hunter',
    'FinOps',
    'Zombie Resource Hunter',
    'Will scan connected cloud accounts for detached volumes, unassociated IPs and idle load balancers, and write remediation scripts.'
  ),
  planned(
    'unit-economics-simulator',
    'FinOps',
    'Unit Economics Simulator',
    'Will model future costs from business metrics such as cost per transaction or cost per active user, with sliders to try scaling scenarios.'
  ),
  planned(
    'cloud-bill-decoder',
    'FinOps',
    'Cloud Bill Decoder',
    'Will read a billing export file (CSV) and explain its cost drivers, support charges and unfamiliar SKUs in plain language.'
  ),
  planned(
    'workflow-linter',
    'GitHub',
    'Workflow Linter',
    'Will check a workflow file for valid YAML and common best practices.'
  ),
  planned(
    'secret-scanner',
    'GitHub',
    'Secret Scanner',
    'Will simulate finding a leaked secret in a repository.'
  ),
  planned(
    'action-runner-estimator',
    'GitHub',
    'Action Runner Estimator',
    'Will estimate what a workflow costs and how long it takes.'
  ),
  planned(
    'dependency-graph',
    'GitHub',
    'Dependency Graph',
    'Will draw what a repository depends on, one node for each package.'
  ),
]);
