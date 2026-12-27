/**
 * PreviewPage — /preview/:id?t={token} (T-606).
 *
 * The staging view behind the signed link the Telegram approval loop sends:
 * fetches GET public/preview/{id}?t= (the HMAC token is the whole
 * authorization) and renders the article through BlogDetailTemplate in
 * preview mode — noindex, no canonical/OG, no back link, and a status
 * banner in place of the public chrome. The server answers an identical 404
 * for every invalid case, so "not found" here covers bad and expired links
 * alike, on purpose.
 *
 * Deliberately outside ProviderLayout: a preview link must stand alone.
 * Excluded from prerender by construction (scripts/prerender-entry.jsx
 * enumerates routes; nothing enumerates /preview) and disallowed in
 * robots.txt.
 */
import React from 'react';
import { Helmet } from 'react-helmet-async';
import { useParams, useSearchParams } from 'react-router';
import BlogDetailTemplate from '@/components/templates/BlogDetailTemplate';
import { VALID_PROVIDERS } from '@/context/ProviderContext';
import { fetchPreviewContentItem } from '@/lib/publicApi';
import { usePublicData } from '@/hooks/usePublicData';
import { Skeleton } from '@/components/performance/Skeleton';

/**
 * The provider a draft previews as: the router's own list, so a provider the
 * site serves can always be previewed as itself. This was a copy of that list
 * without Docker, so a Docker draft previewed with AWS's theme and links
 * until #775.
 */
export function providerKeyOf(item) {
  const raw = String(item?.['Cloud Provider'] || item?.cloudProvider || '').toLowerCase();
  if (VALID_PROVIDERS.includes(raw)) return raw;
  if (raw.includes('google')) return 'gcp';
  return 'aws';
}

export default function PreviewPage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('t') || '';

  const { data: item, loading } = usePublicData(
    () => fetchPreviewContentItem(id, token),
    id && token ? `preview:${id}:${token}` : ''
  );

  if (loading) {
    return (
      <div className="page-shell-narrow">
        <Helmet>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
        <Skeleton variant="rect" className="mb-8 h-64 rounded-xl" />
        <Skeleton variant="heading" className="mb-4 w-3/4" />
        <div className="space-y-3">
          <Skeleton variant="text" />
          <Skeleton variant="text" />
          <Skeleton variant="text" className="w-5/6" />
        </div>
      </div>
    );
  }

  if (!item) {
    return (
      <div className="page-shell-narrow text-center">
        <Helmet>
          <title>Preview unavailable | HCW</title>
          <meta name="robots" content="noindex, nofollow" />
        </Helmet>
        <h1 className="type-page-title mb-4 text-slate-900 dark:text-white">Preview unavailable</h1>
        <p className="text-slate-700 dark:text-slate-400">
          This preview link is invalid, has expired, or the draft is no longer at a previewable
          stage. Ask for a fresh link.
        </p>
      </div>
    );
  }

  return <BlogDetailTemplate provider={providerKeyOf(item)} previewItem={item} previewMode />;
}
