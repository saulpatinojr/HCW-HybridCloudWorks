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
  xs: { tile: 'h-6 w-6', image: 'h-4 w-4', letter: 'text-xs' },
  sm: { tile: 'h-8 w-8', image: 'h-5 w-5', letter: 'text-sm' },
  md: { tile: 'h-11 w-11', image: 'h-7 w-7', letter: 'text-base' },
};

/** The picture or pictures of a logo, one for each theme where they differ. */
function LogoPictures({ logo, className }) {
  if (logo.light === logo.dark) {
    return <img src={logo.light} alt="" className={className} loading="lazy" decoding="async" />;
  }
  return (
    <>
      <img
        src={logo.light}
        alt=""
        className={cn(className, 'dark:hidden')}
        loading="lazy"
        decoding="async"
      />
      <img
        src={logo.dark}
        alt=""
        className={cn(className, 'hidden dark:inline')}
        loading="lazy"
        decoding="async"
      />
    </>
  );
}

/**
 * A logo with no tile round it, for the inside of a chip or a line of text.
 * It draws nothing for a name that has no logo, so a chip for an unknown
 * name is its words alone.
 *
 * @param {object} props
 * @param {string} props.name the brand's name, or the id a list gives it
 * @param {string} [props.className] the picture's size (`h-3.5 w-3.5`)
 */
export function LogoMark({ name, className = 'h-3.5 w-3.5' }) {
  const logo = organisationLogo(name);
  if (!logo) return null;
  return (
    <span aria-hidden="true" data-testid="logo-mark" className="inline-flex shrink-0 items-center">
      <LogoPictures logo={logo} className={cn(className, 'object-contain')} />
    </span>
  );
}

const LOGO_ICONS = new Map();

/**
 * A brand's logo as an icon component, for the places that take one
 * (`CardHeading`'s `icon`, a `StatTile`'s `icon`). It takes the size from
 * the `className` those places pass, the way a line icon does. The same
 * name always answers the same component, so React does not remount it.
 *
 * @param {string} name the brand's name, or the id a list gives it
 * @returns {React.ComponentType<{className?: string}>}
 */
export function logoIcon(name) {
  if (!LOGO_ICONS.has(name)) {
    const BrandLogoIcon = ({ className }) => <LogoMark name={name} className={className} />;
    LOGO_ICONS.set(name, BrandLogoIcon);
  }
  return LOGO_ICONS.get(name);
}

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
      {logo && <LogoPictures logo={logo} className={picture} />}
    </span>
  );
}
