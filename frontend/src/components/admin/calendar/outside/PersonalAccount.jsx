/**
 * The personal account's card on "Your other calendars": the connection that
 * takes HCW's dates out to the owner's Outlook
 * (functions/src/lib/outlook-calendar), and the steps to make it.
 */
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import ConfirmModal from '@/components/admin/ConfirmModal';
import EmptyState from '@/components/admin/shared/EmptyState';
import { TabLoading } from '@/components/admin/integrations/TabNotice';
import ConnectOutlook, { ABOUT } from './ConnectOutlook';
import { AccountCard } from './ConnectSteps';

const TIME = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });

function Connected({ connection, busy, onSync, onDisconnect }) {
  const { account, last } = connection;
  return (
    <AccountCard
      id="personal-account"
      title="Personal account"
      about={ABOUT}
      actions={
        <>
          <Button variant="outline" onClick={onSync} disabled={busy}>
            Check and send now
          </Button>
          <Button variant="outline" onClick={onDisconnect} disabled={busy}>
            Disconnect
          </Button>
        </>
      }
    >
      <p className="m-0 mt-4 break-words">
        <b>{account ? `Connected as ${account}.` : 'Connected.'}</b>{' '}
        {last?.at
          ? `${last.count} ${last.count === 1 ? 'date is' : 'dates are'} on it. Last checked ${TIME.format(new Date(last.at))}.`
          : 'Nothing has been sent yet.'}
      </p>
      {last?.error && (
        <p role="alert" className="m-0 mt-4 text-bad">
          {last.error}
        </p>
      )}
    </AccountCard>
  );
}

const CLEARED = 'The HCW blocks are off your Outlook calendar.';
const LEFT =
  'HCW is disconnected, but Outlook did not answer, so the blocks are still there. Delete the calendar named HCW in Outlook.';

/** One write at a time, with what went wrong said in words. */
export function useOutlookSteps(outlook) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const run = async (work) => {
    setBusy(true);
    setProblem('');
    try {
      const said = await work();
      if (typeof said === 'string') toast({ title: said });
    } catch (error) {
      setProblem(error.message);
    } finally {
      setBusy(false);
    }
  };
  const connected = outlook.connection?.status === 'connected';
  return {
    busy,
    problem,
    setProblem,
    // A changed setting reaches Outlook at once when it is connected.
    save: (settings) =>
      run(async () => {
        await outlook.save(settings);
        if (connected) await outlook.step('sync');
        return 'Saved';
      }),
    connect: () =>
      run(async () => {
        await outlook.step('connect');
      }),
    sync: () =>
      run(async () => {
        const { connection } = await outlook.step('sync');
        return connection?.last?.error ? null : 'Checked, and Outlook is up to date';
      }),
    disconnect: () =>
      run(async () => ((await outlook.step('disconnect')).cleared ? CLEARED : LEFT)),
  };
}

/** The card when there is no connection to show: an older server, a failed read, or one on its way. */
function Waiting({ outlook }) {
  return (
    <AccountCard id="personal-account" title="Personal account" about={ABOUT}>
      <div className="mt-4">
        {outlook.missing && <EmptyState title="This starts after the next server deploy" />}
        {outlook.error && (
          <EmptyState
            variant="error"
            title="The Outlook connection could not be read"
            description={outlook.error}
            onRetry={outlook.refresh}
          />
        )}
        {!outlook.missing && !outlook.error && (
          <TabLoading>Reading your Outlook connection…</TabLoading>
        )}
      </div>
    </AccountCard>
  );
}

export default function PersonalAccount({ outlook, steps }) {
  const [leaving, setLeaving] = useState(false);
  const { connection } = outlook;
  if (outlook.missing || outlook.error || !connection) return <Waiting outlook={outlook} />;
  return (
    <div className="space-y-4">
      {connection.status === 'signed-out' && (
        <p role="alert" className="m-0 rounded-lg bg-low px-4 py-3 font-medium">
          Outlook is signed out, so nothing goes out. Connect it again below.
        </p>
      )}
      {connection.status === 'connected' ? (
        <Connected
          connection={connection}
          busy={steps.busy}
          onSync={steps.sync}
          onDisconnect={() => setLeaving(true)}
        />
      ) : (
        <ConnectOutlook
          connection={connection}
          busy={steps.busy}
          onSave={steps.save}
          onConnect={steps.connect}
          step={outlook.step}
          onEnded={steps.setProblem}
        />
      )}
      {steps.problem && (
        <p role="alert" className="m-0 text-bad">
          {steps.problem}
        </p>
      )}
      <ConfirmModal
        open={leaving}
        title="Disconnect your personal account?"
        description="HCW takes its blocks off your Outlook calendar and forgets the sign-in. Everything stays here, and you can connect again."
        confirmLabel="Disconnect"
        onCancel={() => setLeaving(false)}
        onConfirm={() => {
          setLeaving(false);
          steps.disconnect();
        }}
      />
    </div>
  );
}
