/**
 * Review and publishing for one interview (ADR 0040, D5, D9 and D10): its
 * status, the next move (Send to review, Approve, Publish, Unpublish), the
 * live address once published, and Delete recording. Publishing,
 * unpublishing and deleting the recording are publisher actions; the
 * buttons say so to an editor instead of failing (components/admin/RoleGate).
 */
import React, { useId, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import RoleGate from '@/components/admin/RoleGate';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { STATUS_LABELS, isInFlight, livePagePath } from './interviewModel';
import { statusActions } from './interviewQa';

/** What the question mark beside "The recording" says while one is stored. */
const RECORDING_KEPT =
  'The recording is kept privately for the site’s records and is never published.';

/**
 * Delete recording, for publishers. Held while a job is working, because the
 * transcription reads the recording and deleting it mid-read loses the run.
 */
function DeleteRecordingButton({ busy, working, onClick }) {
  const waitId = useId();
  // The line is outside the gate: the gate treats everything inside it as a
  // control to switch off, and this is a sentence. The button names it while
  // it is drawn, so a screen reader reads why the button is held.
  return (
    <>
      <RoleGate minRole="publisher">
        <Button
          size="sm"
          variant="destructive"
          disabled={Boolean(busy) || working}
          onClick={onClick}
          aria-describedby={working ? waitId : undefined}
        >
          Delete recording
        </Button>
      </RoleGate>
      {working && (
        <p id={waitId} className="mb-0 text-sm text-muted-foreground">
          The recording can be deleted once the step working on it has finished.
        </p>
      )}
    </>
  );
}

/**
 * The recording's part of the panel. What the recording is kept for is
 * behind the question mark beside its heading, drawn only while a recording
 * is stored. Two things stay on the page beside the button: that the
 * recording is deleted without anyone acting, and what Delete recording
 * does.
 */
function RecordingSection({ stored, busy, working, onAskDelete }) {
  if (!stored) {
    return (
      <div className="space-y-2 border-t pt-4">
        <SectionHeading title="The recording" />
        <p className="last:mb-0 text-sm text-muted-foreground">
          No recording is stored for this interview.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-2 border-t pt-4">
      <SectionHeading title="The recording">{RECORDING_KEPT}</SectionHeading>
      <p className="last:mb-0 text-sm text-muted-foreground">
        Deleted automatically after the retention period. Deleting it now keeps the transcript.
      </p>
      <DeleteRecordingButton busy={busy} working={working} onClick={onAskDelete} />
    </div>
  );
}

/**
 * @param {object} props
 * @param {object} props.doc
 * @param {string} props.busy
 * @param {(newStatus: string, label: string) => void} props.onTransition
 * @param {() => void} props.onPublish
 * @param {() => void} props.onUnpublish
 * @param {() => void} props.onDeleteAudio
 * @param {boolean} [props.blocked] - true while the page has unsaved edits
 */
export default function StatusPanel({
  doc,
  busy,
  onTransition,
  onPublish,
  onUnpublish,
  onDeleteAudio,
  blocked = false,
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const status = doc?.contentStatus || 'draft';
  const live = doc?.Live === true;
  const hasQa = Array.isArray(doc?.qa) && doc.qa.length > 0;
  const actions = statusActions(status, { live, hasQa });
  const path = livePagePath(doc?.curatedSubpagePath);

  const runAction = (action) => {
    if (action.id === 'publish') return onPublish();
    if (action.id === 'unpublish') return onUnpublish();
    return onTransition(action.to, action.to === 'approved' ? 'Approved' : 'Sent to review');
  };

  return (
    <Card role="region" aria-labelledby="interview-status" className="space-y-4 p-4 md:p-6">
      <SectionHeading
        as="h2"
        id="interview-status"
        className="text-base"
        title="Review and publish"
      />
      <p className="last:mb-0 text-sm">
        Status: <strong data-testid="interview-status">{STATUS_LABELS[status] || status}</strong>
        {live ? ' (on the site)' : ''}
      </p>
      {live && path && (
        <p className="last:mb-0 text-sm">
          <a
            href={path}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 underline"
          >
            Open the live page (new tab) <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </a>
        </p>
      )}
      {!hasQa && !live && (
        <p className="last:mb-0 text-sm text-muted-foreground">
          The interview can go to review once it has questions and answers.
        </p>
      )}
      {blocked && actions.length > 0 && (
        <p className="last:mb-0 text-sm text-muted-foreground">
          Save or undo your changes first, so what is reviewed is what you see.
        </p>
      )}
      {/* Hidden while there is no move to offer, so it leaves no gap. */}
      <div className="flex flex-wrap gap-2 empty:hidden">
        {actions.map((action) => (
          <RoleGate key={action.id} minRole={action.minRole}>
            <Button
              size="sm"
              variant={action.id === 'unpublish' ? 'outline' : 'default'}
              disabled={Boolean(busy) || blocked}
              onClick={() => runAction(action)}
            >
              {busy === action.id || busy === action.to ? `${action.label}…` : action.label}
            </Button>
          </RoleGate>
        ))}
      </div>
      <RecordingSection
        stored={Boolean(doc?.provenance?.audio?.path)}
        busy={busy}
        working={isInFlight(doc)}
        onAskDelete={() => setConfirmDelete(true)}
      />
      <ConfirmModal
        open={confirmDelete}
        title="Delete the recording?"
        description="The recording is deleted from storage now. The transcript and the questions and answers stay. Storage can keep a recoverable copy for a short while (see the add-an-interview runbook), after which it is gone for good."
        confirmLabel="Delete recording"
        destructive
        onConfirm={() => {
          setConfirmDelete(false);
          onDeleteAudio();
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </Card>
  );
}
