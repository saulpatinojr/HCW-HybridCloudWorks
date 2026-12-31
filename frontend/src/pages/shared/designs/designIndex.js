/**
 * Every design on the site as one list, for the Designs page (`/designs`).
 *
 * NO SECOND LIST, AND NO SECOND RULE. The designs come from the two places
 * each provider's own designs page reads: the designs kept in the
 * repository (`staticBlueprints`, gathered in data/blueprintCatalogue.js)
 * and the published ones the content API returns. Each provider's published
 * designs are read with the same function its own page uses, so a design
 * has the same kind, level and link on both pages:
 *
 *   - AWS and Azure: `providerBlueprints`;
 *   - Google Cloud and FinOps: `galleryBlueprints`, with the page's own
 *     kinds (./architecture/galleryPages);
 *   - VMware: `vmwareDesignItems`.
 *
 * TWO RULES OF THIS PAGE'S OWN, because it is one page for every provider
 * and the same design must not be on it more than once. Both are applied
 * around the shared functions, and the provider pages are as they were.
 *
 *   - A published design that names no provider is left out. The AWS,
 *     Azure, Google Cloud and FinOps pages each show such a design as
 *     their own, so here it would stand under four providers. It stays on
 *     those pages.
 *   - Within one provider, a design that is both published and built in is
 *     one card (`oncePerAddress`).
 */
import { BLUEPRINTS_BY_PROVIDER } from '@/data/blueprintCatalogue';
import { PROVIDER_IDS, providerLabel } from '@/lib/providerRegistry';
import {
  galleryBlueprints,
  providerBlueprints,
  vmwareDesignItems,
} from '@/pages/shared/architecture/blueprintModel';
import { GALLERY_PAGES } from '@/pages/shared/architecture/galleryPages';

/** Whether a published document names a provider, in the fields the provider pages read. */
function namesProvider(doc = {}) {
  return Boolean(doc.cloudProvider || doc['Cloud Provider']);
}

/** The documents that name a provider: the only ones this page lists. */
const named = (docs) => (docs || []).filter(namesProvider);

/** A reader for a provider whose page is its own (AWS and Azure). */
const ownPage = (provider) => (docs) => providerBlueprints(named(docs), provider);

/** A reader for a provider whose page is the shared gallery. */
const gallery = (provider) => (docs) =>
  galleryBlueprints(named(docs), provider, GALLERY_PAGES[provider]);

/**
 * How each provider's own designs page reads its published designs. A
 * provider with no designs page has no entry and no published design here.
 */
const PUBLISHED_READERS = Object.freeze({
  aws: ownPage('aws'),
  azure: ownPage('azure'),
  gcp: gallery('gcp'),
  finops: gallery('finops'),
  // The VMware page calls a design's level its complexity.
  vmware: (docs) => vmwareDesignItems(docs).map((item) => ({ ...item, level: item.complexity })),
});

/**
 * One provider's published designs, as its own page shows them, without the
 * ones that name no provider (see the top of this file).
 */
export function publishedDesigns(provider, docs = []) {
  const read = PUBLISHED_READERS[provider];
  return read ? read(docs) : [];
}

/** The designs kept in the repository for one provider. */
export function builtInDesigns(provider, byProvider = BLUEPRINTS_BY_PROVIDER) {
  return byProvider[provider] || [];
}

/**
 * One provider's designs with each address once. A design's address is its
 * slug under the provider, so two with one slug open the same page. The
 * first is kept, which is the published one: the provider's own page lists
 * it before the built-in one, and both of its cards link to that one
 * address. A design with no slug has no address to match and is kept.
 */
export function oncePerAddress(designs) {
  const seen = new Set();
  return designs.filter((design) => {
    if (!design.slug) return true;
    if (seen.has(design.slug)) return false;
    seen.add(design.slug);
    return true;
  });
}

/**
 * Every design, provider by provider in the site's one order, and within a
 * provider as its own page orders them: published first, then built in,
 * each address once.
 */
export function allDesigns(docs = [], byProvider = BLUEPRINTS_BY_PROVIDER) {
  return PROVIDER_IDS.flatMap((provider) =>
    oncePerAddress([
      ...publishedDesigns(provider, docs),
      ...builtInDesigns(provider, byProvider),
    ]).map((design) => ({ ...design, provider }))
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
