import React from 'react';
import { cn } from '@/lib/utils';
import { organisationAccent, organisationInitial, organisationLogo } from '@/lib/organisationLogos';

/**
 * A small square tile with the logo of the organisation that runs a program.
 *
 * The tile is the same size whether or not the organisation has a logo, so a
 * column of them lines up: with no logo it holds the name's first letter in
 * grey. It is decoration. The organisation's name is always printed beside
 * it, so the pictures carry no alt text and the tile is hidden from a screen
 * reader, which would otherwise read the name twice.
 *
 * A logo is drawn in the organisation's own colours. That is the one
 * exception to the portal's grey on these screens (owner request
 * 2026-12-24); see "Colour" in docs/standards/admin-design-system.md.
 *
 * Where a logo has a file for each theme, both are in the markup and `.dark`
 * on <html> hides one, as `components/shared/ProviderLogo.jsx` explains.
 */
const SIZES = {
  sm: { tile: 'h-8 w-8', image: 'h-5 w-5', letter: 'text-sm' },
  md: { tile: 'h-11 w-11', image: 'h-7 w-7', letter: 'text-base' },
};

export default function OrganisationLogo({ name, size = 'md', className }) {
  const logo = organisationLogo(name);
  const { tile, image, letter } = SIZES[size] || SIZES.md;
  const picture = cn(image, 'object-contain');
  // The tile's edge takes the organisation's colour; its inside stays the
  // page's own, so the logo is drawn on a plain ground.
  const accent = organisationAccent(name, 'org-tile');
  return (
    <span
      aria-hidden="true"
      data-testid="organisation-logo"
      style={accent.style}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-md border border-border bg-background',
        tile,
        accent.className,
        className
      )}
    >
      {!logo && (
        <span className={cn('font-medium text-muted-foreground', letter)}>
          {organisationInitial(name)}
        </span>
      )}
      {logo && logo.light === logo.dark && (
        <img src={logo.light} alt="" className={picture} loading="lazy" decoding="async" />
      )}
      {logo && logo.light !== logo.dark && (
        <>
          <img
            src={logo.light}
            alt=""
            className={cn(picture, 'dark:hidden')}
            loading="lazy"
            decoding="async"
          />
          <img
            src={logo.dark}
            alt=""
            className={cn(picture, 'hidden dark:inline')}
            loading="lazy"
            decoding="async"
          />
        </>
      )}
    </span>
  );
}
