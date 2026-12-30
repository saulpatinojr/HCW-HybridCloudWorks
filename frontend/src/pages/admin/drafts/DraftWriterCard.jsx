/**
 * The AI writer under an open draft (ADR 0053): write from a web link while
 * the draft is empty, suggest a better version once it has text, compare and
 * accept, go back, and choose references.
 *
 * Works against an older server: a draft it answers has no `draftWriter`, and
 * a press on a route it does not have is answered in this card.
 */
import React, { useId, useState } from 'react';
import { Loader2, Sparkles, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import CardHeading from '@/components/admin/shared/CardHeading';
import LinkedSentence from '@/components/admin/shared/LinkedSentence';
import CompareDialog, { IssueList } from './CompareDialog';
import ReferencePicker from './ReferencePicker';
import StoryFields from './StoryFields';
import { WORKING_WORDS, filledAnswers, webLink } from './writerModel';
import ModelIndicator from '@/components/admin/shared/ModelIndicator';

/** Takes the focus when the button that had it goes away (DraftsPage WriterNews). */
export const WRITER_CARD_ID = 'draft-writer-card';

const SAVE_FIRST = 'Save your changes first.';

function About() {
  return (
    <>
      <p>
        Writes an article from a web page, or suggests a better version of this one, in the voice of
        the writing guide and your Voice &amp; profile settings.
      </p>
      <p className="mb-0">
        It never replaces your text by itself. A suggestion waits here until you use it, and the
        version it replaces is kept.
      </p>
    </>
  );
}

/** "Write from this link" for an empty draft, "Suggest a better version" for one with text. */
function RequestForm({ draft, story, dirty, busy, onStory, onRun }) {
  const empty = !String(draft.fields?.body || '').trim();
  // A story the server does not have yet opens by itself: a request was refused, or it is half typed.
  const [open, setOpen] = useState(story.sent === false);
  // The button names the line that says why it is switched off, while that
  // line is drawn.
  const saveFirstId = `${useId()}-hint`;
  const link = webLink(story.url);
  const words = { answers: filledAnswers(story.answers), noteIds: story.noteIds };

  const start = () => {
    if (!empty) {
      onRun({ mode: 'improve', ...words });
      return;
    }
    // A title this page made up is still the writer's to replace.
    const madeUp = Boolean(story.madeUpTitle) && draft.fields.title === story.madeUpTitle;
    onRun({ mode: 'write', url: link, ...words, replaceTitle: madeUp });
  };
  const cancel = () => {
    onStory(null);
    setOpen(false);
  };

  if (!open) {
    return (
      <Button type="button" onClick={() => setOpen(true)} className="gap-1">
        <Sparkles className="h-4 w-4" />
        {empty ? 'Write from a link' : 'Improve this draft'}
      </Button>
    );
  }
  return (
    <div className="space-y-3">
      {empty && (
        <div className="space-y-1">
          <Label htmlFor="draft-writer-link">Web link</Label>
          <Input
            id="draft-writer-link"
            type="url"
            placeholder="https://"
            value={story.url}
            onChange={(event) => onStory({ ...story, url: event.target.value })}
          />
        </div>
      )}
      <StoryFields story={story} onStory={onStory} />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          onClick={start}
          disabled={dirty || busy || (empty && !link)}
          aria-describedby={dirty ? saveFirstId : undefined}
          className="gap-1"
        >
          <Sparkles className="h-4 w-4" />
          {empty ? 'Write the draft' : 'Suggest a better version'}
        </Button>
        <Button type="button" variant="outline" onClick={cancel}>
          Cancel
        </Button>
        {dirty && (
          <span id={saveFirstId} className="text-sm text-muted-foreground">
            {SAVE_FIRST}
          </span>
        )}
      </div>
      <ModelIndicator task="draftWriter" />
    </div>
  );
}

function Suggestion({ draft, suggestion, dirty, busy, onAction }) {
  const [open, setOpen] = useState(false);
  const act = (action) => () => {
    setOpen(false);
    onAction(action);
  };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border p-3">
      <p className="mb-0 min-w-0 flex-1 text-sm">
        A suggested version is ready. Your draft has not changed.
        {dirty ? ` ${SAVE_FIRST}` : ''}
      </p>
      <Button type="button" onClick={() => setOpen(true)} disabled={busy || dirty}>
        Compare versions
      </Button>
      <CompareDialog
        open={open}
        onClose={() => setOpen(false)}
        current={draft.fields}
        suggestion={suggestion}
        busy={busy}
        onAccept={act('accept')}
        onDismiss={act('dismiss')}
      />
    </div>
  );
}

