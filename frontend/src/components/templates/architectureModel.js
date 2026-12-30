// Plain-data helpers for ArchitectureDetailTemplate: which design to show,
// which deep-dive tabs have something in them, and where each landing pane
// leads.

import { assessmentName } from '@/config/wellArchitectedPillars';
import { designDiagram } from '@/data/designDiagrams';
import { labById } from '@/data/labs/catalogue';

function hasText(value) {
  return Boolean(value) && String(value).trim() !== '';
}

export function hasNonEmptyList(list) {
  return Array.isArray(list) && list.some(hasText);
}

function nonEmptyArray(list) {
  return Array.isArray(list) && list.length > 0;
}

// `list` with `keep` applied, or an empty list when it is not a list at all.
function listOf(list, keep = Boolean) {
  return Array.isArray(list) ? list.filter(keep) : [];
}

// Both spellings the backend reads: the RSS import writes 'Cloud Provider',
// a manual submission writes cloudProvider (functions/src/lib/content/inspect.js).
function providerOf(item) {
  return String(item?.cloudProvider || item?.['Cloud Provider'] || item?.provider || '')
    .trim()
    .toLowerCase();
}

// The design to show: the built-in one, refreshed by the API's copy when the
// API's copy is an architecture for this provider.
export function resolveArchitecture(item, staticData, providerKey) {
  const itemProvider = providerOf(item);
  // An API design with no provider at all (the API keeps such designs as
  // unattributed) is shown only where this provider has a built-in design of
  // the same address, which it then refreshes. Otherwise it would show under
  // every provider's heading, VMware included (Copilot review of #1624).
  const providerMatches = itemProvider ? itemProvider === providerKey : Boolean(staticData);
  const isArchitecture = Boolean(item) && String(item.type || '').toLowerCase() === 'architecture';
  const dynamicArchitecture = isArchitecture && providerMatches ? item : null;
  return dynamicArchitecture ? { ...staticData, ...dynamicArchitecture } : staticData;
}

function isCostTrap(trap) {
  return Boolean(trap) && Boolean(trap.service || trap.trap || trap.mitigation);
}

function isBreakdownRow(row) {
  return Boolean(row) && Boolean(row.item || row.label || row.category);
}

function overviewSection(architecture) {
  const overviewContent = architecture?.overviewHtml || architecture?.overview || '';
  const specComponents = listOf(architecture?.technicalSpecs?.components);
  const specPatterns = listOf(architecture?.technicalSpecs?.patterns);
  const whenNotToUse = listOf(architecture?.whenNotToUse, hasText);
  const hasWhenNotToUse = whenNotToUse.length > 0;
  const hasSpecs = specComponents.length > 0 || specPatterns.length > 0;
  return {
    overviewContent,
    specComponents,
    specPatterns,
    whenNotToUse,
    hasWhenNotToUse,
    hasOverview: Boolean(String(overviewContent).trim() || hasSpecs || hasWhenNotToUse),
  };
}

function implementationSection(architecture) {
  const deploymentSteps = listOf(architecture?.deploymentSteps, hasText);
  const terraformCode = hasText(architecture?.terraformCode) ? architecture.terraformCode : '';
  // Only a lab the labs pages list: a held-back lab, or an id the catalogue
  // does not have, gets no card, so the button never leads to a dead end.
  const hasLab =
    hasText(architecture?.interactiveLabId) &&
    labById(architecture.interactiveLabId)?.status === 'available';
  return {
    deploymentSteps,
    terraformCode,
    hasLab,
    hasImplementation: Boolean(terraformCode || deploymentSteps.length > 0 || hasLab),
  };
}

function costSection(architecture) {
  const estimatedMonthly =
    architecture?.costAnalysis?.estimatedMonthly || architecture?.estimatedCost || '';
  const costOptimizations = listOf(architecture?.costAnalysis?.optimizations);
  const costBreakdown = listOf(architecture?.costAnalysis?.breakdown, isBreakdownRow);
  const finopsCostTraps = listOf(architecture?.finopsCostTraps, isCostTrap);
  const hasFinopsCostTraps = finopsCostTraps.length > 0;
  const hasLists = costOptimizations.length > 0 || costBreakdown.length > 0;
  return {
    estimatedMonthly,
    costOptimizations,
    costBreakdown,
    finopsCostTraps,
    hasFinopsCostTraps,
    hasCost: Boolean(String(estimatedMonthly).trim() || hasLists || hasFinopsCostTraps),
  };
}

// An assessment the page can draw: checklist lines, or the scores a design
// stored from the admin carries. Anything else would open an empty section.
function hasAssessment(waf) {
  return nonEmptyArray(waf?.checklist) || nonEmptyArray(waf?.pillars);
}

