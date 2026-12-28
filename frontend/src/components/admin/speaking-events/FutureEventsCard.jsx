/**
 * Speaking → Settings, "Events to apply to": the choices that tab follows. Each
 * saves the moment it is picked, through the same copy the tab's own Show and
 * Sort by pull-downs use (useFutureEventsSettings.js).
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { FUTURE_EVENTS_CHOICES } from '@/lib/futureEventsSettings';
import { viewLabel } from './applyModel';
import { sortLabel } from './sortEvents';

const FIELDS = [
  {
    key: 'view',
    label: 'Default view',
    help: 'The same choice as Show on that tab.',
    words: viewLabel,
  },
  {
    key: 'sort',
    label: 'Default order',
    help: 'The same choice as Sort by on that tab.',
    words: sortLabel,
  },
  {
    key: 'daysKept',
    label: 'Keep declined events for',
    help: 'From the day the call closed, or your last change.',
    words: (days) => (days === 0 ? 'Always (never take them off)' : `${days} days`),
  },
  {
    key: 'warnDays',
    label: 'Highlight a closing call',
    help: 'When its closing date gets the warning colour.',
    words: (days) => `${days} days before`,
  },
  {
    key: 'match',
    label: 'Ask about duplicates',
    help: 'When to ask whether two entries are one event.',
    words: (percent) => (percent === 0 ? 'Never' : `Names ${percent}% alike or more`),
  },
];

function Choice({ field, value, onPick }) {
  const id = `future-events-${field.key}`;
  return (
    <div>
      <Label htmlFor={id}>{field.label}</Label>
      <select
        id={id}
        className="site-field mt-1"
        aria-describedby={`${id}-help`}
        value={String(value)}
        onChange={(e) =>
          onPick(FUTURE_EVENTS_CHOICES[field.key].find((one) => String(one) === e.target.value))
        }
      >
        {FUTURE_EVENTS_CHOICES[field.key].map((one) => (
          <option key={String(one)} value={String(one)}>
            {field.words(one)}
          </option>
        ))}
      </select>
      <p id={`${id}-help`} className="mb-0 mt-1 text-sm text-muted-foreground">
        {field.help}
      </p>
    </div>
  );
}

/**
 * Why the choices on screen may not be the saved ones, with a way to try
 * again. Always drawn: a screen reader reads a status line only when its
 * words change, not when the line appears with them.
 */
export function SettingsNote({ settings }) {
  const { problem, saving } = settings;
  return (
    <div className={problem ? 'flex flex-wrap items-center gap-2 text-sm text-warn' : 'sr-only'}>
      <span role="status">{problem}</span>
      {problem && (
        <Button
          size="sm"
          variant="outline"

          disabled={saving || settings.read.pending}
          onClick={settings.retry}
        >
          Try again
        </Button>
      )}
    </div>
  );
}

export default function FutureEventsCard({ settings }) {
  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <SectionHeading title="Events to apply to">
          How the Events to apply to tab opens and what it does by itself. Each choice is saved as
          soon as you pick it, and stays after you sign out and on your other devices.
        </SectionHeading>
        {FIELDS.map((field) => (
          <Choice
            key={field.key}
            field={field}
            value={settings.values[field.key]}
            onPick={(value) => settings.set(field.key, value)}
          />
        ))}
        <SettingsNote settings={settings} />
      </CardContent>
    </Card>
  );
}