/** A run this page did not start (another tab, or before a reload). */
function RunningElsewhere({ onRefresh }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="mb-0 text-sm">The writer is working on this draft.</p>
      <Button type="button" size="sm" variant="outline" onClick={onRefresh}>
        Check again
      </Button>
    </div>
  );
}

/** What is running. The page announces the start and the end (DraftsPage WriterNews). */
function Working({ running }) {
  return (
    <p className="mb-0 flex items-center gap-2 text-sm">
      <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
      {WORKING_WORDS[running]} The draft is locked until it finishes. You can open another one
      meanwhile.
    </p>
  );
}

/** What the last run left, and what can be asked for next. Shown while nothing runs. */
function Idle({ draft, record, story, hasText, dirty, busy, problem, onStory, onRun, onAction }) {
  return (
    <>
      {problem && (
        <p role="alert" className="mb-0 text-sm text-destructive">
          <LinkedSentence>{problem}</LinkedSentence>
        </p>
      )}
      {record.suggestion && (
        <Suggestion
          draft={draft}
          suggestion={record.suggestion}
          dirty={dirty}
          busy={busy}
          onAction={onAction}
        />
      )}
      <IssueList issues={record.issues} />
      <RequestForm
        key={hasText ? 'improve' : 'write'}
        draft={draft}
        story={story}
        dirty={dirty}
        busy={busy}
        onStory={onStory}
        onRun={onRun}
      />
      {record.previous && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="gap-1"
          disabled={busy || dirty}
          onClick={() => onAction('restore')}
        >
          <Undo2 className="h-4 w-4" /> Go back to the earlier version
        </Button>
      )}
    </>
  );
}

/**
 * @param {{
 *   draft: object, body: string, dirty: boolean, busy: boolean,
 *   running: string|null,   the mode this page is running on this draft
 *   error: string|null,
 *   story: object,          what is typed for the writer, kept by the page
 *   onStory: (story: object|null) => void,
 *   pasted: string, onPasted: (text: string) => void,   links for the reference search
 *   onRun: (request: object) => void,
 *   onAction: (action: 'accept'|'dismiss'|'restore') => void,
 *   onBody: (body: string) => void,
 *   onRefresh: () => void,
 * }} props
 */
export default function DraftWriterCard(props) {
  const { draft, body, dirty, busy, running, error, story } = props;
  const { onStory, onRun, onAction, onBody, onRefresh, pasted, onPasted } = props;
  const record = draft.draftWriter || {};
  const elsewhere = !running && record.status === 'running';
  const idle = !running && !elsewhere;
  const hasText = Boolean(String(draft.fields?.body || '').trim());

  return (
    <Card id={WRITER_CARD_ID} tabIndex={-1} aria-label="AI writer" role="group">
      <CardHeading icon={Sparkles} title="AI writer" titleClassName="text-base">
        <About />
      </CardHeading>
      <CardContent className="space-y-4">
        {running && <Working running={running} />}
        {elsewhere && <RunningElsewhere onRefresh={onRefresh} />}
        {idle && (
          <Idle
            draft={draft}
            record={record}
            story={story}
            hasText={hasText}
            dirty={dirty}
            busy={busy}
            problem={error || (record.status === 'failed' ? record.error : null)}
            onStory={onStory}
            onRun={onRun}
            onAction={onAction}
          />
        )}
        {hasText && (
          <ReferencePicker
            references={record.references || []}
            note={record.referencesNote || null}
            body={body}
            working={running === 'references'}
            blocked={dirty ? SAVE_FIRST : ''}
            locked={!idle || busy}
            pasted={pasted}
            onPasted={onPasted}
            onFind={(links) => onRun({ mode: 'references', links })}
            onBody={onBody}
          />
        )}
      </CardContent>
    </Card>
  );
}
