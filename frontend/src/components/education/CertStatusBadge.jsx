/**
 * The lifecycle badge on a certification card, driven by `describeCertStatus`
 * so the words on the page come from the dates, never from a stale field
 * (#461). Renders nothing for an active exam.
 *
 * Pure on purpose: `today` comes from the page's one `useToday(DATA_AS_OF)`
 * call, never from the clock here. The `/<provider>/education` hubs are
 * pre-rendered and hydrated, and a badge that read `new Date()` in render
 * would print "Retiring" in Monday's HTML and "Retired" in Friday's first
 * client render — a hydration mismatch that throws the prerendered DOM away.
 */
import React from 'react';
import { describeCertStatus } from '@/lib/certStatus';

const STATUS_CLASS = {
  expiring: 'bg-warn-soft text-warn',
  retired: 'bg-mid text-ink-2',
  beta: 'bg-soft text-on-soft',
  upcoming: 'bg-soft text-on-soft',
};

export default function CertStatusBadge({ cert, today, className = '' }) {
  const { status, label, detail } = describeCertStatus(cert, today);
  if (!label) return null;
  return (
    <span
      data-cert-status={status}
      className={`inline-flex w-fit items-center rounded-full px-3 py-1 text-sm font-semibold ${STATUS_CLASS[status] ?? STATUS_CLASS.retired} ${className}`}
    >
      {label}
      {detail ? <span>, {detail}</span> : null}
    </span>
  );
}
