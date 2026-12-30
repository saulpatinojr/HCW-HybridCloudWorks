/**
 * Every design on the site as one list, for the Designs page (`/designs`).
 *
 * NO SECOND LIST, AND NO SECOND RULE. The designs come from the two places
 * each provider's own designs page reads: the designs kept in the
 * repository (`staticBlueprints`, gathered in data/blueprintCatalogue.js)
 * and the published ones the content API returns. Each provider's published
 * designs are read with the same function its own page uses, so a design
 * has the same kind, level and link on both pages and none is left out:
 *
 *   - AWS and Azure: `providerBlueprints`, and the older collection when
 *     the current one has nothing for that provider;
 *   - Google Cloud and FinOps: `galleryBlueprints`, with the page's own
 *     kinds (./architecture/galleryPages);
 *   - VMware: `vmwareDesignItems`.
 *
 * One thing follows from that. The AWS, Azure, Google Cloud and FinOps
 * pages each show a published design that names no provider, so this list
 * shows it under each of the four as well, each time linking to that
 * provider's address for it.
 */
import { BLUEPRINTS_BY_PROVIDER } from '@/data/blueprintCatalogue';
import { PROVIDER_IDS, providerLabel } from '@/lib/providerRegistry';
import {
  galleryBlueprints,
  providerBlueprints,
  vmwareDesignItems,
} from '@/pages/shared/architecture/blueprintModel';
import { GALLERY_PAGES } from '@/pages/shared/architecture/galleryPages';

/** The providers whose page reads the older collection when the current one has nothing for it. */
export const OLDER_COLLECTION_PROVIDERS = Object.freeze(['aws', 'azure']);

/** A reader for a provider whose page falls back to the older collection. */
const withOlder =
  (provider) =>
  ({ current, older }) => {
    const now = providerBlueprints(current, provider);
    return now.length > 0 ? now : providerBlueprints(older, provider);
  };

/** A reader for a provider whose page is the shared gallery. */
const gallery =
  (provider) =>
  ({ current }) =>
    galleryBlueprints(current, provider, GALLERY_PAGES[provider]);

/**
 * How each provider's own designs page reads its published designs. A
 * provider with no designs page has no entry and no published design here.
 */
const PUBLISHED_READERS = Object.freeze({
  aws: withOlder('aws'),
  azure: withOlder('azure'),
  gcp: gallery('gcp'),
  finops: gallery('finops'),
  // The VMware page calls a design's level its complexity.
  vmware: ({ current }) =>
    vmwareDesignItems(current).map((item) => ({ ...item, level: item.complexity })),
});

/**
 * Whether the older collection has to be read: when the current one has
 * nothing for a provider whose page would then read the older one.
 */
export function needsOlderCollection(current) {
  return OLDER_COLLECTION_PROVIDERS.some(
    (provider) => providerBlueprints(current, provider).length === 0
  );
}

/** One provider's published designs, as its own page shows them. */
export function publishedDesigns(provider, { current = [], older = [] } = {}) {
  const read = PUBLISHED_READERS[provider];
  return read ? read({ current, older }) : [];
}

/** The designs kept in the repository for one provider. */
export function builtInDesigns(provider, byProvider = BLUEPRINTS_BY_PROVIDER) {
  return byProvider[provider] || [];
}

/**
 * Every design, provider by provider in the site's one order, and within a
 * provider as its own page orders them: published first, then built in.
 */
export function allDesigns(docs = {}, byProvider = BLUEPRINTS_BY_PROVIDER) {
  return PROVIDER_IDS.flatMap((provider) =>
    [...publishedDesigns(provider, docs), ...builtInDesigns(provider, byProvider)].map(
      (design) => ({ ...design, provider })
    )
  );
}

/** The designs split by provider, in order: `[{ provider, label, designs }]`. */
export function designsByProvider(designs) {
  return PROVIDER_IDS.map((provider) => ({
    provider,
    label: providerLabel(provider),
    designs: designs.filter((design) => design.provider === provider),
  })).filter((group) => group.designs.length > 0);
}

/** The categories the designs name, each once, in the order they first appear. */
export function categoriesOf(designs) {
  return [...new Set(designs.map((design) => design.category).filter(Boolean))];
}
