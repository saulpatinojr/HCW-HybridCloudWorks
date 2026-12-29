/**
 * Your other calendars, a tab of the Calendar (the owner's calendar design,
 * 2026-12-28): what goes from HCW to the owner's Outlook, the connection,
 * the feed that carries it on to work, and the bookings that come in from
 * there (BookedMeetings.jsx). The owner's alone.
 *
 * HCW keeps the detail. What leaves is a short title and the time
 * (functions/src/lib/outlook-calendar/blocks.js).
 */
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/use-toast';
import ConfirmModal from '@/components/admin/ConfirmModal';
import EmptyState from '@/components/admin/shared/EmptyState';
import { TabLoading } from '@/components/admin/integrations/TabNotice';
import BookedMeetings from './BookedMeetings';
import ConnectOutlook from './ConnectOutlook';
import WorkInvite from './WorkInvite';
import { SENDS } from './outsideWords';

const WHERE = [
  ['HCW', 'Everything, the moment you save.'],
  [
    'Your Outlook calendar',
    'A short block, in a calendar named HCW, about a minute later. It goes from HCW to Outlook only.',
  ],
  [
    'Your work calendar',
    'The same block, through a feed you subscribe to. It usually takes a few hours, and sometimes more than a day.',
  ],
];

const TIME = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' });

function Route() {
  return (
    <ol className="m-0 grid list-none gap-4 p-0 md:grid-cols-3 md:gap-6">
      {WHERE.map(([name, words]) => (
        <li key={name} className="rounded-xl border bg-card p-6">
          <h2 className="type-card-title m-0">{name}</h2>
          <p className="m-0 mt-2 text-muted-foreground">{words}</p>
        </li>
      ))}
    </ol>
  );
}

function SendList({ send, busy, onSave }) {
  return (
    <section aria-labelledby="what-goes-out">
      <h2 id="what-goes-out" className="type-section-title m-0">
        What goes out
      </h2>
      <p className="m-0 mt-1 text-muted-foreground">
        These words and the time are all that leaves HCW.
      </p>
      <ul className="m-0 mt-4 list-none divide-y rounded-xl border bg-card p-0">
        {SENDS.map(({ id, title, about, says, look }) => (
          <li
            key={id}
            className="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-3 px-6 py-4 md:grid-cols-[1fr_18rem_auto]"
          >
            <div>
              <h3 id={`send-${id}`} className="type-card-title m-0">
                {title}
              </h3>
              <p className="m-0 text-sm text-muted-foreground">{about}</p>
            </div>
            <p className={`cal-item m-0 max-md:order-last max-md:col-span-2 ${look}`}>{says}</p>
            <Switch
              checked={send[id] !== false}
              disabled={busy}
              onCheckedChange={(on) => onSave({ send: { [id]: on } })}
              aria-labelledby={`send-${id}`}
            />
          </li>
        ))}
        <li className="px-6 py-4">
          <h3 className="type-card-title m-0">Articles, newsletters and posts</h3>
          <p className="m-0 text-sm text-muted-foreground">
            Never sent. The site does these by itself.
          </p>
        </li>
      </ul>
    </section>
  );
}

function Connected({ connection, busy, onSync, onDisconnect }) {
  const { account, last } = connection;
  return (
    <section aria-labelledby="outlook-connected" className="rounded-xl border bg-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 id="outlook-connected" className="type-section-title m-0">
            Outlook is connected
          </h2>
          <p className="m-0 mt-1 break-words text-muted-foreground">
            {account ? `As ${account}. ` : ''}
            {last?.at
              ? `${last.count} ${last.count === 1 ? 'date is' : 'dates are'} on it. Last checked ${TIME.format(new Date(last.at))}.`
              : 'Nothing has been sent yet.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={onSync} disabled={busy}>
            Check and send now
          </Button>
          <Button variant="outline" onClick={onDisconnect} disabled={busy}>
            Disconnect
          </Button>
        </div>
      </div>
      {last?.error && (
        <p role="alert" className="m-0 mt-4 text-bad">
          {last.error}
        </p>
      )}
    </section>
  );
}

function WorkFeed() {
  return (
    <section aria-labelledby="work-feed" className="rounded-xl border bg-card p-6">
      <h3 id="work-feed" className="type-card-title m-0">
        The feed for work
      </h3>
      <ol className="m-0 mt-3 space-y-2 pl-6">
        <li>
          In Outlook on the web, open <b>Settings</b>, <b>Calendar</b>, <b>Shared calendars</b>.
        </li>
        <li>
          Under <b>Publish a calendar</b>, pick <b>HCW</b> and <b>Can view all details</b>, press{' '}
          <b>Publish</b>, and copy the <b>ICS</b> link.
        </li>
        <li>
          In your work Outlook, choose <b>Add calendar</b>, then <b>Subscribe from web</b>, and
          paste it. Some companies switch this off.
        </li>
      </ol>
      <p className="m-0 mt-3 text-muted-foreground">
        Outlook makes this address, so HCW never holds it. Anyone who has it can read the blocks. If
        it gets out, press <b>Unpublish</b> there, publish again, and subscribe to the new one.
      </p>
    </section>
  );
}

const CLEARED = 'The HCW blocks are off your Outlook calendar.';
const LEFT =
  'HCW is disconnected, but Outlook did not answer, so the blocks are still there. Delete the calendar named HCW in Outlook.';

/** One write at a time, with what went wrong said in words. */
function useSteps(outlook) {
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

function OutlookPart({ outlook }) {
  const steps = useSteps(outlook);
  const [leaving, setLeaving] = useState(false);
  const { connection } = outlook;

  if (outlook.missing) {
    return (
      <EmptyState
        title="This starts after the next server deploy"
        description="Then your talks, exams and dates can go to your Outlook calendar by themselves."
      />
    );
  }
  if (outlook.error) {
    return (
      <EmptyState
        variant="error"
        title="The Outlook connection could not be read"
        description={outlook.error}
        onRetry={outlook.refresh}
      />
    );
  }
  if (!connection) return <TabLoading>Reading your Outlook connection…</TabLoading>;

  const on = connection.status === 'connected';
  return (
    <div className="space-y-8">
      {connection.status === 'signed-out' && (
        <p role="alert" className="m-0 rounded-lg bg-low px-4 py-3 font-medium">
          Outlook is signed out, so nothing goes out. Connect it again below.
        </p>
      )}
      <Route />
      {on ? (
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
      <SendList send={connection.send} busy={steps.busy} onSave={steps.save} />
      {on && (
        <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-6">
          <WorkFeed />
          <WorkInvite
            key={connection.invite.address}
            invite={connection.invite}
            busy={steps.busy}
            onSave={steps.save}
          />
        </div>
      )}
      <ConfirmModal
        open={leaving}
        title="Disconnect Outlook?"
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

/** The two parts stand on their own: one that cannot be read never hides the other. */
export default function OtherCalendarsTab({ outlook }) {
  return (
    <div className="space-y-8">
      <OutlookPart outlook={outlook} />
      <BookedMeetings />
    </div>
  );
}
