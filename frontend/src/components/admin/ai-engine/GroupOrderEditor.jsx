/**
 * One provider order for a whole group of tasks, set in one save.
 *
 * A shortcut, not a new kind of choice: it writes for each task the entry
 * the task's own Custom editor would write, and saves the group as one
 * document through the same route (groupOrderModel.js has the rules). Every
 * task below it can still be set by itself.
 *
 * Folded away until it is opened, so the tab reads as it did.
 */
import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { providerLabel } from './selectionModel';
import {
  changeOrder,
  changedCount,
  groupFollowsList,
  groupOrderPlan,
  groupProviders,
  planLineWords,
  withGroupOrder,
} from './groupOrderModel';

const SELECT_CLASS = 'h-8 min-w-40 rounded-md border border-input bg-transparent px-2 text-sm';

/** One provider of the order: its place, and the buttons that move or remove it. */
function OrderRow({ group, id, index, last, providers, disabled, onChange }) {
  const name = providerLabel(id, providers);
  return (
    <li className="flex flex-wrap items-center gap-2 text-base">
      <span className="w-6 text-sm text-muted-foreground">{index + 1}.</span>
      <span className="min-w-36 font-medium">{name}</span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled || index === 0}
        aria-label={`Move ${name} up for ${group.label}`}
        onClick={() => onChange({ type: 'move', provider: id, delta: -1 })}
      >
        <ArrowUp className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled || last}
        aria-label={`Move ${name} down for ${group.label}`}
        onClick={() => onChange({ type: 'move', provider: id, delta: 1 })}
      >
        <ArrowDown className="h-4 w-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled}
        aria-label={`Remove ${name} from the order for ${group.label}`}
        onClick={() => onChange({ type: 'remove', provider: id })}
      >
        <Trash2 className="h-4 w-4 text-destructive" />
      </Button>
    </li>
  );
}

/** What the order would store for each task, before anything is saved. */
function PlanList({ plan, providers }) {
  return (
    <ul className="space-y-1 text-sm" data-testid="group-plan">
      {plan.map((line) => (
        <li key={line.task} className={line.entry ? '' : 'text-muted-foreground'}>
          <span className="font-medium">{line.label}:</span> {planLineWords(line, providers)}
        </li>
      ))}
    </ul>
  );
}

/**
 * @param {{
 *   group: { id: string, label: string, rows: Array<[string, object]> },
 *   selection: object, providers: Array<{id: string, name?: string}>,
 *   availability: object, saving: boolean,
 *   onSave: (next: object, change: { kind: string, label: string }) => Promise<unknown>,
 * }} props
 */
export default function GroupOrderEditor({
  group,
  selection,
  providers,
  availability,
  saving,
  onSave,
}) {
  const [order, setOrder] = useState([]);
  // On when any task of the group has the Priority list behind it today, so a
  // group save never turns it off unless the owner does.
  const [thenGlobal, setThenGlobal] = useState(() => groupFollowsList(group.rows));
  const [error, setError] = useState(null);

  const offered = groupProviders(group.rows, providers, availability);
  // Nothing to order: a group with no connected task, or none a provider can serve.
  if (offered.length === 0) return null;

  const unused = offered.filter((p) => !order.includes(p.id));
  const plan = groupOrderPlan(group.rows, order, thenGlobal, providers, availability);
  const count = changedCount(plan);
  const change = (c) => {
    setError(null);
    setOrder((current) => changeOrder(current, c));
  };

  const handleSave = async () => {
    setError(null);
    try {
      await onSave(withGroupOrder(selection, plan), { kind: 'group', label: group.label });
      setOrder([]);
    } catch (err) {
      if (err?.status !== 409) setError(err?.message || 'The change could not be saved.');
    }
  };

  const addId = `group-add-${group.id}`;
  return (
    <details
      className="min-w-0 rounded-lg border border-border/60 bg-muted/20 p-3"
      data-group-order={group.id}
    >
      <summary className="cursor-pointer text-sm font-medium">
        Set one order for these {group.rows.length} tasks
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-sm text-muted-foreground">
          Choose who is asked first, second and so on. Each task keeps the model it already uses for
          a provider, and a provider that cannot serve a task is left out for that task. You can
          still set any single task below.
        </p>
        {order.length > 0 && (
          <ol className="space-y-1">
            {order.map((id, index) => (
              <OrderRow
                key={id}
                group={group}
                id={id}
                index={index}
                last={index === order.length - 1}
                providers={offered}
                disabled={saving}
                onChange={change}
              />
            ))}
          </ol>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {unused.length > 0 && (
            <>
              <label htmlFor={addId} className="text-sm text-muted-foreground">
                Add a provider
              </label>
              <select
                id={addId}
                className={SELECT_CLASS}
                value=""
                disabled={saving}
                onChange={(e) =>
                  e.target.value && change({ type: 'add', provider: e.target.value })
                }
              >
                <option value="">Choose…</option>
                {unused.map((p) => (
                  <option key={p.id} value={p.id}>
                    {providerLabel(p.id, offered)}
                  </option>
                ))}
              </select>
            </>
          )}
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Switch
              checked={thenGlobal}
              disabled={saving}
              onCheckedChange={setThenGlobal}
              aria-label={`Then the Priority list for ${group.label}`}
            />
            <span aria-hidden="true">then the Priority list</span>
          </div>
        </div>
        {order.length > 0 && <PlanList plan={plan} providers={offered} />}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={saving || count === 0}
            onClick={handleSave}
            aria-label={`Save the order for ${group.label}`}
          >
            {saving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
            Save for {count} task{count === 1 ? '' : 's'}
          </Button>
          {error && (
            <p
              className="text-sm text-destructive"
              role="alert"
              data-testid={`group-error-${group.id}`}
            >
              {error}
            </p>
          )}
        </div>
      </div>
    </details>
  );
}
