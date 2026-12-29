/**
 * The model catalogue drawer (ADR 0034 §4, slice 4, #859), reachable from
 * the AI services and Tasks tabs: every provider's models with capabilities,
 * price or "unpriced", status and first / last seen, Hide and Show per
 * model, each provider's refresh age with "refresh now", and a banner
 * naming the retired models the Priority list or a custom chain still
 * names — read from the resolver's rejections, so it is what a call sees.
 */
import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { aiEngine } from '@/lib/aiEngine';
import { catalogEntries, describeRefresh } from '@/lib/aiEngine/catalog';
import { providerLabel, retiredInUse } from './selectionModel';

const BADGE = 'rounded-md border px-2 py-0.5 text-sm inline-block first-letter:uppercase';
const STATUS_TONE = {
  live: 'border-ok-border bg-ok-soft text-ok',
  retired: 'border-border bg-muted text-muted-foreground',
  unknown: 'border-warn-border bg-warn-soft text-warn',
};

/**
 * "$0.25 / $2.00 per 1M" from the catalogue's pricing, or "unpriced". A row
 * priced in another unit says so (ADR 0034 slice 5): ElevenLabs per 1M
 * characters, Replicate per image.
 */
export function describePrice(model) {
  if (model?.unpriced || !model?.pricing) return 'unpriced';
  const { inputPer1M, outputPer1M, perUnitUsd, unit } = model.pricing;
  if (typeof perUnitUsd === 'number') return `$${perUnitUsd} per ${unit || 'unit'}`;
  if (typeof inputPer1M !== 'number' || typeof outputPer1M !== 'number') return 'unpriced';
  return `$${inputPer1M} / $${outputPer1M} per ${unit || '1M'}`;
}

/**
 * Two columns a phone has no room for (#2064): there they are left out and
 * shown under the model's name instead (`PhoneDetails`).
 */
const WIDE_ONLY = 'hidden sm:table-cell';

const capabilityText = (model) => (model.capabilities || []).join(', ') || '—';
const seenText = (model) => `${model.firstSeen || '—'} / ${model.lastSeen || '—'}`;

function PhoneDetails({ model }) {
  return (
    <span className="block font-sans text-muted-foreground sm:hidden">
      {capabilityText(model)} · seen {seenText(model)}
    </span>
  );
}

function ModelRow({ provider, model, busy, onHide }) {
  return (
    <tr className="border-b border-border/40 last:border-b-0">
      <td className="py-3 pr-4 font-mono text-xs [overflow-wrap:anywhere]">
        <span
          className={
            model.hidden || model.status === 'retired' ? 'line-through text-muted-foreground' : ''
          }
        >
          {model.id}
        </span>
        {model.hidden && (
          <span className={`${BADGE} ml-1 border-border bg-muted text-muted-foreground`}>
            hidden
          </span>
        )}
        <PhoneDetails model={model} />
      </td>
      <td className={`${WIDE_ONLY} py-3 pr-4 text-sm text-muted-foreground`}>
        {capabilityText(model)}
      </td>
      <td className="py-3 pr-4 text-sm">{describePrice(model)}</td>
      <td className="py-3 pr-4">
        <span className={`${BADGE} ${STATUS_TONE[model.status] || STATUS_TONE.unknown}`}>
          {model.status || 'unknown'}
        </span>
      </td>
      <td className={`${WIDE_ONLY} py-3 pr-4 text-sm text-muted-foreground tabular-nums`}>
        {seenText(model)}
      </td>
      <td className="py-3 text-right">
        <button
          type="button"
          className="text-sm text-primary hover:underline disabled:opacity-50"
          disabled={busy}
          onClick={() => onHide(provider.id, model.id, !model.hidden)}
          aria-label={`${model.hidden ? 'Show' : 'Hide'} ${model.id} for ${provider.name || provider.id}`}
        >
          {model.hidden ? 'Show' : 'Hide'}
        </button>
      </td>
    </tr>
  );
}

/**
 * @param {{
 *   open: boolean, onOpenChange: (open: boolean) => void,
 *   catalog: object|null, providers: Array<{id: string, name?: string}>,
 *   onHideModel: (provider: string, model: string, hidden: boolean) => Promise<unknown>,
 *   onRefresh: () => Promise<unknown>, refreshing: boolean,
 * }} props
 */
