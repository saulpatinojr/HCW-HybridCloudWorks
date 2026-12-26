/**
 * An application's state, and the few moves that are the owner's to make
 * (owner instructions 2026-12-23; the API's lifecycle.js is the authority).
 *
 *   An application    Interested, Preparing and Ready follow the completion
 *                     percentage. The one move is "Confirm submitted".
 *   Submitted         frozen as it was sent. The moves are back to
 *                     Preparing, Accepted and Denied.
 *   A profile         once Accepted or Denied the record is the program's
 *   repository        profile repository: dates and documents, no
 *                     percentage. "Start a new application" files the
 *                     finished cycle inside the record and reopens it.
 */
import React, { useState } from 'react';
import { Archive, Loader2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import ConfirmModal from '@/components/admin/ConfirmModal';
import {
  allowedTransitions,
  ambassadorStatusInfo,
  hasLifecycle,
  isFrozen,
  isProfile,
} from './ambassadorModel';
import { TextField } from './Parts';

const whenStamp = (iso) =>
  iso ? `${iso.slice(0, 16).replace('T', ' ')} UTC` : 'an unrecorded time';

/** The dates a decision is recorded with, and which are required. */
const DECISION_FIELDS = {
  accepted: [
    { key: 'startDate', label: 'Start date', required: true },
    { key: 'expirationDate', label: 'End date', required: true },
    { key: 'renewalDate', label: 'Renewal date (optional)', required: false },
  ],
  denied: [
    {
      key: 'expirationDate',
      label: 'End date',
      required: true,
      hint: 'The day the window opens to apply again.',
    },
  ],
};

const DECISION_WORDS = {
  accepted:
    'The membership becomes Active, and this record becomes its profile repository: a place for its dates and documents. Nothing in it is submitted anywhere.',
  denied:
    'The program reads as Denied until the end date. This record is kept as a profile repository, and a new application can start from that day.',
};

/**
 * Record Accepted or Denied, with the dates that decision carries.
 * `onConfirm(body)` saves; `extra` is added to the body (the Settings tab
 * marks a correction with it).
 */
export function DecisionDialog({
  decision,
  application,
  programName,
  busy,
  onCancel,
  onConfirm,
  extra = {},
}) {
  const fields = DECISION_FIELDS[decision] || [];
  // The dates already on the record are offered, unless they meant something
  // else: an accepted membership's end date is not the day a refusal's window
  // opens, so a correction to Denied starts with the box empty.
  const carries = decision !== 'denied' || application?.status === 'denied';
  const stored = (key) => (carries && application?.[key]) || '';
  const [dates, setDates] = useState(() =>
    Object.fromEntries(fields.map(({ key }) => [key, stored(key)]))
  );
  const [note, setNote] = useState('');
  const missing = fields.filter(({ key, required }) => required && !dates[key]);
  const backwards =
    Boolean(dates.startDate && dates.expirationDate) && dates.expirationDate < dates.startDate;
  const { label } = ambassadorStatusInfo(decision);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent className="w-[calc(100%-2rem)] sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            Record {label}: {programName}
          </DialogTitle>
          <DialogDescription>{DECISION_WORDS[decision]}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          aria-label={`Record ${label}`}
          onSubmit={(event) => {
            event.preventDefault();
            if (missing.length > 0 || backwards) return;
            // An emptied box clears a date the record held; one that was never set is not sent.
            const sent = Object.fromEntries(
              Object.entries(dates)
                .filter(([key, value]) => value || application?.[key])
                .map(([key, value]) => [key, value || null])
            );
            onConfirm({ status: decision, ...sent, statusNote: note.trim(), ...extra });
          }}
        >
          {fields.map(({ key, label: fieldLabel, hint }) => (
            <TextField
              key={key}
              id={`decision-${key}`}
              label={fieldLabel}
              type="date"
              hint={hint}
              value={dates[key]}
              onChange={(value) => setDates((d) => ({ ...d, [key]: value }))}
            />
          ))}
          {backwards && (
            <p className="mb-0 text-xs text-destructive" role="alert">
              The end date is before the start date.
            </p>
          )}
          <TextField
            id="decision-note"
            label="Note for the history"
            value={note}
            onChange={setNote}
            placeholder="What happened"
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || missing.length > 0 || backwards}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Record {label}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** "38% complete: evidence 50%, answers 25%", from what the API worked out. */
export function completionWords(completion) {
  if (!completion) return '';
  const parts = [
    completion.evidence === null ? null : `evidence ${completion.evidence}%`,
    completion.answers === null
      ? null
      : `answers ${completion.answers}% (${completion.answered} of ${completion.questions})`,
  ].filter(Boolean);
  return `${completion.percent}% complete${parts.length ? `: ${parts.join(', ')}` : ''}`;
}

function CompletionBar({ completion }) {
  return (
    <div className="space-y-1" data-testid="application-completion">
      <div
        className="h-2 w-full max-w-md overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label="Application completion"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={completion.percent}
      >
        <div className="h-full bg-primary" style={{ width: `${completion.percent}%` }} />
      </div>
      <p className="mb-0 text-xs text-muted-foreground">
        {completionWords(completion)}. The state follows this number: Preparing from 25%, Ready from
        90%.
      </p>
    </div>
  );
}

/** What starting a new application does, said before it is done. */
const NEW_APPLICATION_WORDS =
  'The finished one (its dates, answers, attached evidence and documents) is filed in this record under Past applications, and the record becomes an application again, starting at Interested. The membership keeps its dates until the end date.';

const STRIP =
  'flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted/40 p-3 text-sm';

/** When a new application can start in a profile repository that cannot take one yet. */
function startNewWords({ canStartNew, startNewOpens }) {
  if (canStartNew) return '';
  return startNewOpens
    ? ` A new application can start on ${startNewOpens}.`
    : ' Add the end date under Dates and notes: it is the day a new application can start.';
}

/** A profile repository's strip: what the record is now, and Start a new application. */
function ProfileStrip({ lifecycle, busy, dirty, onStartNew }) {
  return (
    <div className={STRIP}>
      <Archive className="h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="mb-0 min-w-0 flex-1 basis-60">
        <span className="font-medium">Profile repository.</span> This record is not an application
        to submit: it keeps the program&apos;s dates and documents, and the time of each save.
        {startNewWords(lifecycle)}
      </p>
      <div className="space-y-1 text-right">
        <Button
          size="sm"
          disabled={busy || dirty || !lifecycle.canStartNew}
          aria-describedby={dirty ? 'state-start-new-hint' : undefined}
          onClick={onStartNew}
        >
          Start a new application
        </Button>
        {dirty && (
          <p id="state-start-new-hint" className="mb-0 text-xs text-muted-foreground">
            Save your changes first.
          </p>
        )}
      </div>
    </div>
  );
}

/** A Submitted application's strip: when it was frozen, and the three moves out of it. */
function FrozenStrip({ lifecycle, busy, onReopen, onDecision }) {
  return (
    <div className={STRIP}>
      <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="mb-0 min-w-0 flex-1 basis-60">
        <span className="font-medium">Submitted and frozen</span> on{' '}
        {whenStamp(lifecycle.submittedAt)}. Nothing here can change except the state.
      </p>
      <Button size="sm" variant="outline" disabled={busy} onClick={onReopen}>
        Back to Preparing
      </Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => onDecision('denied')}>
        Denied…
      </Button>
      <Button size="sm" disabled={busy} onClick={() => onDecision('accepted')}>
        Accepted…
      </Button>
    </div>
  );
}

