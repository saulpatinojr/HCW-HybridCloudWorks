/**
 * A link to another place inside the admin: the router's link when the page
 * is under the router (so the page is not loaded again), a plain link
 * otherwise (a component drawn on its own in a test). `state` is what the
 * router carries beside the address, for text that must not be in it.
 */
import React from 'react';
import { Link, useInRouterContext } from 'react-router';

export default function AdminLink({
  to,
  state,
  className = 'underline',
  title,
  children,
  ...rest
}) {
  const routed = useInRouterContext();
  if (!routed) {
    return (
      <a href={to} className={className} title={title} {...rest}>
        {children}
      </a>
    );
  }
  return (
    <Link to={to} state={state} className={className} title={title} {...rest}>
      {children}
    </Link>
  );
}
