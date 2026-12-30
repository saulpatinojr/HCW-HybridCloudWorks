/**
 * Where a provider hub's figures, certification path and framework card come
 * from.
 *
 * EVERY VALUE HERE IS READ, NONE IS TYPED. The hubs once carried their own
 * numbers ("2+ Reference Designs" beside seven designs, "40+ Ready-to-Use
 * Modules" beside six cards), course codes no vendor publishes, and framework
 * cards that disagreed with the site's own pillar list. Each figure is now
 * counted from the catalogue it describes:
 *
 *   - Designs: the hub's own `architecture-blueprints.js`, the list its
 *     designs page shows.
 *   - Certifications: the rows of the provider's catalogue under `src/data/`
 *     that can be booked today, by the Learn index's rule
 *     (`lib/certAvailability`).
 *   - Browser labs: the lab catalogue's available labs for the provider.
 *   - Pillars or domains: `config/wellArchitectedPillars.js`.
 *
 * A figure that counts nothing is left out, and no figure is rounded or given
 * a "+". `hubFigures.test.jsx` holds every hub to this.
 */
import { getFramework } from '@/config/wellArchitectedPillars';
import { comparedFrameworks, FRAMEWORKS_COMPARE_PATH } from '@/lib/frameworkComparison';
import { labsForProvider } from '@/data/labs/catalogue';
import { sectionCount } from '@/data/sectionContent';
import { AVAILABLE_STATUS_WORD, availableCertifications } from '@/lib/certAvailability';
import { deriveStatus, useToday } from '@/lib/certStatus';

/**
 * Whether any of these sections of a provider has something on its page. The
 * answer is the site's one rule for an empty section, `sectionCount` in
 * data/sectionContent.js, which is held equal to the sitemap's: the menus,
 * the search and a hub's cards ask the same thing. A name that is not a
 * section page of its own (`coder-corner`, whose pieces the Code page shows)
 * counts nothing.
 */
export const hasPublished = (provider, ...sections) =>
  sections.some((section) => (sectionCount(provider, section) ?? 0) > 0);

/**
 * The first of these buttons that opens something: each is `{ label, to,
 * open }`, and the last one is used when none is open, so it should be a page
 * that always has content.
 */
export function firstOpenButton(buttons) {
  const { label, to } = buttons.find((button) => button.open) ?? buttons.at(-1);
  return { label, to };
}

/** What the lines of a framework are called: FinOps has domains, the clouds have pillars. */
const frameworkUnit = (provider) => (provider === 'finops' ? 'domains' : 'pillars');

/** The figures under a hub's button, as `{ label, value }`; zero is not a figure. */
export function hubFigures({ provider, blueprints = [], certifications = [], today }) {
  const framework = getFramework(provider);
  return [
    {
      label: `${framework?.frameworkName} ${frameworkUnit(provider)}`,
      value: framework?.pillars.length ?? 0,
    },
    { label: 'Reference designs', value: blueprints.length },
    { label: 'Certifications', value: availableCertifications(certifications, today).length },
    { label: 'Browser labs', value: labsForProvider(provider).length },
  ].filter((figure) => figure.value > 0);
}

/**
 * The same figures for a hub component. "Today" is the catalogue's own
 * `DATA_AS_OF` while the page built ahead of time is read, and the visitor's
 * date after that (see `lib/certStatus`).
 */
export function useHubStats({ provider, blueprints, catalogue }) {
  const today = useToday(catalogue?.DATA_AS_OF);
  return hubFigures({ provider, blueprints, certifications: catalogue?.certifications, today });
}

/** One stop on a hub's certification path, from its catalogue row. */
function pathStop(cert, today) {
  return {
    slug: cert.slug,
    code: cert.code,
    title: cert.title,
    level: cert.level,
    prepTime: cert.prepTime,
    topics: (cert.topics ?? []).slice(0, 3),
    statusWord: AVAILABLE_STATUS_WORD[deriveStatus(cert, today)],
  };
}

/**
 * The stops of a certification path: the catalogue rows with these ids, in
 * this order. An id the catalogue does not have, or a row that cannot be
 * booked today, is not a stop.
 */
export function pathStops(certifications = [], ids = [], today) {
  const bookable = new Map(
    availableCertifications(certifications, today).map((cert) => [cert.id, cert])
  );
  return ids.filter((id) => bookable.has(id)).map((id) => pathStop(bookable.get(id), today));
}

/**
 * The framework card for a provider: its name and its pillars or domains,
 * from the pillar list. Empty for a provider the list does not cover.
 */
export function frameworkGuides(provider) {
  const framework = getFramework(provider);
  if (!framework) return [];
  const names = framework.pillars.map((pillar) => pillar.label).join(', ');
  // The card opens the page that sets the clouds' pillars side by side
  // (`/frameworks`), for a provider that page shows. FinOps is not on it.
  const compared = comparedFrameworks().some((set) => set.provider === provider);
  return [
    {
      name: framework.frameworkName,
      description: `${framework.pillars.length} ${frameworkUnit(provider)}: ${names}.`,
      ...(compared && { to: FRAMEWORKS_COMPARE_PATH }),
    },
  ];
}
