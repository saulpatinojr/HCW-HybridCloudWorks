/**
 * Where an image is used and its sibling variants (ADR 0033 acceptance:
 * "from an image you can see its prompt and set"). Both load when the
 * dialog opens; this renders the loading, error, empty and listed states.
 */
import React from 'react';
import { Loader2 } from 'lucide-react';
import { resolveMediaUrl } from '@/lib/functionsBase';
import { formatDate, isKeptUse, usedByCountLabel } from './imageDetailsFields';

function UsageList({ usedBy, onOpenContent }) {
  return (
    <ul className="mt-1 space-y-1 text-sm">
      {usedBy.map((use) => (
        <li key={`${use.id}-${use.field}`} className="flex items-center justify-between gap-2">
          {isKeptUse(use) ? (
            // An older record, or another screen's record (a newsletter, a
            // book cover…), the gallery does not manage: named by its kind,
            // but there is no page of it to open from here.
            <span className="truncate text-foreground">{use.title}</span>
          ) : (
            <button
              type="button"
              className="truncate text-left text-foreground underline underline-offset-2"
              onClick={() => onOpenContent(use)}
            >
              {use.title}
            </button>
          )}
          <span className="shrink-0 text-muted-foreground">
            {use.field}
            {use.status ? ` · ${use.status}` : ''}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ImageDetailsUsage({ usage, usageError, usedBy, onOpenContent }) {
  const loading = !usage && !usageError;
  const empty = Boolean(usage) && usedBy.length === 0;
  return (
    <section
      aria-labelledby="img-usage-heading"
      className="rounded-xl border border-border p-4 md:p-6"
    >
      <h3 id="img-usage-heading" className="text-base font-semibold">
        Used by {usedByCountLabel(usage, usedBy)}
      </h3>
      {usageError && <p className="mt-1 text-sm text-destructive">{usageError}</p>}
      {loading && (
        <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Checking content…
        </p>
      )}
      {empty && (
        <p className="mt-1 text-sm text-muted-foreground">
          No content points at this image. Deleting it removes nothing from the site.
        </p>
      )}
      {usedBy.length > 0 && <UsageList usedBy={usedBy} onOpenContent={onOpenContent} />}
    </section>
  );
}

export function ImageDetailsVariants({ variants, onOpenVariant }) {
  if (variants.length === 0) return null;
  return (
    <section
      aria-labelledby="img-variants-heading"
      className="rounded-xl border border-border p-4 md:p-6"
    >
      <h3 id="img-variants-heading" className="text-base font-semibold">
        Other versions of this slot ({variants.length})
      </h3>
      <div className="mt-2 grid grid-cols-4 gap-2">
        {variants.map((variant) => (
          <button
            key={variant.id}
            type="button"
            className="overflow-hidden rounded-md border border-border focus:outline-none focus:ring-2 focus:ring-ring"
            onClick={() => onOpenVariant(variant.id)}
            title={`${variant.title || variant.id} · ${formatDate(variant.createdAt)}`}
          >
            <img
              src={resolveMediaUrl(variant.imageUrl)}
              alt={variant.title || 'Variant'}
              className="aspect-video w-full object-cover"
            />
          </button>
        ))}
      </div>
    </section>
  );
}
