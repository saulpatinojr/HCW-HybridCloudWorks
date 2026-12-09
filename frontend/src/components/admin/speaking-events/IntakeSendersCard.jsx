/**
 * Email intake senders (#2163): who may create speaking records by email.
 *
 * Speaking opportunities and acceptances can arrive by email, forwarded to
 * the server by the owner's inbound mail service. Only a sender on this list
 * creates anything; every other email is turned away. The list lives on the
 * server (admin_config/speaking_email_whitelist), ships empty, and is changed
 * only here, so adding a sender never needs a code change or a deploy.
 *
 * An entry is one address or one whole domain (exactly that domain; a
 * sub-domain is not included). Switching an entry off keeps it on the list
 * without letting it through.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { TabLoading } from '@/components/admin/integrations/TabNotice';
import { useToast } from '@/components/ui/use-toast';
import { useAuthReady } from '@/hooks/useAuthReady';
import {
  SENDER_KINDS,
  addSender,
  fetchSenders,
  removeSender,
  updateSender,
} from '@/lib/speakingIntake';

const INPUT = 'w-full text-sm border border-border rounded-md px-3 py-1.5 bg-background';

/** The stored list, read once auth is ready; only the newest read counts. */
function useSenderList() {
  const { authReady } = useAuthReady();
  const [senders, setSenders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const generation = useRef(0);

  const load = useCallback(() => {
    const mine = ++generation.current;
    const current = () => mine === generation.current;
    fetchSenders()
      .then((list) => {
        if (!current()) return;
        setSenders(list);
        setLoadError('');
      })
      .catch((err) => {
        if (current()) setLoadError(err?.message || 'The sender list could not be read.');
      })
      .finally(() => {
        if (current()) setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (authReady) load();
    return () => {
      generation.current += 1;
    };
  }, [authReady, load]);

  const retry = () => {
    setLoading(true);
    load();
  };

  return { senders, setSenders, loading, loadError, retry };
}

/** One change at a time: every button is off while a request is out. */
function useOneAtATime() {
  const { toast } = useToast();
  const [busy, setBusy] = useState(null);
  const busyRef = useRef(false);

  const run = async (key, action, done) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(key);
    try {
      done?.(await action());
    } catch (err) {
      toast({ title: 'Not saved', description: err?.message, variant: 'destructive' });
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  return { busy, run, toast };
}

const senderLabel = (row) => (row.kind === 'domain' ? `@${row.value}` : row.value);

const senderDetail = (row) =>
  [
    row.kind === 'domain' ? 'whole domain' : 'one address',
    row.note,
    row.enabled ? '' : 'switched off',
  ]
    .filter(Boolean)
    .join(' · ');

function SenderRow({ row, disabled, onToggle, onRemove }) {
  return (
    <li className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
      <span className="font-mono break-all">{senderLabel(row)}</span>
      <span className="text-xs text-muted-foreground">{senderDetail(row)}</span>
      <span className="ml-auto flex gap-1">
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={onToggle}>
          {row.enabled ? 'Switch off' : 'Switch on'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-8 px-2 text-destructive"
          aria-label={`Remove ${row.value}`}
          disabled={disabled}
          onClick={onRemove}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </span>
    </li>
  );
}

function SenderList({ list, busy, onToggle, onRemove }) {
  const { senders, loading, loadError, retry } = list;
  if (loading) return <TabLoading>Loading the sender list…</TabLoading>;
  if (loadError) {
    return (
      <p className="text-sm text-destructive" role="alert">
        {loadError}{' '}
        <button type="button" className="underline" onClick={retry}>
          Try again
        </button>
      </p>
    );
  }
  if (senders.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No senders yet, so every speaking email is turned away. Add one above.
      </p>
    );
  }
  return (
    <ul
      className="divide-y divide-border rounded-md border border-border"
      aria-label="Email intake senders"
    >
      {senders.map((row) => (
        <SenderRow
          key={row.id}
          row={row}
          disabled={busy !== null}
          onToggle={() => onToggle(row)}
          onRemove={() => onRemove(row)}
        />
      ))}
    </ul>
  );
}

function AddSenderForm({ busy, onAdd }) {
  const [kind, setKind] = useState('email');
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const placeholder = SENDER_KINDS.find((k) => k.id === kind)?.placeholder;

  const submit = (event) => {
    event.preventDefault();
    if (!value.trim()) return;
    onAdd({ kind, value: value.trim(), note: note.trim() }, () => {
      setValue('');
      setNote('');
    });
  };

  return (
    <form
      className="grid gap-2 md:grid-cols-[10rem_1fr_1fr_auto] items-end"
      onSubmit={submit}
      aria-label="Add an email intake sender"
    >
      <div className="space-y-1">
        <label htmlFor="intake-sender-kind" className="text-xs font-medium text-muted-foreground">
          Kind
        </label>
        <select
          id="intake-sender-kind"
          className={INPUT}
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          {SENDER_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1">
        <label htmlFor="intake-sender-value" className="text-xs font-medium text-muted-foreground">
          {kind === 'email' ? 'Email address' : 'Domain'}
        </label>
        <input
          id="intake-sender-value"
          className={INPUT}
          placeholder={placeholder}
          value={value}
          maxLength={254}
          onChange={(e) => setValue(e.target.value)}
        />
      </div>
      <div className="space-y-1">
        <label htmlFor="intake-sender-note" className="text-xs font-medium text-muted-foreground">
          Note (optional)
        </label>
        <input
          id="intake-sender-note"
          className={INPUT}
          value={note}
          maxLength={200}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      <Button type="submit" size="sm" disabled={busy !== null || !value.trim()}>
        {busy === 'add' ? (
          <Loader2 className="h-4 w-4 animate-spin mr-1" />
        ) : (
          <Plus className="h-4 w-4 mr-1" />
        )}
        Add sender
      </Button>
    </form>
  );
}

export default function IntakeSendersCard() {
  const list = useSenderList();
  const { setSenders } = list;
  const { busy, run, toast } = useOneAtATime();

  const add = (entry, clear) =>
    run(
      'add',
      () => addSender(entry),
      (saved) => {
        setSenders((rows) => (rows.some((row) => row.id === saved.id) ? rows : [...rows, saved]));
        clear();
        toast({
          title: 'Sender added',
          description: `${saved.value} can now send speaking emails.`,
        });
      }
    );

  const toggle = (row) =>
    run(
      row.id,
      () => updateSender(row.id, { enabled: !row.enabled }),
      (saved) => setSenders((rows) => rows.map((entry) => (entry.id === saved.id ? saved : entry)))
    );

  const remove = (row) =>
    run(
      row.id,
      () => removeSender(row.id),
      () => setSenders((rows) => rows.filter((entry) => entry.id !== row.id))
    );

  return (
    <Card className="md:col-span-2">
      <CardContent className="pt-4 space-y-3">
        <SectionHeading title="Email intake senders">
          Speaking opportunities and acceptances can arrive by email. Only the senders listed here
          create anything: a new opportunity becomes a hidden talk with status Idea, and an
          acceptance that names a stored talk marks it Accepted. Email from anyone else is turned
          away and recorded only as “turned away” in Change history. The list starts empty.
        </SectionHeading>
        <AddSenderForm busy={busy} onAdd={add} />
        <SenderList list={list} busy={busy} onToggle={toggle} onRemove={remove} />
      </CardContent>
    </Card>
  );
}
