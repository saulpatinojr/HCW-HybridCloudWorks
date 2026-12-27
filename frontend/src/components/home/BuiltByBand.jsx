/**
 * Who builds and writes the site, with links to the About page and the
 * Speaking page. The name and the role are the ones the About page shows
 * (about/aboutProfile.js); nothing else is said about the person here.
 */
import React from 'react';
import { Link } from 'react-router';
import { OWNER_NAME, OWNER_ROLE } from '@/pages/shared/about/aboutProfile';

const BAND_LINK =
  'inline-flex min-h-11 items-center font-semibold text-link underline decoration-1 underline-offset-4 whitespace-nowrap';

export default function BuiltByBand() {
  return (
    <section
      aria-label="Who builds this site"
      data-testid="built-by-band"
      className="flex flex-col gap-x-8 gap-y-2 rounded-xl bg-low px-6 py-6 md:flex-row md:items-center md:justify-between md:px-8"
    >
      <p className="type-card-title m-0 text-ink">
        {`Hybrid Cloud Works is built and written by ${OWNER_NAME}, ${OWNER_ROLE}.`}
      </p>
      <p className="m-0 flex gap-6">
        <Link to="/about" className={BAND_LINK}>
          About me
        </Link>
        <Link to="/speaking" className={BAND_LINK}>
          Speaking
        </Link>
      </p>
    </section>
  );
}
