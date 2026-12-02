/**
 * The frame the Health page's Archive and "Sent to your phone" cards share: an
 * icon and title, a one-line description, and a button that reads the card's
 * data again (spinning while it does).
 */
import React from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';

export default function RefreshableCard({
  icon: Icon,
  title,
  description,
  pending,
  onRefresh,
  refreshLabel,
  testId,
  children,
}) {
  return (
    <Card data-testid={testId}>
      {/* The card's one sentence is behind the question mark beside its title (#1951). */}
      <CardHeading
        icon={Icon}
        iconClassName="h-4 w-4 text-primary"
        title={title}
        titleClassName="text-base"
        className="pb-3"
        actions={
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => onRefresh()}
            disabled={pending}
            aria-label={refreshLabel}
          >
            <RefreshCw className={`h-4 w-4 ${pending ? 'animate-spin' : ''}`} aria-hidden="true" />
          </Button>
        }
      >
        {description}
      </CardHeading>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
