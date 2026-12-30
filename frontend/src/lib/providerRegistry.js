/**
 * The one list of the site's providers: which there are, the order they are
 * shown in, what each is called and which group it belongs to.
 *
 * WHY THIS FILE EXISTS. Until 2026-12-30 the home page, the search list, the
 * Learn index, the labs pages and the router each kept a list of their own.
 * They disagreed: the home page called Terraform, Docker and Ansible "service
 * providers" while the search list gave that name to GitHub and FinOps, the
 * nine came in four different orders (the router's, the home page strip's,
 * the search list's and the one under "Quick Access Hubs"), and Google Cloud
 * was spelled four ways. The spellings a visitor sees are kept as they were,
 * each as a named field of this list, so they are at least written in one
 * place. Every place that lists providers now reads this file, and
 * providerRegistry.guard.test.js fails when a provider list is typed
 * anywhere else under `src`.
 *
 * WHAT GOES HERE AND WHAT DOES NOT. Here: the id (the first part of a
 * provider's address), the short name, the full name and the group. Not
 * here: anything one page alone needs about a provider (a description, a
 * logo, a feed, a colour). That stays with the page, keyed by the id.
 *
 * THE GROUPS are the three the home page's provider strip has described
 * since 2026-09-28 (components/home/providerGuide.js): cloud providers,
 * framework providers and service providers.
 *
 * Plain data with no imports, so a build script can read it in Node.
 */

/** The three groups, in the order they are shown. */
export const PROVIDER_GROUPS = Object.freeze([
  Object.freeze({ id: 'cloud', label: 'Cloud Provider', title: 'Cloud Providers' }),
  Object.freeze({ id: 'framework', label: 'Framework Provider', title: 'Framework Providers' }),
  Object.freeze({ id: 'service', label: 'Service Provider', title: 'Service Providers' }),
]);

/**
 * One provider. Three places show a provider under words of their own, and
 * those words are kept as they were: `tile` is the home page strip's tile
 * and the note on the home page's latest articles, `listed` is the name
 * under "Quick Access Hubs" and in the search list, and `stripName` is the
 * name the strip's website link is read out with. Each is the short or full
 * name unless given here.
 */
const provider = (id, label, name, group, { tile, listed, stripName } = {}) =>
  Object.freeze({
    id,
    label,
    name,
    group,
    tileLabel: tile ?? label,
    listLabel: listed ?? label,
    stripName: stripName ?? name,
  });

/**
 * Every provider, in the one order the site shows them: group by group, and
 * within a group as the home page's strip has them.
 *
 * `label` is the short name ("AWS"), `name` the full one ("Amazon Web
 * Services").
 */
export const PROVIDERS = Object.freeze([
  provider('azure', 'Azure', 'Microsoft Azure', 'cloud'),
  provider('aws', 'AWS', 'Amazon Web Services', 'cloud'),
  provider('gcp', 'Google Cloud', 'Google Cloud', 'cloud', {
    tile: 'GCP',
    listed: 'Google Cloud (GCP)',
  }),
  provider('vmware', 'VMware', 'VMware by Broadcom', 'cloud'),
  provider('github', 'GitHub', 'GitHub', 'framework'),
  provider('finops', 'FinOps', 'FinOps Foundation', 'framework'),
  provider('terraform', 'Terraform', 'HashiCorp Terraform', 'service', { stripName: 'Terraform' }),
  provider('docker', 'Docker', 'Docker', 'service'),
  provider('ansible', 'Ansible', 'Red Hat Ansible', 'service'),
]);

/** The ids alone, in the same order: `['azure', 'aws', …]`. */
export const PROVIDER_IDS = Object.freeze(PROVIDERS.map((entry) => entry.id));

/** Each provider's short name by id: `{ azure: 'Azure', gcp: 'Google Cloud', … }`. */
export const PROVIDER_LABELS = Object.freeze(
  Object.fromEntries(PROVIDERS.map((entry) => [entry.id, entry.label]))
);

/** The home page strip's word for each provider by id: `{ gcp: 'GCP', … }`. */
export const PROVIDER_TILE_LABELS = Object.freeze(
  Object.fromEntries(PROVIDERS.map((entry) => [entry.id, entry.tileLabel]))
);

/** Each group with its providers, in order. */
export const PROVIDERS_BY_GROUP = Object.freeze(
  PROVIDER_GROUPS.map((group) =>
    Object.freeze({
      ...group,
      providers: Object.freeze(PROVIDERS.filter((entry) => entry.group === group.id)),
    })
  )
);

/** The short name for an id, or the id itself for one this list does not have. */
export function providerLabel(id) {
  return PROVIDER_LABELS[id] ?? String(id ?? '');
}

/** Where an id stands in the one order; an id this list does not have comes last. */
export function providerPlace(id) {
  const place = PROVIDER_IDS.indexOf(id);
  return place === -1 ? PROVIDER_IDS.length : place;
}
