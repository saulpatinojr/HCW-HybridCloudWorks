import React from 'react';
import { useLocation } from 'react-router';
import { navItemFor } from '@/config/adminNav';
import { toneClasses } from '@/lib/status';

/**
 * ServicePageHeader — standardized header for service-integrated admin pages.
 *
 * Layout:
 *   ┌──────────────────────────────────────────────────────────────────┐
 *   │ [icon] Title                                  [Powered by X pill]│
 *   │        ● {service} connected | disconnected                      │
 *   │        Description of what this service does.                    │
 *   └──────────────────────────────────────────────────────────────────┘
 *
 * Props:
 *   icon         — Lucide icon component (required)
 *   title        — Page title; defaults to the navigation registry's label for the
 *                  route, as PageHeader's does (AP-F13, #937), so the menu and the
 *                  heading cannot drift. Pass one only off a registry route.
 *   service      — Service name shown in status line, e.g. "Publer" or "Plaud"
 *   connected    — boolean | 'checking' | 'unknown'  (controls the dot and the
 *                  words beside it, so the state never rests on colour alone)
 *                  'unknown' is for a status check that could not run — not
 *                  the same as disconnected, and shown as neither.
 *   description  — Short paragraph under the status line
 *   poweredBy    — Service brand name for the top-right pill (defaults to `service`)
 *   actions      — Optional node rendered under the pill, right-aligned: the page's
 *                  one primary action (the Certifications Hub's Update Cert Catalog).
 *
 * The icon and the pill are grey: a colour per service was decoration. Only
 * the dot has a colour, because it shows a state.
 */
export default function ServicePageHeader({
  icon: Icon,
  title: ownTitle,
  service,
  connected,
  description,
  poweredBy,
  actions = null,
}) {
  const { pathname } = useLocation();
  const title = ownTitle ?? navItemFor(pathname)?.label ?? '';
  let tone = 'bad';
  let statusText = `${service} disconnected`;
  if (connected === 'checking') {
    tone = 'neutral';
    statusText = `Checking ${service}…`;
  } else if (connected === 'unknown') {
    tone = 'warn';
    statusText = `${service} status unknown`;
  } else if (connected) {
    tone = 'ok';
    statusText = `${service} connected`;
  }
  const hasPowerSource = poweredBy || service;
  const dotClass = `${toneClasses(tone).dot}${connected === 'checking' ? ' animate-pulse' : ''}`;

  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          {Icon && <Icon className="h-6 w-6 text-muted-foreground" aria-hidden="true" />}
          {title}
        </h1>
        <p
          className="text-xs mt-1 flex items-center gap-1.5 text-muted-foreground"
          data-tone={tone}
        >
          <span className={`inline-block w-2 h-2 rounded-full ${dotClass}`} aria-hidden="true" />
          {statusText}
        </p>
        {description && (
          <p className="text-sm text-muted-foreground mt-1.5 max-w-3xl">{description}</p>
        )}
      </div>
      {(hasPowerSource || actions) && (
        <div className="flex shrink-0 flex-col items-end gap-2">
          {hasPowerSource && (
            <span className="inline-flex items-center rounded-full border border-border px-3 py-1 text-xs font-semibold text-muted-foreground">
              Powered by {hasPowerSource}
            </span>
          )}
          {actions}
        </div>
      )}
    </div>
  );
}
