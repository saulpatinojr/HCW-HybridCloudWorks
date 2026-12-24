import React, { useState } from 'react';
import { ImageOff } from 'lucide-react';
import { normalizePublicImageUrl } from '@/lib/blogUtils';
import { failedBeforePageStarted } from '@/lib/legacyImageUrl';
import { resolveMediaUrl } from '@/lib/functionsBase';
import { safeUrl } from '@/lib/safeUrl';
import { cn } from '@/lib/utils';

/**
 * Resolve a stored image URL through dead-URL filtering, cross-origin
 * Function App origin resolution, and safe-protocol checking.
 *
 * @param {unknown} src
 * @returns {string}
 */
export function resolveSafeMediaSrc(src) {
  const normalized = normalizePublicImageUrl(src);
  if (!normalized) return '';
  return safeUrl(resolveMediaUrl(normalized), '') || '';
}

/**
 * Renders an `<img>` whose `src` is always resolved via `resolveMediaUrl()`
 * and guarded by `safeUrl()`. If the URL is absent, retired, unsafe, or fails
 * to load (`onError`), renders a clean fallback instead of a broken image icon.
 *
 * Error state resets automatically when `resolvedSrc` changes (keyed by the
 * failed URL, avoiding effect-driven state resets).
 */
export default function MediaImage({
  src,
  alt = '',
  className,
  fallback = null,
  showMissingBadge = false,
  fallbackLabel = 'Missing file',
  fallbackClassName,
  onError,
  ...rest
}) {
  const resolvedSrc = resolveSafeMediaSrc(src);
  const [failedSrc, setFailedSrc] = useState(null);
  const fail = (event) => {
    setFailedSrc(resolvedSrc);
    onError?.(event);
  };
  const isBroken = !resolvedSrc || failedSrc === resolvedSrc;

  if (isBroken) {
    if (fallback !== null) return fallback;
    return (
      <div
        role="img"
        aria-label={alt || fallbackLabel}
        data-media-missing="true"
        className={cn(
          'flex flex-col items-center justify-center gap-1 bg-muted/60 text-muted-foreground',
          className,
          fallbackClassName
        )}
      >
        <ImageOff className="h-5 w-5 opacity-60" aria-hidden="true" />
        {showMissingBadge && (
          <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-medium text-destructive">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      className={className}
      ref={(img) => {
        if (failedBeforePageStarted(img)) fail({ target: img });
      }}
      onError={fail}
      {...rest}
    />
  );
}
