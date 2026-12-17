/**
 * The homepage's one-line band under the hero: who builds and writes the
 * site, with links to the About page and the Speaking page. The name and the
 * role are the ones the About page shows (about/aboutProfile.js); nothing
 * else is said about the person here.
 */
import React from 'react';
import { Link } from 'react-router';
import { OWNER_NAME, OWNER_ROLE } from '@/pages/shared/about/aboutProfile';

const BAND_LINK =
  'font-semibold text-slate-900 dark:text-white underline underline-offset-2 hover:opacity-80 whitespace-nowrap';

export default function BuiltByBand() {
  return (
    <section
      aria-label="Who builds this site"
      data-testid="built-by-band"
      className="glass-panel rounded-xl px-5 py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-x-6 gap-y-2 text-sm"
    >
      <p className="text-slate-700 dark:text-(--subtitle-gray)">
        {`Hybrid Cloud Works is built and written by ${OWNER_NAME}, ${OWNER_ROLE}.`}
      </p>
      <p className="flex gap-5">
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
