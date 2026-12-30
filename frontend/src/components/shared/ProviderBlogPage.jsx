import React, { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router';
import { useBlogData } from '@/hooks/useBlogData';
import { Skeleton } from '@/components/performance/Skeleton';
import ArticleCover from '@/components/shared/ArticleCover';
import FilterChips from '@/components/shared/FilterChips';
import PageIntro from '@/components/shared/PageIntro';
import PageSection from '@/components/shared/PageSection';
import NoIndex from '@/components/shared/NoIndex';
import { PROVIDER_LABELS as PROVIDER_DISPLAY_NAMES } from '@/lib/providerRegistry';
import { routes } from '@/lib/routeFactory';

// ── Constants ────────────────────────────────────────────────────────────────

const CATEGORIES = ['All', 'Architecture', 'Security', 'Cost Optimization', 'Hybrid Cloud', 'AI'];

// ── Category classifier ──────────────────────────────────────────────────────

const KEYWORD_MAP = {
  Architecture: [
    'architecture',
    'design',
    'landing zone',
    'well-architected',
    'waf',
    'pattern',
    'microservice',
    'serverless',
    'event-driven',
    'blueprint',
    'reference architecture',
    'infrastructure',
    'network',
    'vpc',
    'subnet',
    'topology',
    'diagram',
  ],
  Security: [
    'security',
    'zero trust',
    'iam',
    'identity',
    'compliance',
    'governance',
    'encryption',
    'siem',
    'soc',
    'threat',
    'vulnerability',
    'pen test',
    'audit',
    'defender',
    'sentinel',
    'shield',
    'waf',
    'policy',
    'rbac',
    'mfa',
    'oauth',
    'jwt',
  ],
  'Cost Optimization': [
    'cost',
    'finops',
    'budget',
    'savings',
    'optimization',
    'pricing',
    'billing',
    'rightsizing',
    'reserved',
    'spot',
    'commitment',
    'waste',
    'spend',
    'roi',
    'chargeback',
    'showback',
    'tagging',
    'allocation',
  ],
  'Hybrid Cloud': [
    'hybrid',
    'multi-cloud',
    'multicloud',
    'on-premises',
    'on-prem',
    'arc',
    'anthos',
    'outposts',
    'edge',
    'connectivity',
    'vpn',
    'expressroute',
    'direct connect',
    'migration',
    'lift and shift',
    'datacenter',
  ],
  AI: [
    'ai',
    'ml',
    'machine learning',
    'deep learning',
    'llm',
    'gpt',
    'openai',
    'copilot',
    'vertex',
    'sagemaker',
    'bedrock',
    'cognitive',
    'nlp',
    'neural',
    'generative',
    'vector',
    'embedding',
    'rag',
    'inference',
    'model',
    'automation',
    'container',
    'kubernetes',
    'k8s',
    'docker',
    'aks',
    'eks',
    'gke',
    'helm',
    'devops',
    'ci/cd',
    'pipeline',
    'devsecops',
  ],
};

function classifyCategory(tags = [], title = '', existingCategory = '') {
  // If the doc already carries one of our 5 canonical categories, honour it
  if (CATEGORIES.slice(1).includes(existingCategory)) return existingCategory;

  const haystack = [
    ...tags.map((t) => String(t).toLowerCase()),
    String(title).toLowerCase(),
    String(existingCategory).toLowerCase(),
  ].join(' ');

  const scores = {};
  for (const [cat, keywords] of Object.entries(KEYWORD_MAP)) {
    scores[cat] = keywords.filter((kw) => haystack.includes(kw)).length;
  }

  const [bestCat, bestScore] = Object.entries(scores).sort((a, b) => b[1] - a[1])[0] || [];
  return bestScore > 0 ? bestCat : 'Architecture';
}

// ── Sub-components ───────────────────────────────────────────────────────────

const PRIMARY_LINK =
  'inline-flex min-h-12 items-center rounded-btn bg-primary px-6 font-semibold text-primary-foreground no-underline hover:bg-primary/90';

function SkeletonGrid() {
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="space-y-3 rounded-xl border bg-card p-6">
          <Skeleton variant="rect" className="h-4 w-24" />
          <Skeleton variant="heading" />
          <Skeleton variant="text" />
          <Skeleton variant="text" className="w-4/5" />
          <Skeleton variant="text" className="w-3/5" />
        </div>
      ))}
    </div>
  );
}

