import React from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router';
import { buttonVariants } from '@/components/ui/button';
import PageIntro from '@/components/shared/PageIntro';
import { cn } from '@/lib/utils';
import { linkHasContent } from '@/data/sectionContent';

/**
 * The shape every Docker sub-page takes until its content is written
 * (owner request 2026-09-28): what the page will hold, a plain "Coming soon",
 * and links to what a visitor can already use.
 *
 * Static on purpose. None of these pages reads the content API, so none can
 * render an empty list or an error state that looks like missing data; the
 * page says what it is. When a page gets real content it stops using this.
 *
 * Not a `<header>` for the intro: the site styles `header` as its chrome.
 */

/** The same pill on every placeholder, so "coming soon" reads the same way everywhere. */
export function ComingSoon({ className = '' }) {
  return (
    <p
      className={`mb-0 inline-flex w-fit items-center gap-2 rounded-full bg-soft px-3 py-1 text-sm font-semibold text-on-soft ${className}`}
    >
      <span className="material-symbols-outlined icon-16" aria-hidden="true">
        construction
      </span>
      Coming soon
    </p>
  );
}

/**
 * A link out of a placeholder: a route on this site (`to`), a plain document
 * link on this site (`href`, for a `#section` the browser should scroll to on
 * load), or another site (`href` with `external`). A route to a section
 * with nothing published (data/sectionContent.js) is not drawn.
 */
export function PlaceholderLink({ link }) {
  if (link.to && !linkHasContent(link.to)) return null;
  const className = cn(buttonVariants({ variant: 'outline' }), 'gap-2 text-ink');
  const icon = link.external ? 'open_in_new' : 'arrow_forward';
  const content = (
    <>
      {link.label}
      <span className="material-symbols-outlined icon-16" aria-hidden="true">
        {icon}
      </span>
    </>
  );
  if (link.to) {
    return (
      <Link to={link.to} className={className}>
        {content}
      </Link>
    );
  }
  if (link.external) {
    return (
      <a
        href={link.href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${link.label} (opens in a new tab)`}
        className={className}
      >
        {content}
      </a>
    );
  }
  return (
    <a href={link.href} className={className}>
      {content}
    </a>
  );
}

/**
 * @param {object} props
 * @param {string} props.title - The page heading, and the start of its document title.
 * @param {string} props.description - One or two sentences on what the page will be.
 * @param {string[]} props.plans - What the page will cover, one line each.
 * @param {Array<{label: string, to?: string, href?: string, external?: boolean}>} props.links
 */
export default function DockerPlaceholderPage({ title, description, plans, links }) {
  return (
    <>
      <Helmet>
        <title>{`${title} | Hybrid Cloud Works`}</title>
        <meta name="description" content={description} />
      </Helmet>

      <div
        data-page="docker-placeholder"
        className="page-shell relative z-10 page-sections text-foreground"
      >
        <PageIntro title={title} lead={description} className="mb-0 md:mb-0">
          <ComingSoon className="mt-4" />
        </PageIntro>

        <section
          aria-labelledby="docker-plans-heading"
          className="rounded-xl border border-border bg-card p-6 md:p-8"
        >
          <h2 id="docker-plans-heading" className="type-card-title text-ink">
            What this page will cover
          </h2>
          <ul className="mt-4 list-disc space-y-2 pl-6 text-ink-2">
            {plans.map((plan) => (
              <li key={plan}>{plan}</li>
            ))}
          </ul>
        </section>

        <nav aria-label="Docker pages you can use now" className="relative flex flex-wrap gap-3">
          {links.map((link) => (
            <PlaceholderLink key={link.label} link={link} />
          ))}
        </nav>
      </div>
    </>
  );
}