// Everything the deep-dive tabs show, and which tabs have content. While the
// long part of a design is still loading (`pending`), its tabs are there
// already, so they do not jump in under the reader's hand. `details` is that long
// part (`src/data/designDetails`); a design from the admin has none.
export function deepDiveSections(
  architecture,
  { details = null, pending = false, provider = '' } = {}
) {
  const serviceDetails = listOf(details?.serviceDetails);
  const implementation = implementationSection(architecture);
  const cost = costSection(architecture);
  const sections = {
    ...overviewSection(architecture),
    ...implementation,
    ...cost,
    serviceDetails,
    // Why a finished design has no Terraform or no cost, in the reader's words.
    leftOut: details?.leftOut ?? {},
    // What was checked is said of the code that was, not of one typed in the admin.
    terraformChecked:
      details?.terraformCode === implementation.terraformCode ? details.terraformChecked : '',
    hasServices: pending || serviceDetails.length > 0,
    hasWaf: pending || hasAssessment(architecture?.waf),
    hasImplementation: pending || implementation.hasImplementation,
    hasCost: pending || cost.hasCost,
  };
  sections.availableTabs = [
    sections.hasOverview && { value: 'overview', label: 'Overview' },
    sections.hasServices && { value: 'services', label: 'Services' },
    sections.hasWaf && { value: 'security', label: assessmentName(provider) },
    sections.hasImplementation && { value: 'build', label: 'Build it' },
    sections.hasCost && { value: 'cost', label: 'Cost' },
  ].filter(Boolean);
  return sections;
}

// The tab a link's `#part` opens, or '' for a part that is not in the tabs.
// Every tab's own name works (`#cost`), and `#service-<id>` is one service.
export function tabOfHash(hash, availableTabs) {
  const part = String(hash || '').replace(/^#/, '');
  const wanted = part.startsWith('service-') ? 'services' : part;
  return availableTabs.some(({ value }) => value === wanted) ? wanted : '';
}

const door = (part, label) => ({ to: `#${part}`, label });

// Where each landing pane leads: to its own part of the page, or, when the
// design has no such part, to the overview. A pane with nowhere to go has no
// door. The outcome has two: how to build it, and what it costs.
export function paneDoors(sections, hasWalkThrough) {
  const overview = sections.hasOverview ? [door('overview', 'Read the overview')] : [];
  const outcome = [
    sections.hasImplementation && door('build', 'How to build it'),
    sections.hasCost && door('cost', 'What it costs'),
  ].filter(Boolean);
  return {
    'how-it-works': hasWalkThrough ? [door('how-it-works', 'Walk through it')] : overview,
    'key-services': sections.hasServices ? [door('services', 'See each service')] : overview,
    security: sections.hasWaf ? [door('security', 'See the assessment')] : overview,
    outcome: outcome.length > 0 ? outcome : overview,
  };
}

function howItWorksPane(architecture) {
  if (hasNonEmptyList(architecture.howItWorks)) return architecture.howItWorks;
  if (Array.isArray(architecture.topology?.stages)) {
    return architecture.topology.stages.map((s) => s.subtitle).filter(Boolean);
  }
  return [];
}

function keyServicesPane(architecture, specComponents) {
  if (nonEmptyArray(architecture.keyServices)) return architecture.keyServices;
  if (nonEmptyArray(architecture.services)) return architecture.services;
  return specComponents.map((name) => ({ name, role: '' }));
}

// What the four landing panes show, each falling back to the deep-dive data
// when the design has no pane-specific list.
export function landingPanes(architecture, specComponents, specPatterns) {
  return {
    howItWorks: howItWorksPane(architecture),
    keyServices: keyServicesPane(architecture, specComponents),
    practices: hasNonEmptyList(architecture.practices) ? architecture.practices : specPatterns,
  };
}

// The drawn diagram of a built-in design, or null. Its numbers are the lines of
// "How it works", so a design whose steps were rewritten in the admin and no
// longer count the same shows its topology strip instead of wrong numbers. A
// diagram uploaded in the admin (`diagramUrl`) wins over the drawn one.
export function drawnDiagram({ architecture, staticData, providerKey, slug, panes }) {
  if (architecture.diagramUrl || !staticData) return null;
  const diagram = designDiagram(providerKey, slug);
  return diagram?.steps.length === panes.howItWorks.length ? diagram : null;
}

// The one-line promise shown on the landing frame (undefined when none).
export function architecturePromise(architecture) {
  return architecture.promise || architecture.summary || architecture.description;
}

// The same line for meta tags and sharing, never undefined.
export function architectureSummary(architecture) {
  return architecturePromise(architecture) || '';
}

export function hotspotsOf(architecture) {
  return architecture?.hotspots || [];
}

// Category and complexity, when set, as badges on the landing frame.
export function landingBadges(architecture) {
  return [
    architecture.category && { label: architecture.category, variant: 'default' },
    architecture.complexity && { label: architecture.complexity, variant: 'secondary' },
  ].filter(Boolean);
}
