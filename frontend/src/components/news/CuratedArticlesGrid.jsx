import React, { useEffect, useMemo } from 'react';
import { useGenerateCuratedImages } from '@/hooks/useGenerateCuratedImages';
import { normalizePublicImageUrl, pickPublicImageUrl } from '@/lib/blogUtils';
import PageSection from '@/components/shared/PageSection';
import ArticleCover from '@/components/shared/ArticleCover';
import { canonicalizeProvider } from '@/lib/providers';
import { safeUrl } from '@/lib/safeUrl';
import { firstField } from '@/components/shared/firstField';

// Pulls the WebP variants that match whichever imageUrl resolveImageUrl
// picked. Returns null when the source doesn't carry variants.
function resolveImageVariants(article, imageUrl) {
  if (!imageUrl) return null;
  if (article.altCoverImage && imageUrl === normalizePublicImageUrl(article.altCoverImage)) {
    return article.altCoverImageVariants || null;
  }
  return null;
}

// The address inside a Cover Image or Content Image field.
function coverFieldUrl(field) {
  if (Array.isArray(field)) return firstField(field[0] ?? {}, ['downloadURL', 'url', 'src']);
  return field?.downloadURL;
}

function resolveImageUrl(article) {
  const contentImage = article.contentImageUrl;
  return pickPublicImageUrl(
    article.altCoverImage,
    coverFieldUrl(article['Cover Image'] || article['Content Image']),
    /^(http|\/)/.test(contentImage || '') ? contentImage : ''
  );
}

function formatDate(date) {
  if (!date) return '';
  let d;
  if (date instanceof Date) {
    d = date;
  } else if (date.toDate) {
    d = date.toDate();
  } else {
    d = new Date(date);
  }
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function extractSourceFeed(article) {
  return firstField(
    article,
    ['feedName', 'source', 'Source Feed', 'Author', 'author', 'Author Name'],
    'Cloud Provider'
  );
}

function extractTitle(article) {
  return article.Title || article.title || '';
}

function extractSummary(article) {
  return firstField(article, ['aiSummary', 'Summary', 'summary', 'description'], '');
}

// ⚡ Bolt: Prevent unnecessary re-renders of individual curated article cards
const CuratedArticleCard = React.memo(({ article, generatedImageUrl, provider, place }) => {
  const imageUrl = generatedImageUrl || resolveImageUrl(article);
  const imageVariants = resolveImageVariants(article, imageUrl);
  const date = formatDate(article['Published At'] || article.pubDate);
  const category = article.category || 'Update';
  const title = extractTitle(article);
  const summary = extractSummary(article);
  const sourceFeed = extractSourceFeed(article);
  const externalUrl = firstField(article, ['sourceUrl', 'CD Url', 'url', 'link'], '#');

  const facts = [sourceFeed, date].filter(Boolean);

  return (
    <a
      href={safeUrl(externalUrl)}
      target="_blank"
      rel="noopener noreferrer"
      className="group flex h-full flex-col overflow-hidden rounded-xl border bg-card text-ink no-underline"
    >
      <div className="aspect-[1200/630] overflow-hidden bg-soft">
        <ArticleCover
          title={title}
          provider={provider}
          category={category}
          place={place}
          src={imageUrl}
          variants={imageVariants}
          alt={title}
          // Card images max out around half-width on desktop, full-width on
          // mobile. Picking the 640w variant covers most cases.
          sizes="(max-width: 768px) 100vw, 50vw"
          loading="lazy"
        />
      </div>
      <div className="flex flex-1 flex-col p-6">
        <p className="m-0 font-semibold text-ink-2">{category}</p>
        <h3 className="type-card-title mt-1 mb-0 line-clamp-3 text-ink group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4">
          {title}
        </h3>
        <p className="mt-2 mb-4 line-clamp-3 text-ink-2">{summary}</p>
        <p className="mt-auto mb-0 text-ink-2">{facts.join(', ')}</p>
      </div>
    </a>
  );
});

CuratedArticleCard.displayName = 'CuratedArticleCard';

function CuratedArticleSkeleton() {
  return (
    <div className="flex animate-pulse flex-col overflow-hidden rounded-xl border bg-card">
      <div className="aspect-[1200/630] bg-mid" />
      <div className="space-y-3 p-6">
        <div className="h-4 w-3/4 rounded-sm bg-mid" />
        <div className="h-3 w-full rounded-sm bg-mid" />
        <div className="h-3 w-2/3 rounded-sm bg-mid" />
      </div>
    </div>
  );
}

const GRID = 'grid grid-cols-1 gap-6 md:grid-cols-2';

export default function CuratedArticlesGrid({
  articles = [],
  loading = false,
  pagePath = '/aws/news',
  provider = 'AWS',
}) {
  const maxArticles = 12;
  const displayArticles = useMemo(() => articles.slice(0, maxArticles), [articles]);

  const {
    imageMap,
    loading: imageLoading,
    generateImagesForArticles,
  } = useGenerateCuratedImages(pagePath, provider);

  useEffect(() => {
    if (displayArticles.length > 0) {
      generateImagesForArticles(displayArticles);
    }
  }, [displayArticles, generateImagesForArticles]);

  return (
    <PageSection
      title="Picked articles"
      lead={imageLoading ? 'Making pictures for these articles…' : undefined}
    >
      {loading && (
        <div className={GRID}>
          {[...Array(6)].map((_, i) => (
            <CuratedArticleSkeleton key={i} />
          ))}
        </div>
      )}
      {!loading && displayArticles.length > 0 && (
        <div className={GRID}>
          {displayArticles.map((article, index) => (
            <CuratedArticleCard
              place={index}
              key={article.id || index}
              article={article}
              generatedImageUrl={imageMap[article.id]}
              provider={canonicalizeProvider(provider)}
            />
          ))}
        </div>
      )}
      {!loading && displayArticles.length === 0 && (
        <p className="m-0 rounded-xl bg-low px-6 py-8 text-ink-2">
          No picked articles for this platform yet.
        </p>
      )}
    </PageSection>
  );
}
