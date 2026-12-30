/**
 * What the site does by itself, with a switch each. Turning one on or off
 * was an edit in the infrastructure code; the owner's choice here now stands
 * in front of it (functions/src/lib/timers/timer-switches.js).
 */
import React, { useState } from 'react';
import { Switch } from '@/components/ui/switch';
import EmptyState from '@/components/admin/shared/EmptyState';
import { useToast } from '@/components/ui/use-toast';
import { TabError, TabLoading } from '../TabNotice';

function SwitchLine({ id, name, about, on, disabled, onChange }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 py-4 md:px-6">
      <div>
        <h3 id={`switch-${id}`} className="type-card-title m-0">
          {name}
        </h3>
        <p id={`switch-${id}-about`} className="m-0 mt-1 text-sm text-muted-foreground">
          {about}
        </p>
      </div>
      <Switch
        checked={on}
        disabled={disabled}
        onCheckedChange={onChange}
        aria-labelledby={`switch-${id}`}
        aria-describedby={`switch-${id}-about`}
      />
    </li>
  );
}

const HELD =
  'All of the site’s timers are held in its infrastructure code right now, so none of these runs. Your choices are kept for when they start again.';

function Timers({ value, busy, onTurn }) {
  return value.switches.map((one) => (
    <SwitchLine
      key={one.id}
      id={one.id}
      name={one.name}
      about={`${one.every}. ${one.about}`}
      on={one.on}
      disabled={busy}
      onChange={(on) => onTurn(one, on)}
    />
  ));
}

/**
 * @param {object} props
 * @param {object} props.switches the answer of useSwitches
 * @param {{ enabled: boolean } | null} props.activation whether a pasted key is used at once; null on a server without it
 * @param {boolean} props.keyBusy a key is being changed
 * @param {(on: boolean) => void} props.onActivation
 */
export default function SwitchList({ switches, activation, keyBusy, onActivation }) {
  const { toast } = useToast();
  const [turning, setTurning] = useState(false);
  const { value, missing, error, loading, refresh, turn } = switches;
  const onTurn = async (one, on) => {
    setTurning(true);
    try {
      await turn(one.id, on);
      toast({ title: `${one.name}: ${on ? 'on' : 'off'}` });
    } catch (failure) {
      toast({
        title: 'The switch was not changed',
        description: failure?.message,
        variant: 'destructive',
      });
    } finally {
      setTurning(false);
    }
  };
  return (
    <section aria-labelledby="setup-switches">
      <h2 id="setup-switches" className="type-section-title m-0">
        Switches
      </h2>
      <p className="m-0 mt-1 max-w-3xl text-muted-foreground">
        What the site does by itself. A change counts from the next time it would run.
      </p>
      <div className="mt-4 space-y-4">
        {value?.held && (
          <p role="alert" className="m-0 rounded-lg bg-warn-soft px-4 py-3 text-warn">
            {HELD}
          </p>
        )}
        {(activation || value) && (
          <ul
            aria-label="Switches"
            className="m-0 list-none divide-y rounded-xl border bg-card p-0"
          >
            {activation && (
              <SwitchLine
                id="activation"
                name="Use a new key at once"
                about="A key you paste is checked with its company and put to work. Off, it waits until the server restarts."
                on={activation.enabled}
                disabled={keyBusy}
                onChange={onActivation}
              />
            )}
            {value && <Timers value={value} busy={turning} onTurn={onTurn} />}
          </ul>
        )}
        {missing && (
          <EmptyState
            title="The timers’ switches start after the next server deploy"
            description="Until then, each one runs as it did before."
          />
        )}
        {loading && !missing && <TabLoading>Reading the switches…</TabLoading>}
        <TabError message={error} onRetry={refresh} />
      </div>
    </section>
  );
}
