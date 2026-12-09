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

const INPUT = 'w-full text-sm border border-border rounded-md px-3 py-1.5 bg-background';

export default function IntakeSendersCard() {
  const { authReady } = useAuthReady();
  const { toast } = useToast();
  const [senders, setSenders] = useState([]);
  const [sendReceipts, setSendReceipts] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [kind, setKind] = useState('email');
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(null);
  const busyRef = useRef(false);
  const generation = useRef(0);

  const load = useCallback(() => {
    const mine = ++generation.current;
    fetchIntakeConfig()
      .then((config) => {
        if (mine !== generation.current) return;
        setSenders(config.senders);
        setSendReceipts(config.sendReceipts);
        setLoadError('');
      })
      .catch((err) => {
        if (mine === generation.current)
          setLoadError(err?.message || 'The sender list could not be read.');
      })
      .finally(() => {
        if (mine === generation.current) setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (!authReady) return undefined;
    load();
    return () => {
      generation.current += 1;
    };
  }, [authReady, load]);

  /** One change at a time: a button is off while its request is out. */
  const run = async (key, action, done) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(key);
    try {
      const result = await action();
      done?.(result);
    } catch (err) {
      toast({ title: 'Not saved', description: err?.message, variant: 'destructive' });
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  };

  const add = (event) => {
    event.preventDefault();
    if (!value.trim()) return;
    run(
      'add',
      () => addSender({ kind, value: value.trim(), note: note.trim() }),
      (saved) => {
        setSenders((list) => (list.some((row) => row.id === saved.id) ? list : [...list, saved]));
        setValue('');
        setNote('');
        toast({
          title: 'Sender added',
          description: `${saved.value} can now send speaking emails.`,
        });
      }
    );
  };

  const toggle = (row) =>
    run(
      row.id,
      () => updateSender(row.id, { enabled: !row.enabled }),
      (saved) => setSenders((list) => list.map((entry) => (entry.id === saved.id ? saved : entry)))
    );

  const remove = (row) =>
    run(
      row.id,
      () => removeSender(row.id),
      () => setSenders((list) => list.filter((entry) => entry.id !== row.id))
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

  let body;
  if (loading) {
    body = <TabLoading>Loading the sender list…</TabLoading>;
  } else if (loadError) {
    body = (
      <p className="text-sm text-destructive" role="alert">
        {loadError}{' '}
        <button
          type="button"
          className="underline"
          onClick={() => {
            setLoading(true);
            load();
          }}
        >
          Try again
        </button>
      </p>
    );
  } else if (senders.length === 0) {
    body = (
      <p className="text-sm text-muted-foreground">
        No senders yet, so every speaking email is turned away. Add one above.
      </p>
    );
  } else {
    body = (
      <ul
        className="divide-y divide-border rounded-md border border-border"
        aria-label="Email intake senders"
      >
        {senders.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
            <span className="font-mono break-all">
              {row.kind === 'domain' ? `@${row.value}` : row.value}
            </span>
            <span className="text-xs text-muted-foreground">
              {row.kind === 'domain' ? 'whole domain' : 'one address'}
              {row.note ? ` · ${row.note}` : ''}
              {row.enabled ? '' : ' · switched off'}
            </span>
            <span className="ml-auto flex gap-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy !== null}
                onClick={() => toggle(row)}
              >
                {row.enabled ? 'Switch off' : 'Switch on'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 px-2 text-destructive"
                aria-label={`Remove ${row.value}`}
                disabled={busy !== null}
                onClick={() => remove(row)}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </span>
          </li>
        ))}
      </ul>
    );
  }

  const placeholder = SENDER_KINDS.find((k) => k.id === kind)?.placeholder;

  return (
    <Card className="md:col-span-2">
      <CardContent className="pt-4 space-y-3">
        <SectionHeading title="Email intake senders">
          Speaking opportunities and acceptances can arrive by email. Only the senders listed here
          create anything: a new opportunity becomes a hidden talk with status Idea, and an
          acceptance that names a stored talk marks it Accepted. Email from anyone else is turned
          away and recorded only as “turned away” in Change history. The list starts empty.
        </SectionHeading>

        <form
          className="grid gap-2 md:grid-cols-[10rem_1fr_1fr_auto] items-end"
          onSubmit={add}
          aria-label="Add an email intake sender"
        >
          <div className="space-y-1">
            <label
              htmlFor="intake-sender-kind"
              className="text-xs font-medium text-muted-foreground"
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
              className="text-xs font-medium text-muted-foreground"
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
              className="text-xs font-medium text-muted-foreground"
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

        {body}

        {!loading && !loadError && sendReceipts !== null ? (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={sendReceipts}
              disabled={busy !== null}
              onChange={toggleReceipts}
            />
            <span>
              Send a receipt by email
              <span className="block text-xs text-muted-foreground">
                When on, a listed sender whose email adds or accepts a talk gets a short “received”
                email, sent from the newsletter’s address through Resend. Nobody else is ever
                emailed. Off unless you turn it on.
              </span>
            </span>
          </label>
        ) : null}
      </CardContent>
    </Card>
  );
}
