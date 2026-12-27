/**
 * A learning-resource card's link. An entry that carries `to` is a page on
 * this site and is routed; one that carries `url` is external and opens in
 * a new tab.
 */
import React from 'react';
import { Link } from 'react-router';

export default function ResourceLink({ resource, className, children }) {
  if (resource.to) {
    return (
      <Link to={resource.to} className={className}>
        {children}
      </Link>
    );
  }
  return (
    <a href={resource.url} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}