function LeadSkeleton() {
  return (
    <div className="mb-12 grid overflow-hidden rounded-xl border bg-card lg:grid-cols-2">
      <Skeleton variant="rect" className="aspect-[1200/630] w-full rounded-none" />
      <div className="space-y-4 p-8">
        <Skeleton variant="heading" className="w-3/4" />
        <Skeleton variant="text" />
        <Skeleton variant="text" className="w-2/3" />
      </div>
    </div>
  );
}

/** Who, when and how long, in one line; what is missing is left out. */
function PostFacts({ post, author = false }) {
  const facts = [author && post.author, post.date, post.readTime].filter(Boolean);
  return <p className="m-0 text-ink-2">{facts.join(', ')}</p>;
}

/** The cover in its frame: the article's own, or a drawn one in the hub's colours. */
function Cover({ post, provider, loading, place }) {
  return (
    <div className="aspect-[1200/630] w-full shrink-0 overflow-hidden bg-soft">
      <ArticleCover
        title={post.title}
        src={post.imageUrl}
        variants={post.imageVariants}
        provider={provider}
        category={post.classifiedCategory}
        place={place}
        loading={loading}
      />
    </div>
  );
}

/** The newest article, large. */
function LeadArticle({ post, provider }) {
  if (!post) return null;
  return (
    <article className="mb-12 grid overflow-hidden rounded-xl border bg-card lg:grid-cols-2">
      {/* The picture fills this half when the words beside it are taller than a cover. Its width is
          set (Cover), or the shape would draw it wider than the half and under the words. */}
      <div className="grid [&>*]:h-full [&>*]:min-h-full">
        <Cover post={post} provider={provider} loading="eager" />
      </div>
      <div className="p-6 md:p-8 lg:self-center">
        <p className="m-0 font-semibold text-ink-2">Newest, {post.classifiedCategory}</p>
        <h2 className="type-section-title mt-1 mb-0 text-ink">{post.title}</h2>
        <p className="mt-3 mb-4 line-clamp-3 text-ink-2">{post.description}</p>
        <PostFacts post={post} author />
        <Link to={`/${provider}/blog/${post.slug}`} className={`${PRIMARY_LINK} mt-6`}>
          Read this article
        </Link>
      </div>
    </article>
  );
}

function BlogCard({ post, provider, place }) {
  return (
    <article className="flex">
      <Link
        to={`/${provider}/blog/${post.slug}`}
        className="group flex w-full flex-col overflow-hidden rounded-xl border bg-card text-ink no-underline"
      >
        <Cover post={post} provider={provider} loading="lazy" place={place} />
        <div className="flex grow flex-col p-6">
          <p className="m-0 font-semibold text-ink-2">{post.classifiedCategory}</p>
          <h3 className="type-card-title mt-1 mb-0 line-clamp-3 text-ink group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4">
            {post.title}
          </h3>
          <p className="mt-2 mb-4 line-clamp-3 text-ink-2">{post.description}</p>
          <div className="mt-auto">
            <PostFacts post={post} />
          </div>
        </div>
      </Link>
    </article>
  );
}

/**
 * What a provider's blog page says when it has no articles at all. It says so
 * plainly, and points to what this provider does have: its hub. It never sends
 * the reader to another provider's articles.
 */
function NoArticlesYet({ provider }) {
  const name = PROVIDER_DISPLAY_NAMES[provider] || provider;
  return (
    <section className="mb-16 rounded-xl bg-low px-6 py-12 md:px-8" data-testid="no-articles-yet">
      <p className="type-lead m-0 text-ink">
        I have not published {name} articles here yet. They are coming, and each one will be
        specific to {name}.
      </p>
      <Link to={routes.landing(provider)} className={`${PRIMARY_LINK} mt-6`}>
        See all of {name}
      </Link>
    </section>
  );
}

/** Shown in the grid when the list of articles could not be read. */
function CouldNotReadArticles() {
  return (
    <div className="rounded-xl bg-low px-6 py-12" role="alert" data-testid="articles-not-read">
      <p className="type-lead m-0 text-ink">The articles could not be loaded.</p>
      <p className="mt-2 mb-0 text-ink-2">Please try again shortly.</p>
    </div>
  );
}

/** Which of its four states the grid is in. */
function gridStateOf({ loading, failed, count }) {
  if (loading) return 'loading';
  if (failed) return 'failed';
  return count > 0 ? 'posts' : 'empty';
}

