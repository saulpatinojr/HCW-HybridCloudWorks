/**
 * Why a recording could not be sent to Plaud, and what to do about it (ADR
 * 0055). The server's sentence says what is wrong, and for a recording that
 * is too long or too large what to do; where a setting is missing, the link
 * beside it opens the place that puts it right.
 *
 * It also holds the one rule for a 409. Most mean "that step is already
 * running", which is what was wanted. The ones listed here mean the step did
 * NOT start, and taking them for "already running" would leave the page
 * waiting for a transcript nobody is making.
 */
import React from 'react';
import AdminLink from '@/components/admin/shared/AdminLink';

const KEYS_HREF = '/admin/integrations?tab=keys';

const NOT_STARTED = new Set([
  'INTERVIEW_DELETED',
  'PLAUD_NOT_CONFIGURED',
  'AUDIO_LINK_NOT_CONFIGURED',
]);

/** Whether a refused step is in fact already running. */
export const isAlreadyRunning = (error) => error?.status === 409 && !NOT_STARTED.has(error?.code);

const WHAT_TO_DO = Object.freeze({
  PLAUD_NOT_CONFIGURED: { href: KEYS_HREF, link: 'Add the Plaud keys' },
  AUDIO_LINK_NOT_CONFIGURED: { href: KEYS_HREF, link: 'Open the Keys tab' },
});

/** The server's sentence, then the way out of it when there is a known one. */
export default function SourceRefusal({ message, code }) {
  const todo = WHAT_TO_DO[code];
  return (
    <>
      {message}
      {todo ? (
        <>
          {' '}
          <AdminLink to={todo.href} className="underline underline-offset-2">
            {todo.link}
          </AdminLink>
        </>
      ) : null}
    </>
  );
}