/** An open application's strip: the completion its state follows, and Confirm submitted. */
function OpenStrip({ lifecycle, busy, dirty, onSubmit }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      {lifecycle.completion && <CompletionBar completion={lifecycle.completion} />}
      <div className="space-y-1 text-right">
        <Button
          size="sm"
          disabled={busy || dirty}
          aria-describedby={dirty ? 'state-submit-hint' : undefined}
          onClick={onSubmit}
        >
          Confirm submitted
        </Button>
        {dirty && (
          <p id="state-submit-hint" className="mb-0 text-xs text-muted-foreground">
            Save your changes first.
          </p>
        )}
      </div>
    </div>
  );
}

/** What each confirmation says before it is done, and what it sends. */
const confirmations = (name) => ({
  submit: {
    title: `Confirm ${name} was submitted?`,
    description:
      'The application is frozen as it stands, with the time of this confirmation. After that only its state can change: back to Preparing, or on to Accepted or Denied.',
    confirmLabel: 'Confirm submitted',
    body: { status: 'submitted' },
  },
  reopen: {
    title: 'Set it back to Preparing?',
    description:
      'The application is unfrozen and can be changed again. Its state then follows the completion percentage.',
    confirmLabel: 'Back to Preparing',
    body: { status: 'preparing' },
  },
  new: {
    title: `Start a new application for ${name}?`,
    description: NEW_APPLICATION_WORDS,
    confirmLabel: 'Start a new application',
    body: { newCycle: true },
  },
});

