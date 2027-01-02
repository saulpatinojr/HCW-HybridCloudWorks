/**
 * Curated Agent Packs catalog and lazy per-pack file loaders.
 *
 * `catalog.json` holds lightweight metadata for the catalog page so visitors do
 * not download every pack's markdown files up front. Individual pack JSON files
 * in `./packs/*.json` are code-split by Vite via `import.meta.glob` and loaded
 * on demand when a pack is opened.
 */
import catalog from './catalog.json';

const packModules = import.meta.glob('./packs/*.json');

export const AGENT_PACKS_REPO = catalog.repository;
export const AGENT_PACKS_REPO_URL = catalog.repositoryUrl;
export const AGENT_PACK_CATEGORIES = catalog.categories;
export const AGENT_PACKS = catalog.packs;

/** Look up a pack's lightweight catalog summary by slug. */
export function getAgentPackSummary(slug) {
  return AGENT_PACKS.find((pack) => pack.slug === slug) ?? null;
}

/** Lazily load the curated file payload for one pack. */
export async function loadAgentPackDetail(slug) {
  const key = `./packs/${slug}.json`;
  const loader = packModules[key];
  if (!loader) return null;
  const mod = await loader();
  return mod.default ?? mod;
}
