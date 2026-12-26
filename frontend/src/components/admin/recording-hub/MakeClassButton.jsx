/**
 * "Make an audio class" on a recording (ADR 0055): the server writes a
 * dialogue that teaches what the recording covers, reads it aloud, and saves
 * it as a DRAFT lesson in the Audio Library's book for the chosen exam. It is
 * published only by an approval there.
 *
 * It takes minutes, so it is a job. The dialog can be closed once the job is
 * accepted; the button then shows that a class is being made, and opening it
 * again shows how it went. Leaving the page stops the watching, not the job.
 *
 * One recording has one class in a book, so a second press finds the first
 * one and spends nothing; "Make it again" then replaces a draft.
 *
 * Against a server from before ADR 0055 the dialog says the server update is
 * needed, and nothing else on the card changes.
 */
import React, { useEffect, useId, useRef, useState } from 'react';
import { GraduationCap, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import AdminField from '@/components/admin/shared/AdminField';
import AdminLink from '@/components/admin/shared/AdminLink';
import LinkedSentence from '@/components/admin/shared/LinkedSentence';
import PickNote from '@/components/admin/shared/PickNote';
import PickRecordButton, { PickRow } from '@/components/admin/shared/PickRecordButton';
import { GENERATE_PLATFORMS, makeClassFromRecording } from '@/lib/listenAndLearn';
import { episodeReviewHref } from '@/lib/itemLinks';
import {
  EMPTY_CLASS_FORM,
  MAX_CLASS_TITLE,
  NOTHING_WROTE,
  classFormAfterPick,
  classOutcome,
  classProblem,
  classRequest,
  LEARN_PAGE,
} from './classForm';

const EXAM_FIELDS = Object.freeze(['examCode']);

const PROGRESS = Object.freeze({
  sending: 'Sending the request…',
  queued: 'Waiting to start. You can close this; the class is made either way.',
  running: 'Writing and reading the class. This takes a few minutes; you can close this.',
});

/** One request and its job: where it is, how it ended, and the press that starts it. */
function useClassRun(recording) {
  const [run, setRun] = useState({ step: 'idle' });
  const controller = useRef(null);
  useEffect(() => () => controller.current?.abort(), []);

  const start = async (form, options) => {
    const watching = new AbortController();
    controller.current = watching;
    const say = (next) => {
      if (!watching.signal.aborted) setRun(next);
    };
    setRun({ step: 'sending' });
    try {
      const request = classRequest(form, recording, options);
      const answer = await makeClassFromRecording(request, {
        signal: watching.signal,
        onAccepted: () => say({ step: 'queued' }),
        onUpdate: (job) => say({ step: job.status === 'running' ? 'running' : 'queued' }),
      });
      const outcome = classOutcome(answer);
      const href = outcome.areaSlug
        ? episodeReviewHref({ ...request, id: outcome.areaSlug })
        : null;
      say({ step: 'ended', ...outcome, href });
    } catch (error) {
      say({ step: 'ended', state: 'failed', words: classProblem(error) });
    }
  };
  // An answer is about the form it was sent with; a changed form drops it, so
  // "Make it again" can never act on another exam's class.
  const forget = () => setRun((was) => (was.step === 'ended' ? { step: 'idle' } : was));
  return { run, start, forget, busy: Object.hasOwn(PROGRESS, run.step) };
}

/** How it went, with the link to the lesson when there is one. */
function RunResult({ run }) {
  if (run.step !== 'ended') return null;
  const failed = run.state === 'failed';
  return (
    <p
      role={failed ? 'alert' : 'status'}
      className={`last:mb-0 text-sm ${failed ? 'text-destructive' : ''}`}
    >
      <LinkedSentence>{run.words}</LinkedSentence>{' '}
      {run.href ? (
        <AdminLink to={run.href} className="text-primary underline underline-offset-4">
          Open the class
        </AdminLink>
      ) : null}
    </p>
  );
}

function ClassFields({ id, form, note, disabled, onOwn, onPick }) {
  const noteId = `${id}-note`;
  return (
    <div className="space-y-3">
      <AdminField id={`${id}-platform`} label="Platform">
        <select
          id={`${id}-platform`}
          className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
          value={form.platform}
          onChange={(event) => onOwn('platform', event.target.value)}
          disabled={disabled}
        >
          {GENERATE_PLATFORMS.map((platform) => (
            <option key={platform} value={platform}>
              {platform}
            </option>
          ))}
        </select>
      </AdminField>
      <div>
        <AdminField id={`${id}-exam`} label="Exam code">
          {() => (
            <PickRow
              action={
                <PickRecordButton
                  source="certifications"
                  label="Pick a certification"
                  description="Press one to fill the exam code and platform from it. What you have typed is kept."
                  describedBy={noteId}
                  fields={EXAM_FIELDS}
                  detailField="examCode"
                  onPick={onPick}
                  disabled={disabled}
                />
              }
            >
              <Input
                id={`${id}-exam`}
                value={form.examCode}
                onChange={(event) => onOwn('examCode', event.target.value)}
                placeholder="AZ-104"
                aria-describedby={noteId}
                disabled={disabled}
                required
              />
            </PickRow>
          )}
        </AdminField>
        <PickNote id={noteId} className="mt-1 empty:mt-0">
          {note}
        </PickNote>
      </div>
      <AdminField
        id={`${id}-title`}
        label="Class title (optional)"
        hint="Listeners see it. Left empty, the writer makes one; the recording’s own title is never used."
      >
        <Input
          id={`${id}-title`}
          value={form.title}
          maxLength={MAX_CLASS_TITLE}
          onChange={(event) => onOwn('title', event.target.value)}
          disabled={disabled}
        />
      </AdminField>
    </div>
  );
}

/**
 * @param {object} props
 * @param {string} props.label the recording's name, for the button's spoken name
 * @param {{ recordingId: string } | { storedRecordingId: string }} props.recording which recording, as the server takes it
 */
export default function MakeClassButton({ label, recording }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_CLASS_FORM);
  const [picked, setPicked] = useState({ wrote: NOTHING_WROTE, note: '' });
  const { run, start, forget, busy } = useClassRun(recording);
  const sending = run.step === 'sending';
  const remake = run.step === 'ended' && run.state === 'exists' && run.canRemake;

  const own = (name, value) => {
    forget();
    setForm((was) => ({ ...was, [name]: value }));
    setPicked((was) => ({ ...was, wrote: { ...was.wrote, [name]: '' } }));
  };
  const onPick = (row) => {
    forget();
    const next = classFormAfterPick(form, picked.wrote, row);
    setForm(next.form);
    setPicked({ wrote: next.wrote, note: next.note });
  };
  const submit = (event) => {
    event.preventDefault();
    if (!busy && form.examCode.trim()) start(form);
  };

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        className="h-7 text-xs px-2"
        onClick={() => setOpen(true)}
        aria-label={`${busy ? 'Making the class' : 'Make an audio class'}: ${label}`}
      >
        {busy ? (
          <Loader2 className="mr-1 h-3 w-3 animate-spin" aria-hidden="true" />
        ) : (
          <GraduationCap className="mr-1 h-3 w-3" aria-hidden="true" />
        )}
        {busy ? 'Making the class' : 'Make an audio class'}
      </Button>
      {/* Held open only while the request itself is out, not for the whole job. */}
      <Dialog open={open} onOpenChange={(next) => !sending && setOpen(next)}>
        <DialogContent className="max-h-[90vh] w-[calc(100%-2rem)] overflow-y-auto sm:max-w-md">
          <form onSubmit={submit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Make an audio class</DialogTitle>
              <DialogDescription className="break-words">
                From &ldquo;{label}&rdquo;. It becomes a draft lesson on {LEARN_PAGE} for the exam
                you choose, read in the voices chosen for Learning. Nobody who spoke is named or
                quoted, and nothing is public until you approve it. Each time you make it uses
                Claude and ElevenLabs credits.
              </DialogDescription>
            </DialogHeader>
            <ClassFields
              id={id}
              form={form}
              note={picked.note}
              disabled={busy}
              onOwn={own}
              onPick={onPick}
            />
            <p className="last:mb-0 text-xs text-muted-foreground empty:hidden" role="status">
              {PROGRESS[run.step] || ''}
            </p>
            <RunResult run={run} />
            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setOpen(false)}
                disabled={sending}
              >
                Close
              </Button>
              {remake ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => start(form, { again: true })}
                >
                  Make it again
                </Button>
              ) : null}
              <Button type="submit" disabled={busy || !form.examCode.trim()}>
                Make the class
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