/** The grid under the category buttons: loading, could not be read, the cards, or an empty category. */
function ArticleGrid({ state, posts, provider, onShowAll }) {
  if (state === 'loading') return <SkeletonGrid />;
  if (state === 'failed') return <CouldNotReadArticles />;
  if (state === 'posts') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {posts.map((post, place) => (
          <BlogCard key={post.id} post={post} provider={provider} place={place} />
        ))}
      </div>
    );
  }
  return (
    <div className="rounded-xl bg-low px-6 py-12">
      <p className="type-lead m-0 text-ink">No articles in this category yet.</p>
      <button
        type="button"
        onClick={onShowAll}
        className="mt-4 min-h-11 rounded-btn bg-soft px-6 font-semibold text-on-soft"
      >
        View all articles
      </button>
    </div>
  );
}

// ── Main component ───────────────────────────────────────────────────────────

/**
 * The article list of a provider hub: the newest one large, then the last
 * twenty as cards, narrowed by category.
 *
 * Props:
 *  provider  – the hub, as it stands in the address
 *  title     – the page's <h1>
 *  subtitle  – the sentence under it
 *  metaTitle – <title> tag text
 *  metaDesc  – <meta description> content
 */
export default function ProviderBlogPage({ provider, title, subtitle, metaTitle, metaDesc }) {
  const [selectedCategory, setSelectedCategory] = useState('All');
  const { posts: rawPosts, loading, error } = useBlogData(provider);

  // True only once the list has been read and holds nothing. Not while it is
  // still loading: the page as built ahead of time is the loading state, and
  // that is what a search engine reads first. Not after a failed read either,
  // because then nobody knows whether there are articles.
  const noArticlesAtAll = !loading && !error && rawPosts.length === 0;

  // Classify every post into one of the 5 canonical categories
  const posts = rawPosts.map((post) => ({
    ...post,
    classifiedCategory: classifyCategory(post.tags, post.title, post.category),
  }));

  // Sort newest-first by date string (ISO or formatted)
  const sorted = [...posts].sort((a, b) => {
    const aMs = a.date ? new Date(a.date).getTime() : 0;
    const bMs = b.date ? new Date(b.date).getTime() : 0;
    return bMs - aMs;
  });

  // Grid pool: last 20 (by recency)
  const poolPosts = sorted.slice(0, 20);

  // Filtered grid
  const gridPosts =
    selectedCategory === 'All'
      ? poolPosts
      : poolPosts.filter((p) => p.classifiedCategory === selectedCategory);

  const showGridSkeleton = loading && rawPosts.length === 0;
  // The read failed and there is nothing to show in its place. Not "no
  // articles": nobody knows that until the list has been read.
  const readFailed = Boolean(error) && rawPosts.length === 0;
  const gridState = gridStateOf({
    loading: showGridSkeleton,
    failed: readFailed,
    count: gridPosts.length,
  });
  const gridTitle = selectedCategory === 'All' ? 'Latest articles' : `${selectedCategory} articles`;

  return (
    <>
      <Helmet>
        <title>{metaTitle}</title>
        <meta name="description" content={metaDesc} />
        <meta property="og:title" content={metaTitle} />
        <meta property="og:description" content={metaDesc} />
      </Helmet>
      {/* An empty list is not worth finding in a search. The tag goes away by
          itself once the provider has an article. */}
      {noArticlesAtAll && <NoIndex />}

      <div className="page-shell flex-grow">
        <PageIntro title={title} lead={subtitle} />

        {showGridSkeleton ? <LeadSkeleton /> : <LeadArticle post={sorted[0]} provider={provider} />}

        {noArticlesAtAll ? (
          <NoArticlesYet provider={provider} />
        ) : (
          <ArticleFilterAndGrid
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            gridTitle={gridTitle}
            gridCount={gridPosts.length}
          >
            <ArticleGrid
              state={gridState}
              posts={gridPosts}
              provider={provider}

              onShowAll={() => setSelectedCategory('All')}
            />
          </ArticleFilterAndGrid>
        )}
      </div>
    </>
  );
}

/** The heading, the category buttons and, under them, the articles. */
function ArticleFilterAndGrid({
  selectedCategory,
  onSelectCategory,
  gridTitle,
  gridCount,
  children,
}) {
  return (
    <PageSection
      title={
        <>
          {gridTitle} <span className="font-normal text-ink-2">({gridCount})</span>
        </>
      }
      className="mb-16"
    >
      <FilterChips
        label="Filter by category"
        options={CATEGORIES}
        value={selectedCategory}
        onChange={onSelectCategory}
        className="mb-8"
      />
      {children}
    </PageSection>
  );
}
