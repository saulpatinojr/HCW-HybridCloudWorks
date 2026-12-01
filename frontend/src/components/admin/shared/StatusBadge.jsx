/**
 * StatusBadge — the one way a status is shown in the admin (ADR 0033 §2).
 *
 * Colour plus an icon plus the word, so the state reads without colour, and
 * a `title` carrying the help sentence so an unfamiliar word explains itself
 * on hover. Pass a system status (`toSystemStatus`), a content status id or
 * item (`contentStatusInfo`), or any `{ label, tone, help }`.
 */
import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  CircleOff,
  Unplug,
  XCircle,
} from 'lucide-react';
import { contentStatusInfo, toneClasses, toneOf, toSystemStatus } from '@/lib/status';

// The three tones that mean a state take their colour from the shared helper
// (`toneClasses`), so the colour is written once for the whole portal. The
// other three are grey; each has its own shape and icon so they read apart.
const TONES = {
  ok: { className: toneClasses('ok').box, Icon: CheckCircle2 },
  warn: { className: toneClasses('warn').box, Icon: AlertTriangle },
  bad: { className: toneClasses('bad').box, Icon: XCircle },
  // Offline: a solid chip in the page's ink colour with an unplugged icon, so
  // it reads apart from Critical's red at a glance and without colour.
  // Critical answered and said no; offline did not answer at all, and the
  // fix is a different one.
  down: {
    className: 'border-foreground bg-foreground text-background',
    Icon: Unplug,
  },
  off: {
    className: 'border-border bg-muted text-muted-foreground',
    Icon: CircleOff,
  },
  muted: {
    className: 'border-border bg-background text-muted-foreground',
    Icon: CircleDashed,
  },
};

export function statusFromProps({ system, content, status }) {
  if (system !== undefined) return toSystemStatus(system);
  if (content !== undefined) return contentStatusInfo(content);
  return status || toSystemStatus(undefined);
}

export default function StatusBadge({
  system,
  content,
  status,
  size = 'sm',
  className = '',
  showIcon = true,
}) {
  const info = statusFromProps({ system, content, status });
  const tone = TONES[info.tone] || TONES.muted;
  const { Icon } = tone;
  const sizing = size === 'xs' ? 'px-1.5 py-0 text-xs gap-1' : 'px-2 py-0.5 text-xs gap-1.5';
  return (
    <span
      className={`inline-flex items-center rounded-full border font-medium whitespace-nowrap transition-colors duration-300 motion-reduce:transition-none ${sizing} ${tone.className} ${className}`}
      title={info.help || undefined}
      data-status={info.id}
      data-tone={toneOf(info.tone)}
    >
      {showIcon && (
        <Icon className={size === 'xs' ? 'h-2.5 w-2.5' : 'h-3 w-3'} aria-hidden="true" />
      )}
      {info.label}
    </span>
  );
}
