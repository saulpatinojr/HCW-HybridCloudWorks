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
