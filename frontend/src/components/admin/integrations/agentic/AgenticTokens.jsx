/**
 * The worker token: Make, Replace and Revoke, super admin only.
 *
 * The token is shown once, right after it is made, for the owner to store on
 * the worker computer. It lives only in this component's state: never in
 * browser storage, never in a log, and it is dropped when the box is hidden
 * or the card goes away (state dies with the component). The site keeps only a fingerprint (a SHA-256 hash),
 * so a lost token is replaced, not recovered.
 */
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Copy, ShieldAlert } from 'lucide-react';
import RoleGate from '@/components/admin/RoleGate';
import ConfirmModal from '@/components/admin/ConfirmModal';
import { makeWorkerToken, revokeWorkerToken } from '@/lib/agenticApi';
import { isWorkerName, tokenRows } from '@/lib/agenticView';

const REASON = 'Making, replacing or revoking a worker token needs the super_admin role.';
const DEFAULT_NAME = 'worker-1';

const dateOf = (iso) => (iso ? String(iso).slice(0, 10) : 'unknown');

/** The one-time reveal. */
export function TokenReveal({ reveal, onDismiss, toast }) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(reveal.token);
      toast({ title: 'Token copied', description: 'Store it on the worker computer now.' });
    } catch {
      toast({
        title: 'Could not copy',
        description: 'Select the token and copy it by hand.',
        variant: 'destructive',
      });
    }
  };
  return (
    <div
      role="region"
      aria-label="New worker token"
      className="space-y-3 rounded-xl border border-warn-border bg-warn-soft p-4"
    >
      <p className="flex items-start gap-2 text-sm font-medium text-warn">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        This is the only time the token for {reveal.workerId} is shown. Store it on the worker
        computer now.
      </p>
      {reveal.oldTokenStopped === false ? (
        <p className="text-sm text-bad" role="alert">
          The old token could not be removed yet, so it still works. Press Replace again, or Revoke
          and then Make, to stop it.
        </p>
      ) : null}
      <code
        data-testid="agentic-token"
        className="block break-all rounded bg-card px-3 py-2 font-mono text-sm text-foreground"
      >
        {reveal.token}
      </code>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={copy}>
          <Copy className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
          Copy token
        </Button>
        <Button size="sm" variant="outline" onClick={onDismiss}>
          I have stored it, hide the token
        </Button>
      </div>
    </div>
  );
}

function TokenRow({ row, busy, onReplace, onRevoke }) {
  return (
    <li className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-medium">{row.workerId}</span>
      <span className="text-muted-foreground">
        made {dateOf(row.createdAt)}, expires {dateOf(row.expiresAt)}
      </span>
      <RoleGate minRole="super_admin" reason={REASON}>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onReplace(row.workerId)}>
          Replace
        </Button>
      </RoleGate>
      <RoleGate minRole="super_admin" reason={REASON}>
        <Button
          size="sm"
          variant="destructive"
          disabled={busy}
          onClick={() => onRevoke(row.workerId)}
        >
          Revoke
        </Button>
      </RoleGate>
    </li>
  );
}

/**
 * The Make form. The server's make is "make or replace", so a name that
 * already has a token does not make one here: it asks to replace it first,
 * through the same confirmation as the row's Replace button.
 */
function MakeForm({ name, setName, taken, busy, onMake, onReplace }) {
  const valid = isWorkerName(name);
  const exists = valid && taken.includes(name);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!valid) return;
        if (exists) onReplace(name);
        else onMake(name);
      }}
    >
      <div className="space-y-1">
        <Label htmlFor="agentic-worker-name" className="text-xs">
          Worker name (lower-case letters, digits and dashes)
        </Label>
        <Input
          id="agentic-worker-name"
          value={name}
          onChange={(e) => setName(e.target.value.trim())}
          aria-describedby={exists ? 'agentic-worker-name-taken' : undefined}
          className="h-8 w-56"
        />
      </div>
      <RoleGate minRole="super_admin" reason={REASON}>
        <Button type="submit" size="sm" disabled={busy || !valid}>
          Make a token
        </Button>
      </RoleGate>
      {exists ? (
        <p id="agentic-worker-name-taken" className="mb-0 w-full text-xs text-warn">
          {name} already has a token. Making one replaces it, and you are asked first.
        </p>
      ) : null}
    </form>
  );
}

export default function AgenticTokens({ status, busyIds, run, toast }) {
  const [reveal, setReveal] = useState(null);
  const [confirm, setConfirm] = useState(null); // { kind: 'replace' | 'revoke', workerId }
  const rows = tokenRows(status?.tokens);
  // Starts as worker-1 when no worker has a token, and is emptied after each make.
  const [name, setName] = useState(rows.length ? '' : DEFAULT_NAME);
  const busy = busyIds.has('token');

  const make = (workerId) =>
    run('token', () => makeWorkerToken(workerId), {
      done: (answer) => {
        if (!answer?.token) return;
        setReveal({
          token: answer.token,
          workerId: answer.workerId || workerId,
          oldTokenStopped: answer.oldTokenStopped,
        });
        setName('');
      },
      failedTitle: 'No token was made',
    });
  const revoke = (workerId) =>
    run('token', () => revokeWorkerToken(workerId), {
      done: (answer) => {
        // Only that worker's token goes off screen; another one just made stays.
        setReveal((shown) => (shown?.workerId === workerId ? null : shown));
        toast({
          title: 'Token revoked',
          description: answer?.releasedJobs
            ? 'The job it held went back to the queue.'
            : 'The worker computer’s next request is refused.',
        });
      },
    });

  const confirmAction = async () => {
    const pending = confirm;
    setConfirm(null);
    if (pending?.kind === 'replace') await make(pending.workerId);
    if (pending?.kind === 'revoke') await revoke(pending.workerId);
  };

  return (
    <section className="space-y-2" aria-label="Worker token">
      <h4 className="mb-0 text-sm font-semibold">Worker token</h4>
      {reveal ? (
        <TokenReveal reveal={reveal} onDismiss={() => setReveal(null)} toast={toast} />
      ) : null}
      {rows.length ? (
        <ul className="space-y-2 pl-0">
          {rows.map((row) => (
            <TokenRow
              key={row.workerId}
              row={row}
              busy={busy}
              onReplace={(workerId) => setConfirm({ kind: 'replace', workerId })}
              onRevoke={(workerId) => setConfirm({ kind: 'revoke', workerId })}
            />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No worker has a token yet.</p>
      )}
      <MakeForm
        name={name}
        setName={setName}
        taken={rows.map((row) => row.workerId)}
        busy={busy}
        onMake={make}
        onReplace={(workerId) => setConfirm({ kind: 'replace', workerId })}
      />
      <p className="mb-0 text-xs text-muted-foreground">
        A token lasts 180 days. Replacing it stops the old one at once, so store the new one on the
        worker computer straight after. The local model’s own key stays on the worker computer; this
        site never sees or stores it.
      </p>
      <ConfirmModal
        open={confirm !== null}
        title={
          confirm?.kind === 'revoke'
            ? `Revoke ${confirm?.workerId}’s token?`
            : `Replace ${confirm?.workerId}’s token?`
        }
        description={
          confirm?.kind === 'revoke'
            ? 'The worker computer is refused on its next request, and any job it holds goes back to the queue.'
            : 'A new token is made and shown once. The old one stops working, so store the new one on the worker computer straight after.'
        }
        confirmLabel={confirm?.kind === 'revoke' ? 'Revoke token' : 'Replace token'}
        busy={busy}
        onConfirm={confirmAction}
        onCancel={() => setConfirm(null)}
      />
    </section>
  );
}
