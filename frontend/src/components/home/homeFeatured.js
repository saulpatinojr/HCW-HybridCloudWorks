/**
 * Which items the home page features, and how a chosen item is found.
 *
 * NO ITEM IS TYPED INTO THE PAGE. The home page used to carry three design
 * slugs in its own code. The owner now chooses the items on Admin → Platform
 * settings → Content defaults; the choice is kept on the server and read
 * from `GET public/home/featured` (hooks/useHomeFeatured.js). What is kept
 * is a reference only: a design by its provider and slug, a tool by its id.
 * Every word and picture on a card still comes from the design's or the
 * tool's own row in the site's lists.
 *
 * THE DEFAULT (`DEFAULT_HOME_FEATURED`) is what the page shows when nothing
 * is chosen, when the choice cannot be read, and on a server from before the
 * route existed. It is also what the build writes into the page, so the
 * page is complete before the live read answers.
 *
 * A REFERENCE THAT NAMES NOTHING IS LEFT OUT, never drawn as an empty card:
 * a design that is not in the list or has no picture, a tool that is not
 * listed (one marked as coming, or taken away), and an item named twice.
 *
 * THE SAME LIST AS THE SERVER. `HOME_FEATURED_SECTIONS` mirrors
 * functions/src/lib/public-read-rules.js; homeFeatured.test.js fails
 * when the two differ.
 *
 * Designs and tools are kept in the website's own files, so the admin field
 * builds its pick lists from the same exports here. When designs become a
 * record source on the server, that field can read them from there instead.
 */
import { BLUEPRINTS_BY_PROVIDER } from '@/data/blueprintCatalogue';
import { diagramPicture } from '@/data/designDiagrams/sizes';
import { assessmentTools } from '@/data/tools/toolsIndex';
import { PROVIDER_IDS, providerLabel } from '@/lib/providerRegistry';
import { routes } from '@/lib/routeFactory';
import { hasPlan } from '@/components/architecture/PlanDrawing';

/** The sections the owner chooses items for, how many each holds, and what names an item. */
export const HOME_FEATURED_SECTIONS = Object.freeze({
  designs: Object.freeze({ max: 3, keys: Object.freeze(['provider', 'slug']) }),
  tools: Object.freeze({ max: 4, keys: Object.freeze(['id']) }),
});

export const HOME_FEATURED_SECTION_NAMES = Object.freeze(Object.keys(HOME_FEATURED_SECTIONS));

/**
 * Sections that are always full. The designs are three cards, the first one
 * large, so a shorter choice is filled up from the default.
 */
const ALWAYS_FULL = new Set(['designs']);

/** The plans PlanDrawing holds are drawings of the Azure designs. */
const PLAN_PROVIDER = 'azure';

/** How a design's card is illustrated: its plan, its diagram, or nothing to show. */
function designPicture(provider, slug) {
  if (provider === PLAN_PROVIDER && hasPlan(slug)) return { plan: true };
  return diagramPicture(provider, slug);
}

/** One design of the site's list as the home page's card needs it, or null. */
function findDesign({ provider, slug }) {
  const listed = Object.hasOwn(BLUEPRINTS_BY_PROVIDER, provider)
    ? BLUEPRINTS_BY_PROVIDER[provider]
    : [];
  const design = listed.find((entry) => entry.slug === slug);
  const picture = design ? designPicture(provider, slug) : null;
  if (!picture) return null;
  return {
    key: `${provider}/${slug}`,
    provider,
    slug,
    title: design.title,
    description: design.description,
    to: `${routes.architectureDesigns(provider)}/${slug}`,
    picture,
  };
}

/** One listed assessment tool, or null. */
function findTool({ id }) {
  const tool = assessmentTools.find((entry) => entry.id === id);
  return tool ? { ...tool, key: tool.id } : null;
}

const FINDERS = Object.freeze({ designs: findDesign, tools: findTool });

/**
 * What the page features when nothing else is chosen.
 *
 * Designs: one each from three providers. Azure's is the one the page has
 * always opened with. AWS's is the first on its own designs page. Google
 * Cloud's is the second on its page, because the first has the same name as
 * the AWS one and the cards show the name alone.
 *
 * Tools: the assessment tools, in the order the Tools page lists them.
 */
