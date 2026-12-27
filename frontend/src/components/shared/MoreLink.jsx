import React from 'react';
import { Link } from 'react-router';

/** The link beside a heading that opens the rest of a list. */
export default function MoreLink({ to, children }) {
  return (
    <Link
      to={to}
      className="inline-flex min-h-11 items-center font-semibold text-link underline underline-offset-4 decoration-1"
    >
      {children}
    </Link>
  );
}
