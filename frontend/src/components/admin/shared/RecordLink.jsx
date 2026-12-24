/**
 * A record's name as a link to the record, on the admin Page that holds it
 * (Ambassador, Integrations).
 *
 * It is a real link, so it can be opened in a new tab or copied. An ordinary
 * click stays on the page: it calls `onOpen`, which moves to the record the
 * way the Page's own buttons do, without loading the page again. For a link
 * to another admin Page, use AdminLink beside this file.
 *
 * `title` says where the link goes. It is shown on hover, and read to a
 * screen reader as the link's description (a `title` alone is not read
 * reliably).
 */
import React, { useId } from 'react';

/** The keys that ask the browser for a new tab or window; a click with one is left to the browser. */
const MODIFIERS = ['metaKey', 'ctrlKey', 'shiftKey', 'altKey'];
const plainClick = (event) => event.button === 0 && !MODIFIERS.some((key) => event[key]);

// Dotted at rest, so the name reads as a link on a phone too, where nothing hovers.
const LOOK =
  'rounded-sm underline decoration-dotted underline-offset-4 hover:decoration-solid focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export default function RecordLink({ href, onOpen, title, className = '', children }) {
  const describedBy = useId();
  return (
    <>
      <a
        href={href}
        title={title}
        aria-describedby={title ? describedBy : undefined}
        className={`${LOOK} ${className}`}
        onClick={(event) => {
          if (!onOpen || !plainClick(event)) return;
          event.preventDefault();
          onOpen();
        }}
      >
        {children}
      </a>
      {title && (
        <span id={describedBy} className="sr-only">
          {title}
        </span>
      )}
    </>
  );
}
