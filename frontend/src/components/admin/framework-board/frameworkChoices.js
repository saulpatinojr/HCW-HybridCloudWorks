/**
 * The two pull-downs a framework has that an article does not: the provider
 * it is filed under, and how it is organised.
 *
 * PROVIDERS. The names and their order are the admin pages' one provider
 * list (config/admin.js PROVIDER_OPTIONS, built from lib/providerRegistry.js).
 * A framework can be filed only under a provider that has a Frameworks page
 * to show it on, so the list is cut down to those. Which they are is read
 * from the pages themselves, `pages/<provider>/FrameworksPage.jsx`, and not
 * typed again here; frameworkChoices.test.js holds that to the router's own
 * table in App.jsx.
 *
 * NO PROVIDER IS CHOSEN FOR THE OWNER. The board used to start every
 * framework on AWS and offer four providers. A record that names no provider
 * now shows "Choose a provider", and a save sends none.
 */
import { PROVIDER_OPTIONS, storedProviderValue } from '@/config/admin';
import { FRAMEWORK_STRUCTURES } from '@/lib/frameworkShape';
import { canonicalizeProvider, isCanonicalProvider } from '@/lib/providers';

// Keys only: nothing is loaded. One entry for each provider's Frameworks page.
const FRAMEWORK_PAGES = import.meta.glob('/src/pages/*/FrameworksPage.jsx');

/** True when the site has a Frameworks page for this provider id. */
export const hasFrameworksPage = (id) =>
  Object.hasOwn(FRAMEWORK_PAGES, `/src/pages/${id}/FrameworksPage.jsx`);

/** The providers a framework may be filed under, as `{ value, label }`, in the site's order. */
export const FRAMEWORK_PROVIDER_OPTIONS = Object.freeze(
  PROVIDER_OPTIONS.filter((option) => hasFrameworksPage(option.value.toLowerCase()))
);

/**
 * A record's provider as the pull-down holds it: the stored spelling the
 * server keeps ('Aws', 'Gcp') for a provider the site knows, however the
 * record spelled it ('AWS', 'Google Cloud'); any other text as it is, so it
 * is shown and not silently replaced; '' when the record names none.
 */
export function storedFrameworkProvider(value) {
  const id = canonicalizeProvider(value);
  if (!id) return '';
  return isCanonicalProvider(id) ? storedProviderValue(id) : String(value).trim();
}

/**
 * The pull-down's options for a record: the providers above, and the
 * record's own provider when it is not one of them (filed before this list,
 * or under a provider with no Frameworks page), so the box shows what is
 * stored.
 */
export function frameworkProviderOptions(current = '') {
  if (!current || FRAMEWORK_PROVIDER_OPTIONS.some((option) => option.value === current)) {
    return FRAMEWORK_PROVIDER_OPTIONS;
  }
  return [...FRAMEWORK_PROVIDER_OPTIONS, { value: current, label: current }];
}

const capitalised = (word) => `${word[0].toUpperCase()}${word.slice(1)}`;

/** The ways a framework may be organised, as `{ value, label }`. */
export const FRAMEWORK_STRUCTURE_OPTIONS = Object.freeze(
  FRAMEWORK_STRUCTURES.map((value) => ({ value, label: capitalised(value) }))
);