export default function CatalogDrawer({
  open,
  onOpenChange,
  catalog,
  providers = [],
  onHideModel,
  onRefresh,
  refreshing = false,
}) {
  const [busy, setBusy] = useState(null);
  const [retired, setRetired] = useState([]);

  // The banner reads the resolver's answer when the drawer opens, and again
  // after a refresh or a hide, so it names what a call would turn away now.
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    aiEngine
      .getEffectiveRouting()
      .then((effective) => !cancelled && setRetired(retiredInUse(effective)))
      .catch(() => !cancelled && setRetired([]));
    return () => {
      cancelled = true;
    };
  }, [open, catalog]);

  const hide = async (provider, model, hidden) => {
    setBusy(`${provider}/${model}`);
    try {
      await onHideModel(provider, model, hidden);
    } finally {
      setBusy(null);
    }
  };

  const entries = Object.entries(catalog?.providers || {});

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Every part may shrink to the screen, and on a phone the table drops
          two columns (their text moves under the model's name) and can still
          scroll inside its own box, so nothing runs past the edge (#2064). */}
      <DialogContent
        className="max-h-[85vh] max-w-4xl overflow-y-auto [&>*]:min-w-0"
        data-testid="catalog-dialog"
      >
        <DialogHeader>
          <DialogTitle>Model catalogue</DialogTitle>
          <DialogDescription>
            Every model the providers list, refreshed weekly or on demand. Hidden models leave the
            dropdowns and stay here so they can be shown again. ElevenLabs and Replicate list here
            too: they have no switch, and a stored key is what makes one work.
          </DialogDescription>
        </DialogHeader>

        {retired.length > 0 && (
          <div
            className="rounded-md border border-warn-border bg-warn-soft p-2 text-sm text-warn"
            role="status"
            data-testid="retired-banner"
          >
            <span className="font-medium">Retired but still named:</span>{' '}
            {retired
              .map(
                (r) =>
                  `${r.model} on ${providerLabel(r.provider, providers)} (${r.where.join(', ')})`
              )
              .join(' · ')}
            . A call skips a retired model and falls through; pick another where it is named.
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button size="sm" variant="outline" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-1 h-4 w-4" />
            )}
            Refresh now
          </Button>
        </div>

        {entries.length === 0 && (
          <p className="text-sm text-muted-foreground">The catalogue could not be read.</p>
        )}
        {entries.map(([id, entry]) => {
          const provider = providers.find((p) => p.id === id) || { id };
          const rows = catalogEntries(entry);
          return (
            <section
              key={id}
              className="space-y-1"
              aria-label={`Models for ${provider.name || id}`}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="type-card-title">{provider.name || id}</h3>
                {/* A stale list, or one whose last renewal failed, still
                    offers its models: a warning, with an icon for the failure. */}
                <span
                  className={`inline-flex items-start gap-1 text-sm ${
                    entry?.stale || entry?.refresh?.lastError
                      ? 'text-warn'
                      : 'text-muted-foreground'
                  }`}
                >
                  {entry?.refresh?.lastError && (
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <span>
                    {describeRefresh(entry)}
                    {entry?.refresh?.lastError
                      ? ` · last refresh failed: ${entry.refresh.lastError}`
                      : ''}
                  </span>
                </span>
              </div>
              {rows.length === 0 ? (
                <p className="text-sm italic text-muted-foreground">No models listed yet.</p>
              ) : (
                <div className="overflow-x-auto" data-testid="catalog-table-scroll">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="text-sm text-muted-foreground">
                        <th className="py-3 pr-4 font-semibold">Model</th>
                        <th className={`${WIDE_ONLY} py-3 pr-4 font-semibold`}>Capabilities</th>
                        <th className="py-3 pr-4 font-semibold">Price</th>
                        <th className="py-3 pr-4 font-semibold">Status</th>
                        <th className={`${WIDE_ONLY} py-3 pr-4 font-semibold`}>
                          First / last seen
                        </th>
                        <th className="py-3 font-semibold">
                          <span className="sr-only">Hide or show</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((m) => (
                        <ModelRow
                          key={m.id}
                          provider={provider}
                          model={m}
                          busy={busy === `${id}/${m.id}`}
                          onHide={hide}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })}
      </DialogContent>
    </Dialog>
  );
}
