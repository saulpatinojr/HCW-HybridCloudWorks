// @vitest-environment node
/**
 * A provider list is typed in one file: lib/providerRegistry.js.
 *
 * Until 2026-12-30 the home page, the search list, the Learn index, the labs
 * pages and the router each typed their own. They came in four orders and
 * two groupings, and nothing failed when one was changed and the others were
 * not. This reads every source file under `src` and fails when one of them
 * types a list of providers of its own, so the next list is read from the
 * registry instead.
 *
 * WHAT COUNTS AS A LIST. Of the nine provider ids, four or more:
 *   - as the strings of one array (`['azure', 'aws', 'gcp', 'vmware']`);
 *   - as keys whose values are strings (`azure: 'Azure', aws: 'AWS', …`),
 *     which is a list of names;
 *   - or five or more as the value of a field in several entries
 *     (`{ provider: 'azure' }, { provider: 'aws' }, …`). Five here, because
 *     data about the three clouds and FinOps (their frameworks, their status
 *     pages) is written this way and is not a list of the site's providers.
 * Capitals do not matter (`'Azure', 'Aws', 'Gcp'` is a list too), and the
 * field may be `provider`, `id`, `key`, `value`, `label` or `name`.
 * A table keyed by provider whose values are not strings (a page per
 * provider, a set of links per provider) is not a list: it says nothing
 * about which providers there are, their order or their names.
 *
 * THE FILES LET BY each keep a list for a reason of their own, written
 * beside them. Do not add a file to let a new list by: read the registry.
 *
 * Source text, read with `import.meta.glob`, so the pull request checks know
 * which files this test reads.
 */
import { describe, expect, it } from 'vitest';
import { PROVIDER_IDS } from './providerRegistry';

const SOURCES = import.meta.glob(
  ['/src/**/*.{js,jsx,ts,tsx}', '!/src/**/*.test.{js,jsx,ts,tsx}', '!/src/**/__fixtures__/**'],
  { query: '?raw', import: 'default', eager: true }
);

const REGISTRY = '/src/lib/providerRegistry.js';

/** The files that keep a provider list of their own, and why each does. */
const LET_BY = Object.freeze({
  '/src/App.jsx':
    'one membership test for which providers share a not-found rule; it names no order and no names',
  '/src/lib/providers.js':
    'the words each provider is recognised by in a document, in the order they must be tried',
  '/src/lib/routeFactory.ts':
    'the four providers that have a Code page, which lib/not-found-routing.test.js holds to App.jsx',
  '/src/data/labs/catalogue.js':
    'the hubs a lab may be listed under: a subset, which its own test holds to the providers the site serves',
  '/src/data/searchIndex.js':
    'which providers have which section, typed by hand until the search list is built from the catalogues',
  '/src/components/architecture/ChecklistAssessment.jsx':
    'a sentence about each framework, by provider; not a list of names',
  '/src/config/admin.js':
    'the admin pages’ own short labels, which their tests pin; the public pages read the registry',
  '/src/components/admin/images/prompt-set-editor/promptSetEditorModel.js':
    'an admin editor’s own labels',
  '/src/components/admin/platform-settings/settingShared.jsx':
    'the lists the server allows for a setting, which must match the server’s',
  '/src/components/admin/FrameworkReviewBoard.jsx':
    'the providers an admin may file a framework under',
  '/src/hooks/useGenerateCuratedImages.js': 'a picture prompt for each provider, for an admin tool',
  '/src/context/ProviderContext.jsx':
    'each hub’s own settings, which spell the hub’s name and its title themselves; the titles are visible words and one differs on purpose ("Docker Containers")',
  '/src/pages/shared/PodcastPage.jsx':
    'each provider’s name on its podcast page and in its share title, which are visible words',
  '/src/pages/submissions/ArchitectureSubmissionPage.jsx':
    'the providers a visitor may send a design for: the form offers only the ones it can file',
  '/src/pages/submissions/BlogSubmissionPage.jsx':
    'the providers a visitor may send an article for, as the server stores them: the form offers only the ones it can file',
  '/src/lib/imageGallery.js': 'the provider tags an admin may put on a picture',
  '/src/lib/listenAndLearn.js': 'the providers an admin may file a book under',
});

