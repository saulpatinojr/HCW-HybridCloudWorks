/**
 * The Image Gallery's two one-liners (split out of ImageGalleryPage.jsx for
 * PR #841): the state counts in the page header, and the status sentence the
 * last action left.
 */
import React from 'react';

const DONE = 'border-ok-border bg-ok-soft text-ok';
const WARNING = 'border-warn-border bg-warn-soft text-warn';

/** `12 active · 3 archived · 1 in trash`, or nothing until the facets arrive. */
export function GalleryCounts({ counts }) {
  if (!counts) return null;
  return (
    <span className="text-muted-foreground">
      {counts.active} active · {counts.archived} archived · {counts.trash} in trash
    </span>
  );
}

/**
 * The last action's sentence, announced as a status; nothing when there is none. `warning` is
 * for an action that did not do everything it was asked.
 */
export function GalleryMessage({ text, warning = false }) {
  if (!text) return null;
  return (
    <p
      role="status"
      className={`rounded-md border px-3 py-2 text-sm [overflow-wrap:anywhere] ${warning ? WARNING : DONE}`}
    >
      {text}
    </p>
  );
}
