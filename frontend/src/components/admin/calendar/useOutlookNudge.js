/**
 * After a save that can change the owner's Calendar, asks the server to
 * check the Outlook calendar, so a block is there within about a minute and
 * not at the next 15-minute check. For the owner's role only. It says
 * nothing and stops nothing when it fails: the server checks by itself.
 */
import { useEffect } from 'react';
import { satisfiesRole } from '@/config/adminNav';
import { postJSON } from '@/lib/api';
import { onWrite } from '@/lib/writeEvents';

/** The routes whose writes can move, add or remove a block. */
const ROUTES = [
  'upsertSpeakerEvent',
  'deleteSpeakerEvent',
  'cms/speaker-events',
  'cms/cert-plans',
  'cms/cert-tracker',
  'cms/certifications',
  'cms/attend-events',
  'cms/community-days/events',
];
/** Several saves in a row ask once. */
export const NUDGE_AFTER_MS = 5000;

const movesTime = (route) =>
  ROUTES.some((start) => route === start || route.startsWith(`${start}/`));

export default function useOutlookNudge(role) {
  useEffect(() => {
    if (!role || !satisfiesRole(role, 'super_admin')) return undefined;
    let timer = null;
    const ask = () => postJSON('cms/outlook-calendar/sync', {}).catch(() => {});
    const stop = onWrite((route) => {
      if (!movesTime(route)) return;
      clearTimeout(timer);
      timer = setTimeout(ask, NUDGE_AFTER_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [role]);
}
