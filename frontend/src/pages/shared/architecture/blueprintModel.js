/**
 * How a published design is read by the "architecture designs" pages, so that
 * one from the content API and one from a page's own `architecture-blueprints.js`
 * have the same shape. The page itself is ./DesignGallery.
 */

/** The first value that is set and not empty, or null when none is. */
export function firstPresent(...values) {
  for (const value of values) {
    if (value !== undefined && value !== null && value !== '') {
      return value;
    }
  }
  return null;
}

/**
 * A published design, as the Google Cloud and FinOps galleries show it.
 * `defaults` holds the page's own fallbacks: { category, icon }.
 */
export function mapDynamicBlueprint(doc, index, normalizeCategory, defaults) {
  const category = normalizeCategory(firstPresent(doc.category, doc.Category, defaults.category));
  return {
    id: firstPresent(doc.id, doc.slug, doc.Slug, `dynamic-${index}`),
    icon: firstPresent(doc.icon, defaults.icon),
    category,
    title: firstPresent(doc.title, doc.Title, 'Untitled Blueprint'),
    description: firstPresent(doc.summary, doc.Summary, doc.description, ''),
    rpo: firstPresent(doc.rpo, doc.RPO, 'N/A'),
    rto: firstPresent(doc.rto, doc.RTO, 'N/A'),
    level: firstPresent(doc.level, doc.complexity, 'Production'),
    cost: firstPresent(doc.costAnalysis?.estimatedMonthly, doc.cost, 'TBD'),
    featured: doc.featured === true || doc.Featured === true,
    waf: firstPresent(doc.waf, doc.wellArchitectedScore, 90),
    slug: firstPresent(doc.slug, doc.Slug),
  };
}

/** Whether a published document belongs to this provider's page. */
export function isProviderDoc(doc, provider) {
  return (doc.cloudProvider || doc['Cloud Provider'] || provider).toLowerCase() === provider;
}

function levelFor(complexity) {
  if (complexity === 'High') return '400';
  if (complexity === 'Medium') return '300';
  return '200';
}

/** A published design, as the AWS and Azure galleries show it. */
export function toBlueprint(doc) {
  return {
    icon: firstPresent(doc.icon, 'architecture'),
    category: firstPresent(doc.category, 'General'),
    title: firstPresent(doc.title, doc.Title, 'Untitled Blueprint'),
    slug: doc.slug,
    description: firstPresent(doc.summary, doc.Summary, doc.description, ''),
    rpo: firstPresent(doc.rpo, doc.RPO, 'N/A'),
    rto: firstPresent(doc.rto, doc.RTO, 'N/A'),
    level: firstPresent(doc.level, levelFor(doc.complexity)),
    cost: firstPresent(doc.costAnalysis?.estimatedMonthly, doc.cost, 'TBD'),
  };
}

/**
 * The published designs of one provider, as the AWS and Azure pages show
 * them. Read by those two pages and by the Designs page (`/designs`), so a
 * design is the same on both.
 */
export function providerBlueprints(docs, provider) {
  return (docs || []).filter((doc) => isProviderDoc(doc, provider)).map(toBlueprint);
}

/**
 * The published designs of one provider, as the Google Cloud and FinOps
 * galleries show them: a design whose category is not one of the page's
 * takes the first, and `icon` is drawn for one that names none (the page's
 * entry in ./galleryPages). Read by those galleries and by the Designs page.
 */
export function galleryBlueprints(docs, provider, { categories, icon }) {
  const [first] = categories;
  const categoryOf = (value) => (categories.includes(value) ? value : first);
  return (docs || [])
    .filter((doc) => isProviderDoc(doc, provider))
    .map((doc, index) => mapDynamicBlueprint(doc, index, categoryOf, { category: first, icon }));
}

/** Whether a published document names VMware. One that names no provider is not VMware's. */
function isVMwareDoc(doc = {}) {
  const provider = String(doc.cloudProvider || doc['Cloud Provider'] || '').toLowerCase();
  return provider === 'vmware';
}

/**
 * The published VMware designs, as the VMware page lists them. Read by that
 * page and by the Designs page.
 */
export function vmwareDesignItems(docs) {
  return (docs || []).filter(isVMwareDoc).map((doc) => ({
    id: doc.id,
    title: doc.title || doc.Title || 'Untitled Blueprint',
    description: doc.summary || doc.Summary || doc.description || '',
    category: doc.category || doc.Category || 'Architecture',
    complexity: doc.complexity || doc.level,
    tags: Array.isArray(doc.tags) ? doc.tags : [],
    slug: doc.slug || doc.Slug || null,
  }));
}
