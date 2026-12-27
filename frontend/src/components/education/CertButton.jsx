import React from 'react';
import { cn } from '@/lib/utils';

/** The sign for a link that opens another site in a new tab. */
export function OpenInNewIcon() {
  return (
    <span className="material-symbols-outlined icon-16" aria-hidden="true">
      open_in_new
    </span>
  );
}

const LOOKS = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary/90',
  quiet: 'bg-mid text-ink hover:bg-high',
};

/** The classes of a learning page's button, for a link that is not an outside one. */
export function certButtonClass({ look = 'primary', wide = false } = {}) {
  return cn(
    'inline-flex min-h-12 items-center justify-center gap-2 rounded-btn px-6 py-2 text-center font-semibold no-underline transition-colors',
    LOOKS[look],
    wide && 'w-full'
  );
}

/** A button-shaped link to an outside page, on every learning page. */
export function CertButton({ href, look, wide, children }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={certButtonClass({ look, wide })}
    >
      {children}
    </a>
  );
}
