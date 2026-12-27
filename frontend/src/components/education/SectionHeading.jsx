/**
 * The Learn pages' section heading: an `<h2>` in the site's section
 * size. Extracted for `/education/labs` (#681) so a
 * page adding a section writes one line rather than repeating the markup.
 */
import React from 'react';
import { cn } from '@/lib/utils';

export default function SectionHeading({ id, className = 'mb-6', children }) {
  return (
    <h2 id={id} className={cn('type-section-title text-ink', className)}>
      {children}
    </h2>
  );
}
