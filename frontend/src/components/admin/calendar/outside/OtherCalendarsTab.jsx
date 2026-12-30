/**
 * Your other calendars, a tab of the Calendar (the owner's calendar design,
 * 2026-12-28): the owner's two Microsoft accounts side by side, what goes
 * from HCW to the personal one, the feed that carries it on to work, and the
 * bookings that come in from the business one. The owner's alone.
 *
 * HCW keeps the detail. What leaves is a short title and the time
 * (functions/src/lib/outlook-calendar/blocks.js).
 */
import React from 'react';
import { Switch } from '@/components/ui/switch';
import BookedMeetings from './BookedMeetings';
import BusinessAccount from './BusinessAccount';
import PersonalAccount, { useOutlookSteps } from './PersonalAccount';
import useBusiness from './useBusiness';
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

/** Each part stands on its own: one that cannot be read never hides another. */
export default function OtherCalendarsTab({ outlook }) {
  const steps = useOutlookSteps(outlook);
  const business = useBusiness();
  const { connection } = outlook;
  return (
    <div className="space-y-8">
      <Route />
      <div className="grid items-start gap-4 lg:grid-cols-2 lg:gap-6">
        <PersonalAccount outlook={outlook} steps={steps} />
        <BusinessAccount business={business} />
      </div>
      {connection && <SendList send={connection.send} busy={steps.busy} onSave={steps.save} />}
      {connection?.status === 'connected' && (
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
      <BookedMeetings business={business} />
    </div>
  );
}
