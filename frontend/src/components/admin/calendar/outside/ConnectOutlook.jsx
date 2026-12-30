/**
 * Connecting the personal account, in three steps: make the app, tell HCW its id, sign in
 * at Microsoft with a short code. The sign-in happens on Microsoft's own
 * page; this one only asks the server, every few seconds, whether it is done.
 */
import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import AdminField from '@/components/admin/shared/AdminField';
import { AccountCard, CommandLine, CopyButton, Step } from './ConnectSteps';

export const ASK_EVERY_MS = 5000;
export const ABOUT =
  'Outlook.com, Hotmail or Live. HCW puts your talks, exams and dates on it, in a calendar named HCW.';
/** Makes an app that has no secret and takes personal accounts only, and prints its id. */
export const APP_COMMAND =
  'az ad app create --display-name "HCW Calendar" --sign-in-audience PersonalMicrosoftAccount --requested-access-token-version 2 --is-fallback-public-client true --query appId -o tsv';

function AppId({ clientId, busy, onSave }) {
  const [value, setValue] = useState(clientId);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSave({ clientId: value.trim() });
      }}
    >
      <AdminField
        id="outlook-app-id"
        label="Application id"
        hint="It names the app. It isn’t a password."
        className="min-w-0 flex-1 space-y-2"
        plainLabel
        labelClassName="font-semibold"
      >
        <input
          id="outlook-app-id"
          className="site-field"
          autoComplete="off"
          spellCheck={false}
          placeholder="00000000-0000-0000-0000-000000000000"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
      </AdminField>
      <Button
        type="submit"
        variant="outline"
        disabled={busy || !value.trim() || value.trim() === clientId}
      >
        Save
      </Button>
    </form>
  );
}

/** The code to type at Microsoft, and the wait for it. */
export function SignInCode({ waiting, step, onEnded }) {
  const { code } = waiting;
  useEffect(() => {
    let timer = null;
    let over = false;
    const ask = async () => {
      let answer = null;
      try {
        answer = await step('collect');
      } catch {
        // The server or the network missed one question; the next one asks again.
      }
      if (over) return;
      if (answer?.state === 'ended') onEnded(answer.reason);
      else if (answer?.state !== 'connected') timer = setTimeout(ask, ASK_EVERY_MS);
    };
    timer = setTimeout(ask, ASK_EVERY_MS);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [code, step, onEnded]);
  return (
    <div className="space-y-3">
      <p className="m-0">
        Type this code on Microsoft’s page, and sign in with the account whose calendar this is.
      </p>
      <p className="m-0 font-mono text-3xl font-semibold tracking-wider">{code}</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <a href={waiting.address} target="_blank" rel="noreferrer">
            Open Microsoft’s page
          </a>
        </Button>
        <CopyButton text={code}>Copy the code</CopyButton>
      </div>
      <p role="status" className="m-0 flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Waiting for you to finish there. This page moves on by itself.
      </p>
    </div>
  );
}

/**
 * @param {object} props
 * @param {object} props.connection
 * @param {boolean} props.busy a save or a step is under way
 * @param {(settings: object) => void} props.onSave
 * @param {() => void} props.onConnect
 * @param {(action: string) => Promise<object>} props.step asks the server whether the sign-in is done
 * @param {(reason: string) => void} props.onEnded
 */
export default function ConnectOutlook({ connection, busy, onSave, onConnect, step, onEnded }) {
  const { clientId, waiting } = connection;
  return (
    <AccountCard id="personal-account" title="Personal account" about={ABOUT}>
      <ol className="m-0 mt-6 list-none space-y-8 p-0">
        <Step number={1} title="Make the app, once">
          <p className="m-0">
            Open{' '}
            <a href="https://shell.azure.com" target="_blank" rel="noreferrer">
              Azure Cloud Shell
            </a>
            , signed in to your own directory, and run this line. It prints the application id.
          </p>
          <CommandLine>{APP_COMMAND}</CommandLine>
        </Step>
        <Step number={2} title="Paste its id here">
          <AppId key={clientId} clientId={clientId} busy={busy} onSave={onSave} />
        </Step>
        <Step number={3} title="Sign in at Microsoft">
          {waiting ? (
            <SignInCode waiting={waiting} step={step} onEnded={onEnded} />
          ) : (
            <>
              <p className="m-0">
                Microsoft asks whether HCW may read and change your calendars. HCW writes only to
                the calendar it makes, named HCW.
              </p>
              <Button onClick={onConnect} disabled={busy || !clientId}>
                Connect personal account
              </Button>
            </>
          )}
        </Step>
      </ol>
    </AccountCard>
  );
}
