import React, { useState } from 'react';
import { normalizePublicImageUrl } from '@/lib/blogUtils';
import { failedBeforePageStarted } from '@/lib/legacyImageUrl';
import { resolveMediaUrl } from '@/lib/functionsBase';
import { safeUrl } from '@/lib/safeUrl';

/**
 * Renders a cover image with WebP responsive variants when available.
 *
 * Backend (F9 — see Firebase-GCP-Cost-Inventory.md) emits Imagen-4 PNG
 * covers PLUS three WebP variants (640w / 1280w / 2048w) per image. This
 * component opts into `<img srcset>` when those variants exist and falls
 * back to a plain `<img src>` against the original PNG when they don't, or
 * when one fails to load. A picture that itself fails gives way to `fallback`.
 *
 * Props:
 *   src         – Original PNG URL (always set; fallback for old data)
 *   variants    – Optional { 640, 1280, 2048 } map of WebP URLs. May contain
 *                 nulls for individual widths if their upload failed.
 *   alt         – Accessibility text
 *   sizes       – CSS `sizes` attribute. Default targets a hero/card layout
 *                 that maxes out at ~1280px on desktop and falls to viewport
 *                 width on mobile. Override when used in narrow contexts.
 *   className   – Passed through to <img>
 *   loading     – 'lazy' | 'eager'. Default 'lazy'.
 *   fetchPriority – passthrough
 *   onError     – called when the picture itself fails, not when a smaller size does
 *   fallback    – drawn in place of a picture that is missing or fails
 *   width, height – passthrough (recommended for CLS prevention)
 */
function buildSrcset(variants) {
  if (!variants || typeof variants !== 'object') return null;
  const parts = [];
  // Use string keys because Firestore returns numeric keys as strings.
  const widths = ['640', '1280', '2048'];
  for (const w of widths) {
    const raw = variants[w] || variants[Number(w)];
    const normalized = normalizePublicImageUrl(raw);
    const resolved = normalized ? safeUrl(resolveMediaUrl(normalized), '') : '';
    if (resolved) {
      parts.push(`${resolved} ${w}w`);
    }
  }
  return parts.length > 0 ? parts.join(', ') : null;
}

export default function ResponsiveCoverImage({
  src,
  variants,
  alt = '',
  sizes = '(max-width: 768px) 100vw, (max-width: 1280px) 70vw, 1280px',
  className,
  loading = 'lazy',
  fetchPriority,
  width,
  height,
  onError,
  fallback = null,
  ...rest
}) {
  // The addresses that failed to load: first the smaller sizes are dropped, then the picture.
  const [failed, setFailed] = useState([]);
  const normalizedSrc = normalizePublicImageUrl(src);
  const resolvedSrc = normalizedSrc ? safeUrl(resolveMediaUrl(normalizedSrc), '') : '';
  if (!resolvedSrc || failed.includes(resolvedSrc)) return fallback;

  const allSizes = buildSrcset(variants);
  const srcSet = failed.includes(allSizes) ? null : allSizes;

  const fail = (event) => {
    setFailed((earlier) => [...earlier, srcSet ?? resolvedSrc]);
    if (!srcSet) onError?.(event);
  };

  const imgProps = {
    src: resolvedSrc,
    alt,
    className,
    loading,
    width,
    height,
    ...rest,
    ref: (img) => {
      if (failedBeforePageStarted(img)) fail({ target: img });
    },
    onError: fail,
  };
  if (fetchPriority) imgProps.fetchPriority = fetchPriority;
  if (srcSet) {
    imgProps.srcSet = srcSet;
    imgProps.sizes = sizes;
  }

  // A new element once the smaller sizes are dropped, so the old one's failure is not read again.
  return <img key={srcSet ? 'sizes' : 'picture'} alt={alt} {...imgProps} />;
}
