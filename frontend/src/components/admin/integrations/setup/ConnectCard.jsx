/**
 * One connection on the Setup tab: what it is, where it stands, the one or
 * two things to press, and, behind "What it can do", what the site may do
 * with it, what it can't, and what it keeps.
 */
import React, { useId, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ConfirmModal from '@/components/admin/ConfirmModal';
import AdminLink from '@/components/admin/shared/AdminLink';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import Said from '@/components/admin/calendar/outside/Said';
import { cn } from '@/lib/utils';
import { CARD_STATUS } from './setupModel';

const TILE = Object.freeze({ on: 'bg-soft text-on-soft', needs: 'bg-warn-soft text-warn' });

/** What stands in for the card's own words while there is nothing to say about its state. */
const PLAIN = Object.freeze({
  later: 'This starts after the next server deploy.',
  failed: 'Its state could not be read.',
});

function CardButton({ action, card }) {
  const { label, onPress, to, main } = action;
  const look = { variant: main ? 'default' : 'outline', size: 'sm' };
  const name = `${label}, ${card.name}`;
  if (to) {
    return (
      <Button asChild {...look}>
        <AdminLink to={to} className="no-underline" aria-label={name}>
          {label}
        </AdminLink>
      </Button>
    );
  }
  return (
    <Button {...look} disabled={card.busy} onClick={onPress} aria-label={name}>
      {label}
    </Button>
  );
}

function What({ id, card }) {
  const facts = [
    ['What it may do', card.may],
    ['What it can’t do', card.cant],
    ['What HCW keeps', card.kept],
  ];
  return (
    <dl id={id} className="m-0 mt-4 grid gap-3 border-t pt-4">
      {facts.map(([term, words]) => (
        <div key={term}>
          <dt className="text-sm text-muted-foreground">{term}</dt>
          <dd className="m-0 font-medium">{words}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function ConnectCard({ card }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const { Icon, name, state, title, detail, busy } = card;
  const words = [PLAIN[state], detail].filter(Boolean).join(' ');
  return (
    <section
      aria-labelledby={`${id}-name`}
      aria-busy={busy || undefined}
      data-card={card.id}
      className="flex flex-col rounded-xl border bg-card p-6"
    >
      <div className="flex items-start gap-4">
        <span
          className={cn(
            'flex size-14 shrink-0 items-center justify-center rounded-xl',
            TILE[state] ?? 'bg-muted text-muted-foreground'
          )}
        >
          <Icon className="size-7" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={`${id}-name`} className="type-card-title m-0">
            {name}
          </h3>
          <p className="m-0 mt-1 text-sm text-muted-foreground">{card.about}</p>
        </div>
      </div>
      <p className="m-0 mt-4 flex items-center gap-2">
        <StatusBadge status={CARD_STATUS[state]} />
        {(busy || state === 'reading') && (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />
        )}
      </p>
      {(title || words) && (
        <p className="m-0 mt-3 break-words">
          {title && <b>{title}</b>} {words}
        </p>
      )}
      <Said said={card.said} problem={card.problem} />
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-6">
        {card.actions.map((action) => (
          <CardButton key={action.label} action={action} card={card} />
        ))}
        {state === 'failed' && card.retry && (
          <Button
            variant="outline"
            size="sm"
            onClick={card.retry}
            aria-label={`Try again, ${name}`}
          >
            Try again
          </Button>
        )}
        {card.onLeave && (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => setLeaving(true)}
            aria-label={`Disconnect ${name}`}
          >
            Disconnect
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={open ? `${id}-what` : undefined}
          aria-label={`${open ? 'Hide what it can do' : 'What it can do'}, ${name}`}
        >
          {open ? 'Hide' : 'What it can do'}
        </Button>
      </div>
      {open && <What id={`${id}-what`} card={card} />}
      <ConfirmModal
        open={leaving}
        title={`Disconnect ${name}?`}
        description={card.leave}
        confirmLabel="Disconnect"
        cancelLabel="Keep it"
        onCancel={() => setLeaving(false)}
        onConfirm={() => {
          setLeaving(false);
          card.onLeave();
        }}
      />
    </section>
  );
}
