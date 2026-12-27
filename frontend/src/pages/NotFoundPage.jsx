import React from 'react';
import { Link } from 'react-router';
import { Helmet } from 'react-helmet-async';
import { buttonVariants } from '@/components/ui/button';

/**
 * `data-page="not-found"` is load-bearing, not decoration.
 *
 * The pre-render step renders every route in its manifest and writes the result
 * to disk. A path that is in the manifest but not in the router still renders
 * happily — as this page — and would be published as a real document at HTTP
 * 200, which is worse than not pre-rendering it: crawlers would index a 404 as
 * content. `scripts/prerender.mjs` looks for this attribute and fails the build
 * instead. Matching on the visible prose would work until someone reworded it.
 */
export default function NotFoundPage() {
  return (
    <div
      data-page="not-found"
      className="page-shell-narrow flex min-h-[60vh] items-center justify-center"
    >
      <Helmet>
        <title>Page not found | Hybrid Cloud Works</title>
      </Helmet>
      <section className="w-full rounded-xl bg-low p-8 text-center md:p-12">
        <h1 className="type-page-title text-ink">This page does not exist.</h1>
        <p className="type-lead mx-auto mt-4 text-ink-2">
          The link may be outdated, the page may have moved, or the address might be off by a
          character (404).
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link to="/" className={buttonVariants()}>
            Go home
          </Link>
          <Link to="/about#contact" className={buttonVariants({ variant: 'outline' })}>
            Contact
          </Link>
        </div>
      </section>
    </div>
  );
}
