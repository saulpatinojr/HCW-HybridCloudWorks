/**
 * EmptyState — a list with nothing in it says what would fill it and offers
 * the action that does (ADR 0033 UX requirements). Never a bare "No items".
 * It is a quiet panel that reads from the left, like everything else on a page.
 *
 * `variant`:
 *   empty    nothing exists yet (default)
 *   filtered something exists but the current filter hides it
 *   error    the read failed; `onRetry` shows a Try again button
 */
import React from 'react';
import { AlertCircle, Inbox, SearchX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import LinkedSentence from './LinkedSentence';

const ICONS = { empty: Inbox, filtered: SearchX, error: AlertCircle };

export default function EmptyState({
  variant = 'empty',
  icon,
  title,
  description,
  action,
  onRetry,
  compact = false,
  className = '',
}) {
  const Icon = icon || ICONS[variant] || Inbox;
  const tone = variant === 'error' ? 'text-destructive' : 'text-muted-foreground';
  return (
    <div
      role={variant === 'error' ? 'alert' : undefined}
      className={`flex items-start gap-4 rounded-xl bg-low text-left ${
        compact ? 'p-4' : 'p-4 md:p-6'
      } ${className}`}
    >
      <Icon className={`mt-0.5 h-6 w-6 shrink-0 ${tone}`} aria-hidden="true" />
      <div className="min-w-0">
        {title && <p className="mb-0 font-semibold">{title}</p>}
        {description && (
          <p className="mb-0 max-w-prose text-muted-foreground">
            <LinkedSentence>{description}</LinkedSentence>
          </p>
        )}
        {(action || onRetry) && (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            {onRetry && (
              <Button variant="secondary" size="sm" onClick={onRetry}>
                Try again
              </Button>
            )}
            {action}
          </div>
        )}
      </div>
    </div>
  );
}
