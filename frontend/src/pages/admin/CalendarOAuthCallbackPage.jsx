/**
 * Where Microsoft sends the browser back after Connect business account
 * (/admin/calendar/oauth/callback; the server asks for this address in
 * functions/src/lib/work-bookings/microsoft.js).
 *
 * Microsoft's redirect carries `code` and `state`, or `error` when the
 * sign-in was declined or stopped. This page hands the code and state to the
 * server, which checks the state (this person, within ten minutes, once) and
 * exchanges the code, then returns to Your other calendars, or to Setup when
 * the sign-in was started there (lib/signInReturn.js). Like the MCP
 * servers' callback (McpOAuthCallbackPage.jsx) it is only a spinner, it
 * leaves with `replace` so that Back never re-submits the code, and it sits
 * under AdminAuthGuard.
 */
import React, { useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import { postJSON } from '@/lib/api';
import { takeReturn } from '@/lib/signInReturn';

const HOME = '/admin/calendar?tab=outside#business-account';

/** Why Microsoft came back without a code. Its own sentence is not repeated, only its number. */
export function stoppedWords(error, description) {
  const number = /AADSTS\d+/.exec(description || '')?.[0];
  if (number === 'AADSTS65004' || (error === 'access_denied' && !number)) {
    return 'You turned the sign-in down at Microsoft, so nothing was connected.';
  }
  return `Microsoft stopped the sign-in${number ? ` (${number})` : ''}, so nothing was connected. Press Connect business account to try again.`;
}

async function finish(params) {
  const error = params.get('error');
  if (error) throw new Error(stoppedWords(error, params.get('error_description')));
  await postJSON('cms/work-bookings/finish', {
    state: params.get('state') || '',
    code: params.get('code') || '',
  });
}

export default function CalendarOAuthCallbackPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  // Once per visit, even where React runs effects twice: the state works once.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const home = takeReturn() ?? HOME;
    finish(params).then(
      () => {
        toast({ title: 'Your business account is connected' });
        navigate(home, { replace: true });
      },
      (error) =>
        navigate(home, {
          replace: true,
          state: { business: { problem: error?.message || 'The sign-in could not be finished.' } },
        })
    );
  }, [navigate, params, toast]);

  return (
    <div
      role="status"
      className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-muted-foreground"
    >
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      Finishing the sign-in…
    </div>
  );
}
