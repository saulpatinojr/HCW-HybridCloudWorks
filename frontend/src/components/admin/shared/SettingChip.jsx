/**
 * A stored setting, as a plain grey chip with its own icon and its word
 * (#1951).
 *
 * Some words sound like a state and are a setting someone chose: a program
 * that is "Enabled", a lab that is "Available". A setting takes no state
 * colour (docs/standards/admin-design-system.md, "A stored setting is a
 * kind"), so it is not drawn with StatusBadge's ok, warn or bad chip. Two
 * settings side by side are told apart by the word and by the icon each is
 * given here, never by a colour.
 *
 * The chip is grey whatever `status.tone` says. The tone is still written on
 * the chip (`data-tone`), so a test can hold the table it came from.
 */
import React from 'react';
import { toneOf } from '@/lib/status';

/**
 * @param {object} props
 * @param {{ id: string, label: string, tone?: string, help?: string }} props.status
 *   a row of a status table (`statusTable` in lib/status.js)
 * @param {React.ComponentType} props.icon  the icon that tells this setting from its sibling
 */
export default function SettingChip({ status, icon: Icon, className = '' }) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-border bg-background px-1.5 py-0 text-xs font-medium text-foreground ${className}`}
      title={status.help || undefined}
      data-status={status.id}
      data-tone={toneOf(status.tone)}
    >
      <Icon className="h-2.5 w-2.5" aria-hidden="true" />
      {status.label}
    </span>
  );
}
