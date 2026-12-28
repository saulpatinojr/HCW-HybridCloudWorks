/**
 * The deep dives of the architecture designs in `../architectures.js`: each
 * service, the Well-Architected assessment, the Terraform and the cost.
 *
 * One folder per design, `<provider>/<slug>/`, with `details.js` and the
 * Terraform it shows, `main.tf`. They are long, so a page loads only its own
 * and only when it is opened. Which designs have one is known at once, so the
 * page can offer the sections before they arrive.
 *
 * What each field means, and how to add one: docs/content/design-details.md.
 */
const LOADERS = import.meta.glob('./*/*/details.js', { import: 'default' });

const pathOf = (provider, slug) => `./${provider}/${slug}/details.js`;

/** Every design with details, as `{ provider, slug }`. */
export const DETAILED_DESIGNS = Object.keys(LOADERS).map((path) => {
  const [, provider, slug] = path.split('/');
  return { provider, slug };
});

export function hasDesignDetails(provider, slug) {
  return Object.hasOwn(LOADERS, pathOf(provider, slug));
}

/** The details of a design, or null when it has none. */
export async function loadDesignDetails(provider, slug) {
  return hasDesignDetails(provider, slug) ? LOADERS[pathOf(provider, slug)]() : null;
}
