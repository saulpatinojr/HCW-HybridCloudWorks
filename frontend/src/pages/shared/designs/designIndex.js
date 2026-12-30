/**
 * Every design on the site as one list, for the Designs page (`/designs`).
 *
 * NO SECOND LIST. The designs come from the two places each provider's own
 * designs page reads: the designs kept in the repository
 * (`staticBlueprints`, gathered in data/blueprintCatalogue.js) and the
 * published ones the content API returns. A published design is read the
 * way the provider pages read it (`toBlueprint`).
 */
import { BLUEPRINTS_BY_PROVIDER } from '@/data/blueprintCatalogue';
import { PROVIDER_IDS, providerLabel, providerPlace } from '@/lib/providerRegistry';
import { canonicalDocProvider, isCanonicalProvider } from '@/lib/providers';
import { toBlueprint } from '@/pages/shared/architecture/blueprintModel';

/** The designs kept in the repository, each with the provider it belongs to. */
export function builtInDesigns(byProvider = BLUEPRINTS_BY_PROVIDER) {
  return PROVIDER_IDS.flatMap((provider) =>
    (byProvider[provider] || []).map((design) => ({ ...design, provider }))
  );
}

/**
 * The published designs that have a page to open: one that names a provider
 * the site serves and has a slug (the last part of its address). A provider's
 * own page also shows a published design that names no provider; this list
 * leaves it out, because it has no one address to link to.
 */
export function publishedDesigns(docs = []) {
  return (docs || [])
    .map((doc) => ({ ...toBlueprint(doc), provider: canonicalDocProvider(doc) }))
    .filter((design) => design.slug && isCanonicalProvider(design.provider));
}

/**
 * Published designs first, then the built-in ones, each address once, in the
 * site's one provider order.
 */
export function allDesigns(docs = [], byProvider = BLUEPRINTS_BY_PROVIDER) {
  const seen = new Set();
  const designs = [];
  for (const design of [...publishedDesigns(docs), ...builtInDesigns(byProvider)]) {
    const key = `${design.provider}/${design.slug || design.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    designs.push(design);
  }
  return designs.sort((a, b) => providerPlace(a.provider) - providerPlace(b.provider));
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
