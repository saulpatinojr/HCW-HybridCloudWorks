/**
 * Every provider's built-in reference designs, read from the
 * `staticBlueprints` each `pages/<provider>/architecture-blueprints.js`
 * exports. That array is the one the provider's designs page draws and the
 * one the pre-renderer counts for the sitemap, so a count taken here is a
 * count of what the page shows.
 *
 * Eager: the counts are needed for the first render, which the pre-renderer
 * captures. Each module is plain data, a few kilobytes in all.
 */
const BLUEPRINT_MODULES = import.meta.glob('/src/pages/*/architecture-blueprints.js', {
  eager: true,
  import: 'staticBlueprints',
});

/** `{ aws: [...], azure: [...], ... }`, providers in path order. */
export const BLUEPRINTS_BY_PROVIDER = Object.freeze(
  Object.fromEntries(
    Object.entries(BLUEPRINT_MODULES)
      .map(([file, blueprints]) => [file.split('/').at(-2), blueprints || []])
      .sort(([a], [b]) => a.localeCompare(b))
  )
);
