/**
 * The business account's card on "Your other calendars": the owner's
 * Microsoft 365 sign-in, which lets HCW read the calendar that Microsoft
 * Bookings writes to and nothing else (functions/src/lib/work-bookings).
 *
 * Connect leaves for Microsoft's own page in this tab, and Microsoft returns
 * the tab to CalendarOAuthCallbackPage, which finishes the sign-in and comes
 * back here. A problem on the way arrives in the router's state.
 */
import React, { useState } from 'react';
import { useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import ConfirmModal from '@/components/admin/ConfirmModal';
import EmptyState from '@/components/admin/shared/EmptyState';
import AdminField from '@/components/admin/shared/AdminField';
import { TabLoading } from '@/components/admin/integrations/TabNotice';
import { hardAssign } from '@/lib/hardNavigate';
import { AccountCard, CommandLine, Step } from './ConnectSteps';
import Said from './Said';
import { useSaid } from './useBusiness';

const ABOUT =
  'Microsoft 365. HCW reads the meetings people book with you in Microsoft Bookings. It can’t change anything there.';
/** Where Microsoft returns to, as the server asks for it (work-bookings/microsoft.js); a test holds the two together. */
export const RETURN_ADDRESS = 'https://hybridcloudworks.com/admin/calendar/oauth/callback';
const DAY = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' });

/** Signs in to the account's own directory. */
export const signInCommand = (address) =>
  `az login --tenant ${address.split('@')[1] || 'example.com'} --allow-no-subscriptions`;
/** Makes an app that has no secret and takes this directory's accounts only, and prints its id. */
export const APP_COMMAND = `az ad app create --display-name "HCW Bookings" --sign-in-audience AzureADMyOrg --public-client-redirect-uris ${RETURN_ADDRESS} --query appId -o tsv`;

function Field({ id, label, hint, ...input }) {
  return (
    <AdminField
      id={id}
      label={label}
      hint={hint}
      className="space-y-2"
      plainLabel
      labelClassName="font-semibold"
    >
      <input id={id} className="site-field" autoComplete="off" spellCheck={false} {...input} />
    </AdminField>
  );
}

function Connect({ bookings, busy, onSave, onConnect }) {
  const [mailbox, setMailbox] = useState(bookings.mailbox);
  const [clientId, setClientId] = useState(bookings.clientId);
  const typed = { mailbox: mailbox.trim(), clientId: clientId.trim() };
  const changed = typed.mailbox !== bookings.mailbox || typed.clientId !== bookings.clientId;
  const whole = Boolean(typed.mailbox && typed.clientId);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSave(typed);
      }}
    >
      <ol className="m-0 mt-6 list-none space-y-8 p-0">
        <Step number={1} title="Say which account">
          <Field
            id="business-address"
            type="email"
            label="Business email address"
            hint="The account your booking page is on."
            value={mailbox}
            onChange={(event) => setMailbox(event.target.value)}
          />
        </Step>
        <Step number={2} title="Make the app, once">
          <p className="m-0">
            In PowerShell on your computer, sign in as the account that administers this directory.
            The second line prints the application id.
          </p>
          <CommandLine>{signInCommand(typed.mailbox)}</CommandLine>
          <CommandLine>{APP_COMMAND}</CommandLine>
          <Field
            id="business-app-id"
            label="Application id"
            hint="It names the app. It isn’t a password."
            placeholder="00000000-0000-0000-0000-000000000000"
            value={clientId}
            onChange={(event) => setClientId(event.target.value)}
          />
          <Button type="submit" variant="outline" disabled={busy || !changed || !whole}>
            Save
          </Button>
        </Step>
        <Step number={3} title="Sign in at Microsoft">
          <p className="m-0">
            Microsoft asks whether HCW may read your calendar’s basic details, and brings you back
            here. The text of a meeting is never included.
          </p>
          <Button type="button" onClick={onConnect} disabled={busy || changed || !whole}>
            Connect business account
          </Button>
        </Step>
      </ol>
    </form>
  );
}

/** The card when there is nothing to show yet: an older server, a failed read, or one on its way. */
function Waiting({ business }) {
  return (
    <div className="mt-4">
      {business.missing && (
        <EmptyState
          title="This starts after the next server deploy"
          description="Then you can connect the account your booking page is on."
        />
      )}
      {business.error && (
        <EmptyState
          variant="error"
          title="The business account could not be read"
          description={business.error}
          onRetry={business.refresh}
        />
      )}
      {!business.missing && !business.error && (
        <TabLoading>Reading your business account…</TabLoading>
      )}
    </div>
  );
}

function standsAs({ account, connectedAt }) {
  const since = connectedAt ? ` Since ${DAY.format(new Date(connectedAt))}.` : '';
  return [account ? `Connected as ${account}.` : 'Connected.', since];
}

export default function BusinessAccount({ business }) {
  const { state } = useLocation();
  const { busy, said, problem, run } = useSaid(state?.business?.problem);
  const [leaving, setLeaving] = useState(false);
  const { bookings, step, save } = business;
  const connected = bookings?.status === 'connected';
  const [name, since] = connected ? standsAs(bookings) : [];
  return (
    <AccountCard
      id="business-account"
      title="Business account"
      about={ABOUT}
      actions={
        connected && (
          <Button variant="outline" onClick={() => setLeaving(true)} disabled={busy}>
            Disconnect
          </Button>
        )
      }
    >
      {bookings?.status === 'signed-out' && (
        <p role="alert" className="m-0 mt-4 rounded-lg bg-low px-4 py-3 font-medium">
          Microsoft signed this account out, so bookings don’t show. Connect it again below.
        </p>
      )}
      {connected && (
        <p className="m-0 mt-4 break-words">
          <b>{name}</b>
          {since}
        </p>
      )}
      {bookings && !connected && (
        <Connect
          key={`${bookings.mailbox} ${bookings.clientId}`}
          bookings={bookings}
          busy={busy}
          onSave={(settings) =>
            run(async () => {
              await save(settings);
              return 'Saved.';
            })
          }
          onConnect={() => run(async () => hardAssign((await step('connect')).address))}
        />
      )}
      {!bookings && <Waiting business={business} />}
      <Said said={said} problem={problem} />
      <ConfirmModal
        open={leaving}
        title="Disconnect your business account?"
        description="HCW forgets the sign-in, and your bookings no longer show on the Calendar. Nothing changes in Microsoft 365, and you can connect again."
        confirmLabel="Disconnect"
        onCancel={() => setLeaving(false)}
        onConfirm={() => {
          setLeaving(false);
          run(async () => {
            await step('disconnect');
            return 'Disconnected.';
          });
        }}
      />
    </AccountCard>
  );
}
