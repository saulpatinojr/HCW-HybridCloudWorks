import React from 'react';
import ResponsiveCoverImage from '@/components/shared/ResponsiveCoverImage';
import CoverArt from '@/components/shared/CoverArt';
import { coverTopic } from '@/lib/coverTopic';
import { cn } from '@/lib/utils';

/**
 * The nine stock covers an editor can choose (public/images/default-heroes).
 * They are one picture for each provider, so a list of them is one tile over
 * and over. A drawn cover stands in for them on the page; the stored address
 * stays, and a shared link still shows it.
 */
const STOCK_COVER = /\/images\/default-heroes\/[a-z]+\.png$/i;

/**
 * The picture of one article: its own cover, or a drawn one when it has none,
 * has a stock one, or its file does not load. There is never an empty frame.
 *
 * It fills the box it is given; the caller sets the shape.
 *
 * @param {object} props
 * @param {string} props.title
 * @param {string} [props.src]
 * @param {object} [props.variants]
 * @param {string} [props.provider] whose colours a drawn cover has
 * @param {string} [props.category]
 * @param {string} [props.topic] what to draw, when the words need not decide
 * @param {number} [props.place] its place in a list (CoverArt)
 * @param {string} [props.alt] '' where the title stands beside it
 */
export default function ArticleCover({
  title,
  src,
  variants,
  provider,
  category,
  topic,
  place,
  alt = '',
  className,
  ...image
}) {
  const art = (
    <CoverArt
      provider={provider}
      topic={topic ?? coverTopic(category, title)}
      seed={title}
      place={place}
      className={className}
    />
  );
  return (
    <ResponsiveCoverImage
      src={STOCK_COVER.test(src || '') ? '' : src}
      variants={variants}
      alt={alt}
      className={cn('block h-full w-full object-cover', className)}
      fallback={art}
      {...image}
    />
  );
}
