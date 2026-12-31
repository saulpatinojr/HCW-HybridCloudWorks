/**
 * The home page's opening: who built the site, what it is for, and the three
 * ways into it. The words are the owner's, approved on 2026-12-31; a change
 * to them is theirs to make. The name and role are the About page's own.
 */
import React from 'react';
import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { staticRoutes } from '@/lib/routeFactory';
import { OWNER_NAME, OWNER_ROLE } from '@/pages/shared/about/aboutProfile';

/** The three ways in, each a page of this site. */
export const WAYS_IN = Object.freeze([
  Object.freeze({
    name: 'Learn',
    says: 'The frameworks and ideas behind a sound design.',
    to: '/frameworks',
  }),
  Object.freeze({
    name: 'Design',
    says: 'Reference architectures and tools to plan your own.',
    to: staticRoutes.designs,
  }),
  Object.freeze({
    name: 'Practice',
    says: 'Hands-on labs, so it sticks.',
    to: '/education/labs',
  }),
]);

export default function HomeOpening() {
  return (
    <div className="home-hero" data-testid="home-opening">
      <div>
        <h1 className="type-display text-balance">Go beyond the diagram. Build it well.</h1>
        <p className="type-lead mt-4 text-ink-2">
          I&rsquo;m {OWNER_NAME}, a multi-cloud architect. I built Hybrid Cloud Works to share how I
          design for AWS, Azure, Google Cloud, VMware and FinOps, and to turn Well-Architected
          principles into something you can put to work.
        </p>
        <p className="mt-6 text-ink-2">
          Built by{' '}
          <Link to="/about" className="font-semibold text-ink underline underline-offset-4">
            {OWNER_NAME}
          </Link>
          , {OWNER_ROLE}.
        </p>
      </div>
      <ul className="m-0 grid list-none gap-3 p-0">
        {WAYS_IN.map((way) => (
          <li key={way.name}>
            <Link
              to={way.to}
              className="group flex items-center justify-between gap-6 rounded-xl border bg-card p-6 text-ink no-underline"
            >
              <span>
                <span className="type-section-title block group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4">
                  {way.name}
                </span>
                <span className="mt-2 block text-ink-2">{way.says}</span>
              </span>
              <ArrowRight className="size-6 shrink-0" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
