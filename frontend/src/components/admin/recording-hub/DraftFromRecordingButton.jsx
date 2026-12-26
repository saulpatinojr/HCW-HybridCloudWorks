/**
 * "Draft with AI": the AI writes a first draft from a stored recording's
 * transcript (#180), and the draft lands in the Pipeline like any other
 * (#1951 phase 4). It replaces the old "Route to ContentForge Pipeline" box,
 * which was a full-screen overlay pretending to be a button rather than a
 * dialog, and which marked the recording `routed` itself.
 *
 * The server reads the transcript from the stored recording, so none is sent
 * from here, and it writes the draft's `originRef` (the recording it came
 * from) in the same create. So the draft shows the "sent from" chip in the
 * Pipeline and appears in this recording's "In the pipeline" list, read
 * from the content records; nothing is written back to the recording.
 *
 * NEEDS THE SERVER HALF DEPLOYED (#1951 phase 4, the `recordings-handoff`
 * branch) for the link: against an older server the draft is still made, and
 * that server marks the recording `routed` itself, but the draft carries no
 * `originRef`, so it does not appear in the list below.
 *
 * One draft per press: the submit button is switched off while the request
 * is out, and the dialog cannot be closed until the answer is in.
 */
import React, { useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from '@/components/ui/use-toast';
import { postJSON } from '@/lib/api';
import { SHORTENED_NOTE } from '@/lib/shortenedNote';

/** The content types the server's drafter knows (draft-from-recording.js RECORDING_CONTENT_TYPES). */
export const AI_CONTENT_TYPES = Object.freeze([
  { value: 'blog_post', label: 'Blog post' },
  { value: 'technical_guide', label: 'Technical guide' },
  { value: 'linkedin_post', label: 'LinkedIn post' },
  { value: 'podcast_notes', label: 'Podcast show notes' },
  { value: 'meeting_summary', label: 'Meeting summary' },
]);

/** The Editor with one item open (App.jsx: /admin/editor/:blogId). */
export const editorPath = (id) => `/admin/editor/${encodeURIComponent(id)}`;

/**
 * Ask the server for an AI draft from one stored recording. Resolves to the
 * new content id and whether the transcript was too long to read whole, or throws with the server's own sentence.
 *
 * No `provider`: the AI router's configured order decides (ADR 0033 §4).
 */
export async function draftFromRecording({ recordingId, contentType }) {
  const result = await postJSON('createContentFromRecording', { recordingId, contentType });
  const id = result?.contentId;
  if (!id) throw new Error(result?.error || 'The draft was not created.');
  return { id, shortened: result.shortened === true };
}

/**
 * @param {{ recording: { id: string, title?: string }, recordLabel: string }} props
 */
export default function DraftFromRecordingButton({ recording, recordLabel }) {
  const navigate = useNavigate();
  const selectId = useId();
  const [open, setOpen] = useState(false);
  const [contentType, setContentType] = useState(AI_CONTENT_TYPES[0].value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const { id, shortened } = await draftFromRecording({
        recordingId: recording.id,
        contentType,
      });
      setOpen(false);
      // Said in a toast, because the Editor opens at once.
      if (shortened) toast({ title: 'Draft created', description: SHORTENED_NOTE });
      navigate(editorPath(id));
    } catch (err) {
      setError(err?.message || 'The draft was not created.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setError('');
          setOpen(true);
        }}
        aria-label={`Draft with AI from ${recordLabel}`}
      >
        <Sparkles className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
        Draft with AI
      </Button>
      <Dialog open={open} onOpenChange={(next) => !busy && setOpen(next)}>
        <DialogContent className="w-[calc(100%-2rem)] sm:max-w-md">
          <form onSubmit={submit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Draft with AI from {recordLabel}</DialogTitle>
              <DialogDescription>
                The AI Engine writes a new draft from this recording&apos;s transcript, marked as
                started from the recording. It opens in the Editor, and goes through the Pipeline as
                usual: review, schedule, publish.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1">
              <Label htmlFor={selectId}>Content type</Label>
              <select
                id={selectId}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={contentType}
                onChange={(event) => setContentType(event.target.value)}
                disabled={busy}
              >
                {AI_CONTENT_TYPES.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
            </div>
            {/* Always present, so a screen reader announces the text when it
                appears rather than missing a region inserted with it. */}
            <p className="text-xs text-muted-foreground" role="status">
              {busy ? 'Writing the draft; this can take up to a minute.' : ''}
            </p>
            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                Create draft
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
