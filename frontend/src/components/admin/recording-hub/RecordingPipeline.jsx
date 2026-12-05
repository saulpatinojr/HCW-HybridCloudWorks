/**
 * A stored recording's pieces in the Pipeline (#1951 phase 4): articles,
 * notes or posts written from the recording, started here and worked in the
 * Pipeline like any other draft. The Recording Hub keeps no draft of its own
 * and no copy of a piece's stage: this is the shared box
 * (components/admin/shared/pipeline) with the recording's reference, plus
 * "Draft with AI", which lands in the same list.
 *
 * NEEDS THE SERVER HALF DEPLOYED (the `recordings-handoff` branch, which puts
 * the Recording Hub in the server's ORIGIN_PAGES). Against an older server
 * the box still draws: the list says it could not read the pipeline, and
 * "Draft a piece" shows the server's refusal in its dialog; the rest of the
 * Page works as before.
 */
import React from 'react';
import { Link } from 'react-router';
import RecordPipeline from '@/components/admin/shared/pipeline/RecordPipeline';
import DraftFromRecordingButton, { editorPath } from './DraftFromRecordingButton';

/** The nav id this Page sends work under (functions/src/lib/page-links/origin-pages.js). */
export const RECORDING_HUB_PAGE = 'recording-hub';

/** A stored recording's reference, as the hand-off sends it. */
export const recordingRef = (recording) => ({ page: RECORDING_HUB_PAGE, id: recording.id });

/** The name a recording goes by in the box: its title, else its id. Never its transcript. */
export const recordingLabel = (recording) =>
  String(recording?.title || '').trim() || String(recording?.id || '');

/**
 * The draft a recording was marked `routed` with, when the list does not
 * show it: one made before this list existed, or by Draft with AI against a
 * server without the server half, which marks the recording itself and
 * writes no `originRef`. Null when there is none, the list is still being
 * read, or the list already has that draft. Shown also when the list could
 * not be read, so the owner never loses the way to it.
 */
export function earlierDraftId(recording, pieces) {
  const id = typeof recording?.contentId === 'string' ? recording.contentId.trim() : '';
  if (!id || pieces?.loading) return null;
  // A soft-deleted piece is hidden by the list, so it does not count as shown.
  const shown = (pieces?.data || []).some((piece) => piece?.id === id && !piece.softDeletedAt);
  if (!pieces?.error && shown) return null;
  return id;
}

function EarlierDraft({ recording, pieces }) {
  const id = earlierDraftId(recording, pieces);
  if (!id) return null;
  return (
    <p className="mb-2 text-xs text-muted-foreground" data-testid="earlier-draft">
      Drafted before this list existed:{' '}
      <Link to={editorPath(id)} className="font-medium underline">
        Open in the Editor
      </Link>
    </p>
  );
}

/** Under a stored recording's card, once opened. */
export default function RecordingPipeline({ recording }) {
  if (!recording?.id) return null;
  const label = recordingLabel(recording);
  return (
    <RecordPipeline
      originRef={recordingRef(recording)}
      recordLabel={label}
      intro="Pieces written from this recording. Draft a piece starts a blank draft; Draft with AI writes a first draft from the transcript. Each is reviewed, scheduled and published in the Pipeline."
      emptyText="Nothing started from this recording yet."
      actions={<DraftFromRecordingButton recording={recording} recordLabel={label} />}
      renderNote={(pieces) => <EarlierDraft recording={recording} pieces={pieces} />}
    />
  );
}
