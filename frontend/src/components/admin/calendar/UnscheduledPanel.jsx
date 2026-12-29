/**
 * Approved and forge-ready content with no publish time (ADR 0033 Amplify
 * slice), on the Calendar's Waiting for a date tab. Each card's Schedule…
 * button opens the schedule dialog.
 */
import AdminLink from '@/components/admin/shared/AdminLink';
import { contentItemHref } from '@/lib/itemLinks';
import React from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import EmptyState from '@/components/admin/shared/EmptyState';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { CalendarPlus, Clock, Loader2 } from 'lucide-react';

const MAX_SHOWN = 12;

/**
 * Approved and forge-ready content with no publish time, up to MAX_SHOWN of
 * it, each scheduled from its button.
 */
export default function UnscheduledPanel({ items, loading, error, onRetry, onSchedule }) {
  return (
    <Card>
      <CardHeading
        icon={Clock}
        title={`Waiting for a date (${items.length})`}
        about="Waiting for a date"
      >
        Approved content with no publish time. Press Schedule… to pick the day and time.
      </CardHeading>
      <CardContent className="space-y-2">
        {loading && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading…
          </p>
        )}
        {!loading && error && (
          <EmptyState
            compact
            variant="error"
            title="Could not read unscheduled content"
            description={error}
            onRetry={onRetry}
          />
        )}
        {!loading && !error && items.length === 0 && (
          <EmptyState
            compact
            title="Nothing waiting"
            description="Approve content on the Review queue and it appears here, ready for a date."
            action={
              <Button asChild variant="outline" size="sm">
                <Link to="/admin/review-queue?status=needs_review">Open the Review queue</Link>
              </Button>
            }
          />
        )}
        {items.slice(0, MAX_SHOWN).map((item) => (
          <div key={item.id} className="rounded-xl border border-border p-4">
            <p className="mb-0 truncate text-sm font-medium" title={item.Title || item.title}>
              <AdminLink
                to={contentItemHref(item)}
                className="underline decoration-dotted underline-offset-4 hover:decoration-solid"
              >
                {item.Title || item.title || 'Untitled'}
              </AdminLink>
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <StatusBadge content={item} size="xs" />
              <span className="text-sm text-muted-foreground">
                {item['Cloud Provider'] || item.cloudProvider || ''}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto gap-1"
                onClick={() => onSchedule(item)}
              >
                <CalendarPlus className="h-4 w-4" aria-hidden="true" /> Schedule…
              </Button>
            </div>
          </div>
        ))}
        {items.length > MAX_SHOWN && (
          <p className="text-sm text-muted-foreground">
            {items.length - MAX_SHOWN} more.{' '}
            <Link className="underline" to="/admin/review-queue?status=approved">
              See them on the Review queue
            </Link>
          </p>
        )}
      </CardContent>
    </Card>
  );
}
