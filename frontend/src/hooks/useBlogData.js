import { useMemo } from 'react';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentList, PUBLIC_CORPUS_LIMIT } from '@/lib/publicApi';
import { formatPostDate, normalizePublicImageUrl, pickPublicImageUrl } from '@/lib/blogUtils';
import { toMillis } from '@/lib/dateUtils';
// One canonicaliser for the whole app (T-738). This hook used to carry its own
// copy, and that copy did not know `vmware`, `broadcom`, `ansible` or `redhat`
// while useProviderLandingContent's did — so those documents appeared on the
// landing page and vanished from their own provider's blog list.
import {
  canonicalDocProvider,
  canonicalizeProvider,
  inferProviderFromFields,
  inferProviderFromText,
  squashProvider,
} from '@/lib/providers';

// Articles are read from `content` and nowhere else. Until 2026-12-30 an
// empty answer was followed by a read of the older `blogs` container, which
// still held copies of five articles: when the owner took every article down,
// those five came back on the lists.

// An interview has its own page at /azure/interviews (ADR 0040, D6); it is
// never a blog post, and the blog list never shows one.
const EXCLUDED_TYPES = new Set(['architecture', 'framework', 'interview']);

const firstPresent = (...values) => {
  for (const value of values) {
    if (value !== undefined && value !== null && value !== '') {
      return value;
    }
  }
  return null;
};

const inferProviderFromUrlFields = (doc = {}) => {
  const urlFields = [
    doc.slugPageUrl,
    doc.expectedPublicUrl,
    doc.publishedUrl,
    doc.publicUrl,
    doc.blogUrl,
    doc.curatedSubpagePath,
    doc.sourceUrl,
    doc.url,
    doc['CD Url'],
  ];

  for (const value of urlFields) {
    const inferred = inferProviderFromText(value);
    if (inferred) return inferred;
  }

  return '';
};

const inferProviderFromDoc = (doc) => {
  const explicitNormalized = canonicalDocProvider(doc);
  if (explicitNormalized) return explicitNormalized;

  const pathNormalized = canonicalizeProvider(String(doc.curatedSubpagePath || '').split('/')[1]);
  if (pathNormalized) return pathNormalized;

  const urlProvider = inferProviderFromUrlFields(doc);
  if (urlProvider) return urlProvider;

  return inferProviderFromFields(doc, ['Title', 'title', 'Summary', 'summary']);
};

const getReadTime = (doc) => {
  if (doc.readTime) return doc.readTime;
  if (doc.ReadTime) return doc.ReadTime;
  const wordCount = doc.wordCount || doc.WordCount || doc.words;
  if (typeof wordCount === 'number' && wordCount > 0) {
    const minutes = Math.max(3, Math.round(wordCount / 200));
    return `${minutes} min`;
  }
  return null;
};

const isBlogDocument = (doc) => !EXCLUDED_TYPES.has(String(doc.type || '').toLowerCase());

const matchesProvider = (doc, providerKey) => {
  if (!providerKey) return true;
  return inferProviderFromDoc(doc) === providerKey;
};

const isValidPost = (post) => post.title && post.title !== 'Untitled';

// Visibility is enforced server-side now — the public API only ever returns
// published documents — so the client filters are scoped to provider/type.
const mapToPublicPosts = (docs, providerKey) =>
  (docs || [])
    .filter((doc) => matchesProvider(doc, providerKey))
    .filter(isBlogDocument)
    .map(normalizePost)
    .filter(isValidPost);

const normalizePost = (doc) => {
  const rawTags = firstPresent(doc.Tags, doc.tags, doc.keyTopics, []);
  const tags = Array.isArray(rawTags) ? rawTags : [];
  const category = firstPresent(
    doc.category,
    doc.Category,
    doc.primaryCategory,
    tags[0],
    'General'
  );
  const title = firstPresent(doc.Title, doc.title, doc.name, 'Untitled');
  const summary = firstPresent(doc.Summary, doc.summary, doc.description, doc.excerpt, '');
  const author = firstPresent(
    doc.editorAuthor,
    doc.siteAuthor,
    doc.publishedByName,
    doc.createdByName,
    'Hybrid Cloud Works'
  );
  const publishedAt = firstPresent(
    doc.publishedDate,
    doc.datePublished,
    doc['Published At'],
    doc.blogPublishedAt,
    doc.publishedAt
  );
  const complexity = firstPresent(doc.technicalLevel, doc.complexity, doc.TechnicalLevel, null);
  const slug = firstPresent(doc.slug, doc.Slug, doc.id);
  // `pickPublicImageUrl`, not `firstPresent` then normalize: a feed-supplied
  // video in `contentImageUrl` is skipped rather than rendered into a card's
  // `<img>` and rather than shadowing a real cover behind it (issue #374).
  const imageUrl = pickPublicImageUrl(
    doc.contentImageUrl,
    doc.altCoverImage,
    doc.imageUrl,
    doc.ImageUrl,
    doc.coverImage,
    doc.thumbnail
  );
  // F9 — surface WebP variants when the chosen imageUrl comes from
  // altCoverImage (the only field that currently has matching variants).
  // Consumers fall back to plain PNG when imageVariants is null.
  let imageVariants = null;
  if (
    doc.altCoverImage &&
    imageUrl === normalizePublicImageUrl(doc.altCoverImage) &&
    doc.altCoverImageVariants
  ) {
    imageVariants = doc.altCoverImageVariants;
  }
  const url = firstPresent(
    doc.sourceUrl,
    doc.url,
    doc['CD Url'],
    doc['Source URL'],
    doc.link,
    null
  );

  return {
    id: firstPresent(doc.id, doc.slug, doc.Slug),
    // The provider the article is filed under and when it was published, for
    // a list that holds every provider's articles (the Articles page).
    provider: inferProviderFromDoc(doc),
    publishedMs: toMillis(publishedAt),
    title,
    description: summary,
    excerpt: summary,
    author,
    date: formatPostDate(publishedAt),
    category,
    tags,
    readTime: getReadTime(doc),
    featured: doc.featured === true || doc.Featured === true,
    complexity,
    slug,
    // Cover image — AI pipeline stores result in altCoverImage; fall back to common field names
    // contentImageUrl is set on content collection docs (pipeline + admin-published articles)
    imageUrl,
    imageVariants,
    // Article URL for "Read Article" links
    url,
  };
};

/**
 * Documents in the shape the content API answers, as the posts the blog
 * pages show, whatever their provider. For a list that was not read by this
 * hook (the Articles page's built rows).
 */
export const toPublicPosts = (docs) => mapToPublicPosts(docs, '');

export function useBlogData(provider) {
  // The route segment, squashed only — it is already canonical, and running it
  // through the alias table would be a no-op at best.
  const providerKey = squashProvider(provider);

  const { data, loading, error } = usePublicData(
    () => fetchPublicContentList({ limit: PUBLIC_CORPUS_LIMIT }),
    'blog:content'
  );
  const posts = useMemo(
    () =>
      mapToPublicPosts(
        (data || []).map((d) => ({ ...d, __source: 'content' })),
        providerKey
      ),
    [data, providerKey]
  );

  // The error is handed on: hardcoded to null, one network blip rendered as an
  // empty list and no page could say the read had failed (T-717).
  return { posts, loading, error: error || null };
}

export default useBlogData;
