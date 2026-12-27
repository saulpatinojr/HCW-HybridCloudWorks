import React, { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { Skeleton } from '@/components/performance/Skeleton';
import ShareVia from '@/components/shared/ShareVia';
import ResponsiveCoverImage from '@/components/shared/ResponsiveCoverImage';
import { cn } from '@/lib/utils';
import { resolveMediaUrl } from '../../lib/functionsBase';

// The smaller pieces of BlogDetailTemplate, split out so the page itself
// reads top to bottom.

export function BlogDetailSkeleton() {
  return (
    <div className="page-shell-narrow">
      <Skeleton variant="button" className="mb-8 w-32" />
      <Skeleton variant="rect" className="mb-8 h-64 rounded-xl" />
      <Skeleton variant="heading" className="mb-4 w-3/4" />
      <Skeleton variant="heading" className="mb-8 w-1/2" />
      <div className="flex gap-6 mb-8">
        <Skeleton variant="text" className="w-32" />
        <Skeleton variant="text" className="w-24" />
        <Skeleton variant="text" className="w-20" />
      </div>
      <div className="space-y-3">
        <Skeleton variant="text" />
        <Skeleton variant="text" />
        <Skeleton variant="text" className="w-5/6" />
        <Skeleton variant="text" />
        <Skeleton variant="text" className="w-4/5" />
        <Skeleton variant="text" />
        <Skeleton variant="text" className="w-3/4" />
      </div>
    </div>
  );
}

export function ArticleNotFound({ backPath, backLabel }) {
  return (
    <div className="page-shell-narrow">
      <h1 className="type-page-title m-0 text-ink">Article not found</h1>
      <p className="type-lead mt-3 mb-6 text-ink-2">
        This article doesn&apos;t exist or hasn&apos;t been published yet.
      </p>
      <Link
        to={backPath}
        className="inline-flex min-h-12 items-center gap-2 rounded-btn bg-primary px-6 font-semibold text-primary-foreground no-underline hover:bg-primary/90"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {backLabel}
      </Link>
    </div>
  );
}

export function ArticleHelmet({ post, previewMode, canonicalUrl }) {
  if (previewMode) {
    return (
      <Helmet>
        <title>{`Preview: ${post.title} | HCW`}</title>
        {/* A preview URL is semi-secret and temporary — never indexed. */}
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
    );
  }
  return (
    <Helmet>
      <title>{`${post.title} | HCW`}</title>
      <meta name="description" content={post.summary} />
      <link rel="canonical" href={canonicalUrl} />
      {/* Open Graph */}
      <meta property="og:type" content="article" />
      <meta property="og:title" content={`${post.title} | HCW`} />
      <meta property="og:description" content={post.summary} />
      <meta property="og:url" content={canonicalUrl} />
      {post.imageUrl && <meta property="og:image" content={resolveMediaUrl(post.imageUrl)} />}
      {/* Twitter Card */}
      <meta name="twitter:card" content={post.imageUrl ? 'summary_large_image' : 'summary'} />
      <meta name="twitter:title" content={`${post.title} | HCW`} />
      <meta name="twitter:description" content={post.summary} />
      {post.imageUrl && <meta name="twitter:image" content={resolveMediaUrl(post.imageUrl)} />}
    </Helmet>
  );
}

function ForgeGradeLine({ forgeGrade }) {
  if (typeof forgeGrade?.overall !== 'number') return null;
  return (
    <>
      {', '}Forge grade:{' '}
      <span className="font-medium">
        {forgeGrade.overall}
        {typeof forgeGrade.threshold === 'number' ? ` / threshold ${forgeGrade.threshold}` : ''}
      </span>
    </>
  );
}

// Preview banner: what this is and where it stands
export function PreviewBanner({ article }) {
  const findings = article.forgeGrade?.seo?.findings;
  return (
    <div className="mb-8 rounded-xl border border-warn-border bg-warn-soft px-6 py-4">
      <p className="m-0 font-semibold text-warn">Preview, not live</p>
      <p className="mt-1 text-ink-2">
        Status: <span className="font-medium">{article.contentStatus || 'unknown'}</span>
        <ForgeGradeLine forgeGrade={article.forgeGrade} />
      </p>
      {/* SEO advisories: informational only — they never gate approval */}
      {Array.isArray(findings) && findings.length > 0 && (
        <ul className="mt-2 list-disc pl-6 text-sm text-ink-2">
          {findings.map((finding) => (
            <li key={finding.key}>{finding.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The cover beside the title. A picture that fails to load takes its frame with it. */
function CoverImage({ post, onGone }) {
  return (
    <ResponsiveCoverImage
      src={resolveMediaUrl(post.imageUrl)}
      variants={post.imageVariants}
      alt={post.title}
      width="1200"
      height="630"
      fetchPriority="high"
      loading="eager"
      decoding="async"
      sizes="(max-width: 1024px) 100vw, 560px"
      className="aspect-[1200/630] w-full rounded-xl bg-low object-cover"
      onError={onGone}
    />
  );
}

/** Title, who wrote it and when, and the cover at its side. */
export function ArticleHeader({ post, audio }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const cover = post.imageUrl && failedUrl !== post.imageUrl;
  const facts = [post.date, post.readTime].filter(Boolean);
  return (
    <header
      className={cn(
        'mb-10 grid gap-8 md:mb-12',
        cover && 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center lg:gap-12'
      )}
    >
      <div className="min-w-0">
        <h1 className="type-page-title m-0 text-ink">{post.title}</h1>
        <p className="blog-detail-meta mt-6 mb-6">
          <b className="block font-semibold text-ink">{post.author || 'HCW Team'}</b>
          <span className="text-ink-2">{facts.join(', ')}</span>
        </p>
        {audio}
        <ShareVia title={post.title} summary={post.summary} />
      </div>
      {cover && <CoverImage post={post} onGone={() => setFailedUrl(post.imageUrl)} />}
    </header>
  );
}

/** The article's main headings, beside it on a wide screen. */
export function InThisArticle({ headings }) {
  if (headings.length < 3) return null;
  return (
    <nav aria-label="In this article" className="article-toc">
      <h2 className="m-0 mb-3 text-base font-semibold text-ink">In this article</h2>
      <ol>
        {headings.map(({ id, text }) => (
          <li key={id}>
            <a href={`#${id}`}>{text}</a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function BodyMissing() {
  return (
    <p className="mb-12 rounded-xl bg-low px-6 py-12 text-ink-2">
      The full article is not available yet. Check back soon.
    </p>
  );
}

export function TagsRow({ tags }) {
  if (tags.length === 0) return null;
  return (
    <ul aria-label="Topics" className="mt-12 mb-0 flex list-none flex-wrap gap-2 p-0">
      {tags.map((tag) => (
        <li key={tag} className="rounded-sm bg-soft px-3 py-1 text-sm font-semibold text-on-soft">
          {tag}
        </li>
      ))}
    </ul>
  );
}

export function BackLink({ backPath, backLabel, className = '' }) {
  return (
    <Link
      to={backPath}
      className={`inline-flex min-h-11 items-center gap-2 font-semibold text-link underline decoration-1 underline-offset-4 ${className}`}
    >
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />
      {backLabel}
    </Link>
  );
}