/**
 * The state strip under an application's heading. `onSave(body)` saves and
 * answers whether it was saved; `dirty` says typed changes are waiting, which
 * are saved before the application is confirmed as submitted, so nothing
 * typed is frozen out.
 */
export default function StateControls({ application, program, busy, dirty, onSave }) {
  const [decision, setDecision] = useState(null);
  const [confirm, setConfirm] = useState(null); // 'submit' | 'reopen' | 'new'
  if (!hasLifecycle(application)) {
    return (
      <p className="mb-0 text-xs text-muted-foreground" role="status" data-testid="state-waiting">
        The state can be changed here once the server is updated.
      </p>
    );
  }
  const { lifecycle } = application;
  const name = program?.name || application.title;
  const asked = confirmations(name)[confirm] || null;
  const send = async (body) => {
    const ok = await onSave(body);
    if (ok) {
      setDecision(null);
      setConfirm(null);
    }
    return ok;
  };

  return (
    <div className="space-y-2" data-testid="state-controls">
      {isProfile(application) && (
        <ProfileStrip
          lifecycle={lifecycle}
          busy={busy}
          dirty={dirty}
          onStartNew={() => setConfirm('new')}
        />
      )}
      {isFrozen(application) && (
        <FrozenStrip
          lifecycle={lifecycle}
          busy={busy}
          onReopen={() => setConfirm('reopen')}
          onDecision={setDecision}
        />
      )}
      {allowedTransitions(application).includes('submitted') && (
        <OpenStrip
          lifecycle={lifecycle}
          busy={busy}
          dirty={dirty}
          onSubmit={() => setConfirm('submit')}
        />
      )}
      {decision && (
        <DecisionDialog
          decision={decision}
          application={application}
          programName={name}
          busy={busy}
          onCancel={() => setDecision(null)}
          onConfirm={send}
        />
      )}
      <ConfirmModal
        open={Boolean(asked)}
        title={asked?.title || ''}
        description={asked?.description || ''}
        confirmLabel={asked?.confirmLabel || 'Confirm'}
        destructive={false}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => send(asked.body)}
      />
    </div>
  );
}

const count = (list) => (Array.isArray(list) ? list.length : 0);

/** The finished applications filed in this record, newest first: what each was, its dates, and what it held. */
export function PastCycles({ cycles }) {
  const list = [...(cycles || [])].reverse();
  return (
    <section aria-labelledby="workspace-past">
      <h3 id="workspace-past" className="mb-2 text-sm font-semibold">
        Past applications
      </h3>
      {list.length === 0 && (
        <p className="mb-0 text-sm text-muted-foreground">
          None yet. When a new application starts in this record, the finished one is filed here.
        </p>
      )}
      <ol className="space-y-3">
        {list.map((cycle) => (
          <li key={cycle.closedAt} className="rounded-md border border-border p-3 text-sm">
            <p className="mb-1 font-medium">
              {ambassadorStatusInfo(cycle.state).label}
              <span className="font-normal text-muted-foreground">
                {' '}
                · filed {cycle.closedAt?.slice(0, 10)}
              </span>
            </p>
            <p className="mb-1 text-xs text-muted-foreground">
              {[
                cycle.submittedAt ? `submitted ${cycle.submittedAt.slice(0, 10)}` : null,
                cycle.decisionDate ? `decided ${cycle.decisionDate}` : null,
                cycle.startDate ? `started ${cycle.startDate}` : null,
                cycle.expirationDate ? `ended ${cycle.expirationDate}` : null,
                cycle.renewalDate ? `renewal ${cycle.renewalDate}` : null,
              ]
                .filter(Boolean)
                .join(' · ') || 'No dates recorded'}
            </p>
            <p className="mb-0 text-xs text-muted-foreground">
              {count(cycle.responses)} answers · {count(cycle.evidenceIds)} evidence items ·{' '}
              {count(cycle.files)} documents · {count(cycle.links)} links
            </p>
            {count(cycle.files) > 0 && (
              <ul className="mt-1 list-disc pl-5 text-xs">
                {cycle.files.map((file, index) => (
                  <li key={`${file.name || file.url || 'file'}-${index}`}>
                    {file.name || file.url}
                  </li>
                ))}
              </ul>
            )}
            {cycle.notes && <p className="mb-0 mt-1 whitespace-pre-wrap text-xs">{cycle.notes}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}
