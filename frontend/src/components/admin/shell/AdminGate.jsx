import React from 'react';
import { Link } from 'react-router';
import BrandLogo from '@/components/shared/BrandLogo';

/**
 * The screen in front of the portal: the midnight panel with the logo and the
 * word Admin, and beside it one thing to do. Signing in, being refused and a
 * check that could not run all use it, so the door looks the same each time.
 *
 * @param {object} props
 * @param {string} props.title
 * @param {React.ReactNode} props.lead one or two sentences under the title
 * @param {React.ReactNode} props.children the buttons, and any message
 */
export default function AdminGate({ title, lead, children }) {
  return (
    <div className="admin-gate">
      <div className="admin-gate-side">
        <BrandLogo className="size-24 md:size-48" />
        <span className="admin-tag">Admin</span>
        <p className="type-section-title m-0">Where Hybrid Cloud Works is written and run</p>
      </div>
      <div className="admin-gate-main">
        <h1 className="type-page-title m-0">{title}</h1>
        <p className="type-lead m-0 text-ink-2">{lead}</p>
        <div className="mt-2 flex flex-col items-start gap-4">{children}</div>
        <Link to="/" className="flex min-h-11 items-center text-link underline underline-offset-4">
          Back to the site
        </Link>
      </div>
    </div>
  );
}
