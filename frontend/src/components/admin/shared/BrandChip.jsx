import React from 'react';
import { badgeVariants } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { organisationAccent } from '@/lib/organisationLogos';
import { LogoMark } from '@/components/admin/shared/OrganisationLogo';

/**
 * A chip that names a brand: a provider, a technology, a social network, a
 * certification issuer. It is the outline chip the lists already used, with
 * the brand's logo before the words and the brand's colour on its edge.
 *
 * A name the logo table does not have draws the same chip in grey with its
 * words alone, so a list of chips keeps one shape. The words are always
 * there, so the logo is decoration and hidden from a screen reader.
 *
 * It is a <span> with the Badge's own classes, not the Badge (a <div>), so
 * it may sit inside a paragraph or a label, where a <div> is not allowed.
 *
 * @param {object} props
 * @param {string} props.name   what the table is asked for: a name or an id
 * @param {React.ReactNode} [props.children] the words; `name` when left out
 * @param {string} [props.variant] the Badge variant, `outline` by default
 * @param {string} [props.className]
 */
export default function BrandChip({ name, children, variant = 'outline', className, ...rest }) {
  const accent = organisationAccent(name, 'org-chip');
  return (
    <span
      style={accent.style}
      className={cn(badgeVariants({ variant }), 'gap-1', accent.className, className)}
      {...rest}
    >
      <LogoMark name={name} />
      {children ?? name}
    </span>
  );
}
