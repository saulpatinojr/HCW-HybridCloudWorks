/**
 * How a program is joined, and its tiers, in the Settings editor. Some
 * programs decide on an application; in others a person is a member from the
 * first day and the year builds a tier. membershipModel.js holds the rules.
 */
import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SelectField, TextField } from './Parts';

const JOINING_OPTIONS = [
  { value: '', label: 'By application (submitted, then accepted)' },
  { value: 'member', label: 'Member from day one (no application)' },
];

/** The two joining fields. Without a server that keeps them (`available`) they say so instead. */
function JoiningFields({ joining, onChange, available }) {
  if (!available) {
    return (
      <p className="text-xs text-muted-foreground">
        How a program is joined can be set here after the next server deploy.
      </p>
    );
  }
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <SelectField
        id="program-joining"
        label="How you join"
        value={joining.model}
        onChange={(model) => onChange({ ...joining, model })}
        options={JOINING_OPTIONS}
      />
      {joining.model === 'member' && (
        <TextField
          id="program-member-since"
          label="Member since"
          type="date"
          value={joining.since}
          onChange={(since) => onChange({ ...joining, since })}
          hint="Leave empty if you do not know the day."
        />
      )}
    </div>
  );
}

export default function MembershipEditor({ joining, tiers, onJoining, onTiers, available }) {
  const update = (index, patch) =>
    onTiers(tiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)));
  return (
    <fieldset className="space-y-3 rounded-md border border-border p-3">
      <legend className="px-1 text-xs font-medium">Membership and tiers</legend>
      <JoiningFields joining={joining} onChange={onJoining} available={available} />
      <p className="text-xs text-muted-foreground">
        Tiers are for a program that gives points. The points on this year&apos;s evidence are added
        up, and the count starts again each January. While a program has tiers, the minimum count of
        each requirement below is read as points, so change a tier and its requirement together.
      </p>
      {tiers.map((tier, index) => (
        <div key={index} className="grid gap-2 md:grid-cols-[2fr_1fr_auto] md:items-end">
          <TextField
            id={`tier-${index}-label`}
            label={`Tier ${index + 1} name`}
            value={tier.label}
            onChange={(label) => update(index, { label })}
          />
          <TextField
            id={`tier-${index}-credits`}
            label="Points needed"
            type="number"
            min="1"
            value={tier.credits}
            onChange={(credits) => update(index, { credits })}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="text-destructive"
            aria-label={`Remove tier ${index + 1}`}
            onClick={() => onTiers(tiers.filter((_, i) => i !== index))}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => onTiers([...tiers, { label: '', credits: '' }])}
      >
        <Plus className="mr-1 h-3.5 w-3.5" /> Add tier
      </Button>
    </fieldset>
  );
}
