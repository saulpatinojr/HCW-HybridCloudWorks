import React, { useMemo } from 'react';
import { useParams } from 'react-router';
import CoderCornerSnippet from '@/components/shared/CoderCornerSnippet';
import { articleHeadings, withoutRepeatedTitle } from '@/lib/articleHeadings';
import { usePublicData } from '@/hooks/usePublicData';
import { fetchPublicContentItem } from '@/lib/publicApi';
import { Separator } from '@/components/ui/separator';
import ListenToArticle from '@/components/shared/ListenToArticle';
import PlacedNewsletterSignup from '@/components/shared/PlacedNewsletterSignup';
import BlogArticleBody from './BlogArticleBody';
import {
  ArticleHeader,
  ArticleHelmet,
  ArticleNotFound,
  BackLink,
  BlogDetailSkeleton,
  BodyMissing,
  InThisArticle,
  PreviewBanner,
  TagsRow,
} from './BlogDetailParts';
import { backLinkFor, normalizeArticle } from './blogPostModel';

/**
 * Blog/news article detail page.
 * Resolution (id → slug → Slug, content then legacy blogs, public-only) is
 * folded into GET public/content/{slugOrId} server-side — one fetch replaces
 * the six Firestore lookups and candidate-ranking this component carried.
 * An article found only in legacy blogs is shown as not found: that container
 * still holds copies of articles that were taken down.
 * - Displays: hero image, title, meta, AI summary, full content, source link.
 */
export default function BlogDetailTemplate({
  provider = 'aws',
  section = 'blog',
  // Staging preview (T-606): when previewItem is set the template renders it
  // instead of fetching by slug, and previewMode swaps the public chrome
  // (canonical/OG, back link) for a noindex meta and a status banner.
  previewItem = null,
  previewMode = false,
}) {
  const { backPath, backLabel } = backLinkFor(provider, section);

  const { slug } = useParams();

  // A falsy key disables usePublicData's fetch (its documented contract), so
  // preview renders never hit the public content route.
  const { data: fetchedArticle, loading: fetchLoading } = usePublicData(
    () => fetchPublicContentItem(slug, { currentOnly: section === 'blog' }),
    slug && !previewItem ? `article:${slug}` : ''
  );
  const article = previewItem || fetchedArticle;
  const loading = previewItem ? false : fetchLoading;

  const post = useMemo(() => normalizeArticle(article), [article]);

  if (loading) return <BlogDetailSkeleton />;

  if (!article || !post) {
    return <ArticleNotFound backPath={backPath} backLabel={backLabel} />;
  }

  const body = withoutRepeatedTitle(post.body, post.title);
  const headings = articleHeadings(body);

  return (
    <div className="page-shell flex-grow">
      <ArticleHelmet
        post={post}
        previewMode={previewMode}
        canonicalUrl={`https://hybridcloudworks.com/${provider}/${section}/${slug}`}
      />

      {/* Back link (not in preview — the preview URL stands alone) */}
      {!previewMode && <BackLink backPath={backPath} backLabel={backLabel} className="mb-4" />}

      {/* Preview banner: what this is and where it stands */}
      {previewMode && <PreviewBanner article={article} />}

      <article className="blog-detail-article">
        <ArticleHeader
          post={post}
          provider={provider}
          // Only when the owner put audio live for it (ADR 0056); never in a preview.
          audio={!previewMode && <ListenToArticle audio={article.listenAudio} />}
        />

        <div className={headings.length < 3 ? 'article-body' : 'article-body article-body-toc'}>
          <InThisArticle headings={headings} />
          <div className="min-w-0">
            {/* Body content with inline modules */}
            {body ? <BlogArticleBody body={body} /> : <BodyMissing />}

            <CoderCornerSnippet
              codeSnippet={post.codeSnippet}
              language={post.language}
              repoUrl={post.repoUrl}
              body={post.body}
            />

            <TagsRow tags={post.tags} />

            <Separator className="my-8" />
            <BackLink backPath={backPath} backLabel={backLabel} />

            {/* Shown only when the owner's signup placement includes blog posts (#557). */}
            <PlacedNewsletterSignup where="blogEnd" source="blog-post" className="mt-10" />
          </div>
        </div>
      </article>
    </div>
  );
}
