import React from 'react';
import { cn } from '@/lib/utils';

/**
 * The Hybrid Cloud Works symbol: a cloud with data falling from it.
 *
 * Its two colours are the `--logo-cloud` and `--logo-data` tokens in
 * index.css: midnight blue and a paler blue on HCW's own pages, and one
 * colour, the words' own, on a provider's page, where HCW's blue would argue
 * with the provider's colours. Never draw it in any other colour.
 *
 * `small` is the drawing for sizes under about 48px: the ring in the middle
 * is a solid dot, because a ring that small closes up.
 *
 * The files for places that take a file and not a component (the browser tab,
 * a phone's home screen, a shared link) are in public/icons/hcw.
 *
 * @param {object} props
 * @param {string} [props.title] - Its spoken name. Leave it out beside the site's name, or inside a link that has one.
 */
export default function BrandLogo({ className, small = false, title }) {
  const name = title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true };
  return (
    <svg viewBox="0 0 64 64" className={cn('shrink-0', className)} {...name}>
      {small ? (
        <>
          <path
            fill="var(--logo-cloud)"
            d="M16 39A13 13 0 0 1 16.86 13.03A18.5 18.5 0 0 1 52.29 17.24A11 11 0 0 1 50 39Z"
          />
          <g fill="var(--logo-data)">
            <rect x="8" y="44" width="10" height="18" rx="5" />
            <circle cx="32" cy="53" r="8.5" />
            <rect x="46" y="44" width="10" height="18" rx="5" />
          </g>
        </>
      ) : (
        <>
          <path
            fill="var(--logo-cloud)"
            d="M15.5 39.5A12.5 12.5 0 0 1 15.5 14.5A18.5 18.5 0 0 1 51.4 18.54A10.5 10.5 0 0 1 50.5 39.5Z"
          />
          <g fill="var(--logo-data)">
            <rect x="9" y="45" width="8" height="17" rx="4" />
            <path d="M32 45A8.75 8.5 0 0 1 32 62A8.75 8.5 0 0 1 32 45ZM32 50.6A3.15 2.9 0 0 0 32 56.4A3.15 2.9 0 0 0 32 50.6Z" />
            <rect x="47" y="45" width="8" height="17" rx="4" />
          </g>
        </>
      )}
    </svg>
  );
}