export const DEFAULT_HOME_FEATURED = Object.freeze({
  designs: Object.freeze([
    Object.freeze({ provider: 'azure', slug: 'enterprise-hub-spoke-landing-zone' }),
    Object.freeze({ provider: 'aws', slug: 'global-load-balancing' }),
    Object.freeze({ provider: 'gcp', slug: 'bigquery-data-lake' }),
  ]),
  tools: Object.freeze(
    assessmentTools
      .slice(0, HOME_FEATURED_SECTIONS.tools.max)
      .map(({ id }) => Object.freeze({ id }))
  ),
});

/** Whether a value is a reference of a section: an object whose named fields are all text. */
function isRef(value, keys) {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    keys.every((key) => typeof value[key] === 'string')
  );
}

/**
 * The lists in a response body, or empty lists for anything else. Only the
 * named fields of a well-formed reference are kept, so a malformed answer
 * can never reach a link.
 */
export function readHomeFeatured(body) {
  const source = body && typeof body === 'object' ? body : {};
  return Object.fromEntries(
    HOME_FEATURED_SECTION_NAMES.map((name) => {
      const { keys } = HOME_FEATURED_SECTIONS[name];
      const list = Array.isArray(source[name]) ? source[name] : [];
      return [
        name,
        list
          .filter((ref) => isRef(ref, keys))
          .map((ref) => Object.fromEntries(keys.map((key) => [key, ref[key]]))),
      ];
    })
  );
}

/** The items a list of references names, each once, in order; what names nothing is left out. */
function found(section, refs) {
  const seen = new Set();
  const items = [];
  for (const ref of refs) {
    const item = FINDERS[section](ref);
    if (!item || seen.has(item.key)) continue;
    seen.add(item.key);
    items.push(item);
  }
  return items;
}

/**
 * The items one section shows for the references chosen: the chosen ones
 * that exist, in order, up to what the section holds. With none of them
 * left, the default. A section that is always full is filled up from the
 * default with items not already in it.
 */
export function featuredItems(section, refs = []) {
  const { max } = HOME_FEATURED_SECTIONS[section];
  const chosen = found(section, refs);
  const fallback = found(section, DEFAULT_HOME_FEATURED[section]);
  if (chosen.length === 0) return fallback.slice(0, max);
  if (!ALWAYS_FULL.has(section)) return chosen.slice(0, max);
  const keys = new Set(chosen.map((item) => item.key));
  return [...chosen, ...fallback.filter((item) => !keys.has(item.key))].slice(0, max);
}

/** Every section's items for a set of chosen references. */
export function homeFeaturedItems(chosen = {}) {
  return Object.fromEntries(
    HOME_FEATURED_SECTION_NAMES.map((name) => [name, featuredItems(name, chosen[name] ?? [])])
  );
}

/** What the page shows with nothing chosen; also what the build writes. */
export const DEFAULT_HOME_ITEMS = Object.freeze(homeFeaturedItems());

/**
 * Everything the admin field can offer for a section, in the site's own
 * order, each with the reference that names it and the words to show.
 */
export const HOME_FEATURED_CHOICES = Object.freeze({
  designs: Object.freeze(
    PROVIDER_IDS.flatMap((provider) =>
      (BLUEPRINTS_BY_PROVIDER[provider] ?? [])
        .map((design) => findDesign({ provider, slug: design.slug }))
        .filter(Boolean)
        .map((item) =>
          Object.freeze({
            key: item.key,
            ref: Object.freeze({ provider, slug: item.slug }),
            label: item.title,
            group: providerLabel(provider),
          })
        )
    )
  ),
  tools: Object.freeze(
    assessmentTools.map((tool) =>
      Object.freeze({
        key: tool.id,
        ref: Object.freeze({ id: tool.id }),
        label: tool.title,
        group: '',
      })
    )
  ),
});

/**
 * How many of a section's items the admin field cannot offer. For designs:
 * the ones in the site's list with no page of their own or no picture, which
 * a card needs. The field says so, so a missing design is not a puzzle.
 */
export const HOME_FEATURED_NOT_OFFERED = Object.freeze({
  designs:
    Object.values(BLUEPRINTS_BY_PROVIDER).flat().length - HOME_FEATURED_CHOICES.designs.length,
  tools: 0,
});
