/**
 * Controls: pause an agent, or stop its writing. An agent that only reads
 * (`readsOnly`, Gemini) has the pause alone. The switches only take away:
 * the lab host's own setting for writing is above both, and is changed by a
 * pull request, never here.
 */
import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import CardHeading from '@/components/admin/shared/CardHeading';
import EmptyState from '@/components/admin/shared/EmptyState';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { agentName, agentStatus } from './vaultView';

function SwitchLine({ id, label, hint, name, checked, disabled, onChange }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <Label htmlFor={id}>{label}</Label>
        <p id={`${id}-hint`} className="mb-0 text-sm text-muted-foreground">
          {hint}
        </p>
      </div>
      <Switch
        id={id}
        aria-label={`${name}: ${label}`}
        aria-describedby={`${id}-hint`}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </div>
  );
}

function AgentSwitches({ control, state, busy, onChange }) {
  const name = agentName(state.agent);
  const id = `vault-${state.agent.toLowerCase()}`;
  return (
    <Card>
      <CardHeading title={name} badge={<StatusBadge status={agentStatus(control, state)} />} />
      <CardContent className="space-y-6 pt-0">
        <SwitchLine
          id={`${id}-in`}
          name={name}
          label="Use the vault"
          hint={
            state.readsOnly
              ? 'It can read every note and never write. Off pauses it: it cannot read.'
              : 'Off pauses it: it cannot read or write.'
          }
          checked={!state.paused}
          disabled={busy}
          onChange={(on) =>
            onChange(
              { agent: state.agent, paused: !on },
              `${name} is ${on ? 'back in' : 'paused'}.`
            )
          }
        />
        {!state.readsOnly && (
          <SwitchLine
            id={`${id}-writes`}
            name={name}
            label="Write notes"
            hint="Off lets it read only."
            checked={state.writes}
            disabled={busy}
            onChange={(on) =>
              onChange(
                { agent: state.agent, writes: on },
                `${name} ${on ? 'may write again' : 'can only read now'}.`
              )
            }
          />
        )}
      </CardContent>
    </Card>
  );
}

/** `switches` is the page's: whether a change is under way, and how to ask for one. */
export default function VaultControls({ control, switches }) {
  return (
    <div className="space-y-6">
      {!control.writesOn && (
        <EmptyState
          title="Writing is off for both agents"
          description="The lab host’s own setting is off, so neither agent can write whatever the switches say. It is changed in the lab host’s playbook, not here."
        />
      )}
      {!control.switchesKnown && (
        <EmptyState
          title="The saved switches could not be read"
          description="Both agents can only read until you set the switches again."
        />
      )}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {control.agents.map((state) => (
          <AgentSwitches
            key={state.agent}
            control={control}
            state={state}
            busy={switches.busy}
            onChange={switches.change}
          />
        ))}
      </div>
    </div>
  );
}
