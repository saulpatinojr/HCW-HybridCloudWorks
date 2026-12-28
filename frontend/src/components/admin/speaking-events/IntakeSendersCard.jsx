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
 *
 * One switch, off until the owner turns it on: send each listed sender a
 * short receipt by email, through the site's existing Resend account. It is
 * left out when the server is older than the switch.
 *
 * The website is deployed on merge and the server by hand later, so for a
 * while the live server may not have these routes at all. Its read then
 * answers 404, and the card says the server has not been updated yet instead
 * of showing an error or a form that cannot save; nothing else on the
 * Speaking page is affected.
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
  fetchIntakeConfig,
  removeSender,
  saveSendReceipts,
  updateSender,
} from '@/lib/speakingIntake';

/** What the card says while the live server does not have the sender list yet. */
export const NOT_AVAILABLE_YET =
  'Email intake is not available yet: the server has not been updated with it. Nothing can be added here until it is, and nothing else on the Speaking page is affected.';

const INPUT = 'w-full text-sm border border-input rounded-md px-3 py-2 bg-background';

/** The stored list, read once auth is ready; only the newest read counts. */
function useSenderList() {
  const { authReady } = useAuthReady();
  const [senders, setSenders] = useState([]);
  const [sendReceipts, setSendReceipts] = useState(null);
  const [notYet, setNotYet] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const generation = useRef(0);

  const load = useCallback(() => {
    const mine = ++generation.current;
    const current = () => mine === generation.current;
    fetchIntakeConfig()
      .then((config) => {
        if (!current()) return;
        setSenders(config.senders);
        setSendReceipts(config.sendReceipts);
        setNotYet(false);
        setLoadError('');
      })
      .catch((err) => {
        if (!current()) return;
        // 404: the live server is older than these routes (deployed later).
        setNotYet(err?.status === 404);
        setLoadError(err?.message || 'The sender list could not be read.');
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

  return { senders, setSenders, sendReceipts, setSendReceipts, notYet, loading, loadError, retry };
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
      <span className="text-sm text-muted-foreground">{senderDetail(row)}</span>
      <span className="ml-auto flex gap-1">
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={onToggle}>
          {row.enabled ? 'Switch off' : 'Switch on'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="text-destructive"
          aria-label={`Remove ${row.value}`}
          disabled={disabled}
          onClick={onRemove}
        >
          <Trash2 className="h-4 w-4" />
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
        <label
          htmlFor="intake-sender-kind"
          className="font-semibold text-muted-foreground text-base"
        >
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
        <label
          htmlFor="intake-sender-value"
          className="font-semibold text-muted-foreground text-base"
        >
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
        <label
          htmlFor="intake-sender-note"
          className="font-semibold text-muted-foreground text-base"
        >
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

function ReceiptSwitch({ checked, disabled, onChange }) {
  return (
    <label className="flex items-start gap-2 text-base">
      <input
        type="checkbox"
        className="mt-1"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
      <span>
        Send a receipt by email
        <span className="block text-sm text-muted-foreground">
          When on, a listed sender whose email adds or accepts a talk gets a short “received” email,
          sent from the newsletter’s address through Resend. Nobody else is ever emailed. Off unless
          you turn it on.
        </span>
      </span>
    </label>
  );
}

export default function IntakeSendersCard() {
  const list = useSenderList();
  const { setSenders, sendReceipts, setSendReceipts, notYet, loading, loadError } = list;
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

  const toggleReceipts = () =>
    run(
      'receipts',
      () => saveSendReceipts(!sendReceipts),
      (saved) => {
        setSendReceipts(saved);
        toast({
          title: saved ? 'Receipts on' : 'Receipts off',
          description: saved
            ? 'Listed senders now get a short receipt by email.'
            : 'No receipts are sent.',
        });
      }
    );

  const showReceipts = !loading && !loadError && sendReceipts !== null;

  return (
    <Card className="md:col-span-2">
      <CardContent className="pt-6 space-y-3">
        <SectionHeading title="Email intake senders">
          Speaking opportunities and acceptances can arrive by email. Only the senders listed here
          create anything: a new opportunity becomes a hidden talk with status Idea, and an
          acceptance that names a stored talk marks it Accepted. Email from anyone else is turned
          away and recorded only as “turned away” in Change history. The list starts empty.
        </SectionHeading>
        {notYet ? (
          <p className="text-sm text-muted-foreground" data-testid="intake-senders-not-yet">
            {NOT_AVAILABLE_YET}
          </p>
        ) : (
          <>
            <AddSenderForm busy={busy} onAdd={add} />
            <SenderList list={list} busy={busy} onToggle={toggle} onRemove={remove} />
            {showReceipts ? (
              <ReceiptSwitch
                checked={sendReceipts}
                disabled={busy !== null}
                onChange={toggleReceipts}
              />
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