const IDS = PROVIDER_IDS.join('|');
const AT_LEAST = 4;
const ENTRIES_AT_LEAST = 5;

// Capitals do not matter: `'Azure', 'Aws', 'Gcp'` is the same list as
// `'azure', 'aws', 'gcp'`.
const distinct = (matches) => new Set(matches.map((match) => match[1].toLowerCase())).size;

/** How a file types a provider list, as one word per way, or an empty list. */
function listsTypedIn(text) {
  const ways = [];
  const arrays = [...text.matchAll(/\[[^[\]{}]*\]/g)].some(
    ([array]) => distinct([...array.matchAll(new RegExp(`['"\`](${IDS})['"\`]`, 'gi'))]) >= AT_LEAST
  );
  if (arrays) ways.push('array');
  const names = [...text.matchAll(new RegExp(`^\\s*['"]?(${IDS})['"]?:\\s*['"\`]`, 'gim'))];
  if (distinct(names) >= AT_LEAST) ways.push('names');
  const fields = [
    ...text.matchAll(
      new RegExp(`\\b(?:provider|id|key|value|label|name):\\s*['"\`](${IDS})['"\`]`, 'gi')
    ),
  ];
  if (distinct(fields) >= ENTRIES_AT_LEAST) ways.push('entries');
  return ways;
}

describe('a provider list', () => {
  const files = Object.keys(SOURCES);

  it('reads a plausible number of source files', () => {
    expect(files.length).toBeGreaterThan(500);
    expect(files).toContain(REGISTRY);
  });

  it('is typed only in the registry, and in the files let by for a reason', () => {
    const typed = files
      .filter((file) => file !== REGISTRY && !Object.hasOwn(LET_BY, file))
      .filter((file) => listsTypedIn(SOURCES[file]).length > 0);
    expect(
      typed,
      'these files type a list of providers; read lib/providerRegistry.js instead ' +
        '(PROVIDERS, PROVIDER_IDS, PROVIDER_LABELS, PROVIDERS_BY_GROUP)'
    ).toEqual([]);
  });

  it('lets by only files that are there and still type a list', () => {
    // An entry that no longer types a list is taken off, so the list of
    // exceptions only ever gets shorter.
    const stale = Object.keys(LET_BY).filter(
      (file) => !Object.hasOwn(SOURCES, file) || listsTypedIn(SOURCES[file]).length === 0
    );
    expect(stale).toEqual([]);
  });

  it('is what the three patterns catch, and a table by provider is not', () => {
    expect(listsTypedIn("const all = ['azure', 'aws', 'gcp', 'vmware'];")).toEqual(['array']);
    expect(listsTypedIn("azure: 'Azure',\naws: 'AWS',\ngcp: 'GCP',\ndocker: 'Docker',")).toEqual([
      'names',
    ]);
    expect(
      listsTypedIn(
        "{ provider: 'azure' }, { provider: 'aws' }, { provider: 'gcp' }, { id: 'finops' }, { id: 'docker' }"
      )
    ).toEqual(['entries']);
    expect(
      listsTypedIn(
        "{ provider: 'azure' }, { provider: 'aws' }, { provider: 'gcp' }, { provider: 'finops' }"
      )
    ).toEqual([]);
    // Capitals do not hide a list.
    expect(listsTypedIn("const all = ['Azure', 'Aws', 'Gcp', 'Github'];")).toEqual(['array']);
    expect(listsTypedIn("options={['AWS', 'Azure', 'GCP', 'FinOps']}")).toEqual(['array']);
    expect(
      listsTypedIn(
        "{ name: 'Azure' }, { name: 'AWS' }, { name: 'GitHub' }, { label: 'Docker' }, { label: 'VMware' }"
      )
    ).toEqual(['entries']);
    expect(listsTypedIn("const clouds = ['azure', 'aws', 'gcp'];")).toEqual([]);
    expect(
      listsTypedIn('azure: <Azure />,\naws: <Aws />,\ngcp: <Gcp />,\ndocker: <Docker />,')
    ).toEqual([]);
  });
});
