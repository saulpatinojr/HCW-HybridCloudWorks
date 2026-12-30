/**
 * The vendors' pillar sets side by side, for the Frameworks page
 * (`/frameworks`, pages/shared/FrameworksComparePage.jsx).
 *
 * ONE FILE IS THE SOURCE: config/wellArchitectedPillars.js. Every name, link
 * and date on that page is read from it; nothing about a vendor is typed
 * here or on the page.
 *
 * A SET IS SHOWN ONLY WITH ITS SOURCE. Each set in that file says which
 * vendor page its pillars were read from (`sourceUrl`) and the day that page
 * was opened (`checkedOn`). A set that lacks either, or whose date is not a
 * real day, is left out, so the page never shows a vendor's pillars as
 * checked when nobody recorded checking them.
 *
 * NO MAPPING BETWEEN VENDORS. The file holds no sourced statement that one
 * vendor's pillar is another's, so each vendor's pillars are listed in that
 * vendor's own order and nothing lines them up by meaning.
 */
import { WELL_ARCHITECTED } from '@/config/wellArchitectedPillars';
import { isDay, isWebLink } from '@/lib/frameworkShape';
import { providerLabel, providerPlace } from '@/lib/providerRegistry';

/** The page's address. */
export const FRAMEWORKS_COMPARE_PATH = '/frameworks';

const text = (value) => (typeof value === 'string' ? value.trim() : '');

/** A pillar with a name, as the page shows it; its link only when it is a web address. */
function shownPillar(pillar) {
  const label = text(pillar?.label);
  if (!label) return [];
  const docUrl = text(pillar?.docUrl);
  return [{ id: text(pillar?.id) || label, label, docUrl: isWebLink(docUrl) ? docUrl : '' }];
}

/** True when a set says where its pillars were read and on which day. */
const isSourced = (set) => isWebLink(text(set?.sourceUrl)) && isDay(set?.checkedOn);

/** One set as the page shows it. */
function shownSet(provider, set) {
  const frameworkUrl = text(set.frameworkUrl);
  return {
    provider,
    providerLabel: providerLabel(provider),
    frameworkName: text(set.frameworkName),
    frameworkUrl: isWebLink(frameworkUrl) ? frameworkUrl : '',
    sourceUrl: text(set.sourceUrl),
    checkedOn: set.checkedOn,
    pillars: (Array.isArray(set.pillars) ? set.pillars : []).flatMap(shownPillar),
  };
}

/**
 * The sets the page shows: each one that is sourced, has a name and at least
 * one pillar, in the order the site lists its providers.
 *
 * @param {object} [sets] the pillar file's sets, by provider id
 * @returns {Array<{ provider: string, providerLabel: string, frameworkName: string,
 *   frameworkUrl: string, sourceUrl: string, checkedOn: string,
 *   pillars: Array<{ id: string, label: string, docUrl: string }> }>}
 */
export function comparedFrameworks(sets = WELL_ARCHITECTED) {
  return Object.entries(sets || {})
    .filter(([, set]) => isSourced(set))
    .map(([provider, set]) => shownSet(provider, set))
    .filter((set) => set.frameworkName && set.pillars.length > 0)
    .sort((a, b) => providerPlace(a.provider) - providerPlace(b.provider));
}

/**
 * The page's address when there is something to put on it, for the build's
 * list of pages. With no sourced set the page would hold a title and nothing
 * else, which the build refuses as a shell, so it is then not built at all.
 */
export function comparisonRoutes(sets = WELL_ARCHITECTED) {
  return comparedFrameworks(sets).length > 0 ? [FRAMEWORKS_COMPARE_PATH] : [];
}
