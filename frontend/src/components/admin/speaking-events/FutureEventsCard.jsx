/**
 * Speaking → Settings, "Future Events": the choices that tab follows. Each
 * saves the moment it is picked, through the same copy the tab's own Show
 * pull-down uses (useFutureEventsSettings.js).
 */
import React from 'react';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { FUTURE_EVENTS_CHOICES } from '@/lib/futureEventsSettings';
import { viewLabel } from './applyModel';

const FIELDS = [
  {
    key: 'view',
    label: 'Default view',
    help: 'What Show is set to when the tab opens. Choosing another view there changes this too.',
    words: viewLabel,
  },
  {
    key: 'daysKept',
    label: 'Keep declined events for',
    help: 'Counted from the day the call closed, or from your last change when that is later.',
    words: (days) => (days === 0 ? 'Always (never take them off)' : `${days} days`),
  },
  {
    key: 'warnDays',
    label: 'Highlight a closing call',
    help: 'When the closing date of a call for speakers turns to the warning colour.',
    words: (days) => `${days} days before`,
  },
  {
    key: 'match',
    label: 'Ask about duplicates',
    help: 'How alike two names must be before the page asks whether they are one event.',
    words: (percent) => (percent === 0 ? 'Never' : `Names ${percent}% alike or more`),
  },
];

function Choice({ field, value, onPick }) {
  const id = `future-events-${field.key}`;
  return (
    <div>
      <Label className="text-xs" htmlFor={id}>
        {field.label}
      </Label>
      <select
        id={id}
        className="mt-1 block h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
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
      <p id={`${id}-help`} className="mb-0 mt-1 text-xs text-muted-foreground">
        {field.help}
      </p>
    </div>
  );
}

/** What became of the last choice: on its way, or why it was not stored. */
export function SettingsNote({ settings }) {
  return (
    <p
      role="status"
      className={settings.problem ? 'mb-0 text-xs text-warn' : 'mb-0 text-xs text-muted-foreground'}
    >
      {settings.saving ? 'Saving…' : settings.problem}
    </p>
  );
}

export default function FutureEventsCard({ settings }) {
  return (
    <Card>
      <CardContent className="space-y-3 pt-4">
        <SectionHeading title="Future Events">
          How the Future Events tab opens and what it does by itself. Each choice is saved as soon
          as you pick it, and stays after you sign out and on your other devices.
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
