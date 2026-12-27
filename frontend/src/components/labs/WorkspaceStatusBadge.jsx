/**
 * The one-word state of the lab workspaces on the public pages, from the
 * same read the Coder status card uses (`GET public/labs/coder-status`,
 * #680), in the shared status vocabulary (lib/status.js, ADR 0033 §2):
 *
 *   healthy      configured, reachable, and the detail (running count) read
 *   degraded     reachable, but the detail could not be read
 *   offline      not configured, not reachable, the route missing, or the
 *                read failed: to a visitor, all four mean the workspaces
 *                cannot be opened, and which one is not theirs to know
 *                (it was `unavailable` until 2026-10-08)
 *   unknown      nothing has arrived yet
 *
 * A badge, not a card: the pane page and the provider lists want the word
 * beside the heading, and the card with the templates and capacity stays on
 * the cross-provider index. Colour plus the word, so the state reads without
 * colour; the title carries the vocabulary's help sentence.
 */
import React from 'react';
import { toSystemStatus } from '@/lib/status';

/**
 * The vocabulary word for a status read. `status` is `undefined` while
 * nothing has arrived, `null` when the route answered 404, otherwise the
 * body (LabsLearnPage's `settle`).
 */
export function workspaceStatusWord({ status, loading, error }) {
  if (error) return 'offline';
  if (status === undefined) return loading ? 'unknown' : 'offline';
  if (status === null || status.configured !== true || status.reachable !== true) {
    return 'offline';
  }
  return typeof status.capacity?.running === 'number' ? 'healthy' : 'degraded';
}

const TONE_CLASSES = {
  ok: 'border-transparent bg-ok-soft text-ok',
  warn: 'border-transparent bg-warn-soft text-warn',
  bad: 'border-bad text-bad',
  // Offline (lib/status.js `down`).
  down: 'border-transparent bg-mid text-ink',
  muted: 'border-transparent bg-mid text-ink-2',
};

/**
 * @param {object} props
 * @param {object|null|undefined} props.status the status read's body
 * @param {boolean} props.loading
 * @param {Error|null} props.error
 */
export default function WorkspaceStatusBadge({ status, loading, error }) {
  const info = toSystemStatus(workspaceStatusWord({ status, loading, error }));
  return (
    <span
      className="inline-flex items-center gap-2 rounded-full text-sm font-semibold whitespace-nowrap"
      data-testid="workspace-status"
      data-status={info.id}
      title={info.help}
    >
      <span className="text-ink-2 font-normal">Workspaces</span>
      <span
        className={`rounded-full border px-2 py-px ${TONE_CLASSES[info.tone] || TONE_CLASSES.muted}`}
      >
        {info.label}
      </span>
    </span>
  );
}
