import { useMemo } from 'react';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentList, PUBLIC_CORPUS_LIMIT } from '@/lib/publicApi';
import { firstPresent, frameworkPartsOf, textList, toSlug } from '@/lib/frameworkShape';

const normalizeProvider = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

// Checked in this order: the first provider with a word found in the text wins.
const PROVIDER_TEXT_HINTS = [
  ['finops', ['finops']],
  ['azure', ['azure', 'microsoft']],
  ['gcp', ['gcp', 'google cloud', 'cloud.google']],
  ['aws', ['aws', 'amazon web services', 'amazon']],
];

const inferProviderFromText = (value) => {
  const text = String(value || '').toLowerCase();
  if (!text) return '';
  const match = PROVIDER_TEXT_HINTS.find(([, words]) => words.some((word) => text.includes(word)));
  return match ? match[0] : '';
};

const inferProviderFromDoc = (doc = {}) => {
  const explicit = firstPresent(
    doc['Cloud Provider'],
    doc.cloudProvider,
    doc.provider,
    doc.Provider,
    doc.primaryProvider
  );
  const explicitNormalized = normalizeProvider(explicit);
  if (explicitNormalized) return explicitNormalized;

  const pathProvider = normalizeProvider(String(doc.curatedSubpagePath || '').split('/')[1]);
  if (pathProvider) return pathProvider;

  return firstPresent(
    inferProviderFromText(doc.sourceUrl),
    inferProviderFromText(doc.url),
    inferProviderFromText(doc['CD Url']),
    inferProviderFromText(firstPresent(doc.Title, doc.title)),
    inferProviderFromText(firstPresent(doc.Summary, doc.summary)),
    ''
  );
};

// Which fields hold a framework's parts, and the shape each is read into, are
// in lib/frameworkShape.js, the same definition the admin board and the
// publish check use. A framework with no parts has none here either: until
// 2026-12-30 one was made up for it, a "Problem Statement" with a sentence
// nobody had written.
const normalizeFramework = (doc = {}) => {
  const concepts = frameworkPartsOf(doc);
  const title = firstPresent(doc.title, doc.Title, 'Untitled Framework');
  const slug = firstPresent(doc.slug, doc.Slug, toSlug(title));
  const summary = firstPresent(doc.summary, doc.Summary, doc.description, '');
  const category = firstPresent(doc.category, 'Framework');
  const complexity = firstPresent(doc.complexity, 'Foundation');
  const officialSources = textList(
    firstPresent(doc.officialSources, doc.frameworkSourceUrls, doc.sourceUrls, [])
  );
  const architectureRecommendation = firstPresent(
    doc.architectureRecommendation,
    doc.recommendation,
    doc.summaryRecommendation,
    ''
  );

  return {
    id: doc.id,
    slug,
    title,
    summary,
    featured: doc.featured === true || doc.Featured === true,
    category,
    complexity,
    tags: textList(doc.tags || doc.Tags || doc.keyTopics),
    docLink: firstPresent(doc.docLink, ''),
    officialSources,
    architectureRecommendation,
    concepts,
  };
};

const isFrameworkDocument = (doc = {}) => String(doc.type || '').toLowerCase() === 'framework';

const matchesProvider = (doc, providerKey) => {
  if (!providerKey) return true;
  return inferProviderFromDoc(doc) === providerKey;
};

// Visibility is enforced server-side — the public API only returns published
// documents — so the client filters are scoped to type/provider.
const mapFrameworkDocs = (docs = [], providerKey = '') =>
  docs
    .filter(isFrameworkDocument)
    .filter((doc) => matchesProvider(doc, providerKey))
    .map(normalizeFramework);

const sortFeaturedFirst = (frameworks = []) =>
  [...frameworks].sort((a, b) => Number(b.featured) - Number(a.featured));

export function useFrameworkData(provider) {
  const providerKey = normalizeProvider(provider);

  // Read from `content` only (ADR 0064): the older `blogs` store holds copies
  // of pieces that were taken down.
  const { data, loading, error } = usePublicData(
    () => fetchPublicContentList({ limit: PUBLIC_CORPUS_LIMIT }),
    'frameworks:content'
  );
  const frameworks = useMemo(
    () => sortFeaturedFirst(mapFrameworkDocs(data || [], providerKey)),
    [data, providerKey]
  );

  return {
    frameworks,
    loading,
    // Was hardcoded null, so a failed fetch was indistinguishable from an
    // empty result on the frameworks path (T-717).
    error: error || null,
  };
}

export default useFrameworkData;
