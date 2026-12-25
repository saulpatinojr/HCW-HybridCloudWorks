/**
 * The application workspace's panels (ADR 0033 §4), one component per
 * section so each is read on its own: the header with its actions, the
 * dates, the written responses, files and links, notes, and the history.
 * The form state and every write stay in ApplicationWorkspace.jsx.
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import { CardHeader, CardTitle } from '@/components/ui/card';
import { ArrowLeft, Download, FileText, Loader2, Save, Trash2 } from 'lucide-react';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { ambassadorStatusInfo } from './ambassadorModel';
import FileShelf from './FileShelf';
import { RESPONSE_MAX } from './applicationScan';
import GuidedResponses from './GuidedResponses';
import { LINK_SOURCES } from './linkRows';
import RecordLink from '@/components/admin/shared/RecordLink';
import { programHref } from '@/lib/itemLinks';
import { Field, LinkList, TextAreaField, TextField, whenText } from './Parts';
import OrganisationLogo from '@/components/admin/shared/OrganisationLogo';
import { deadlineNote } from './deadlineNote';

const DATE_FIELDS = [
  ['applicationDate', 'Application date'],
  ['submissionDeadline', 'Submission deadline'],
  ['decisionDate', 'Decision date'],
  ['startDate', 'Start date'],
  ['expirationDate', 'End date'],
  ['renewalDate', 'Renewal date'],
];

const PRIVATE = {
  id: 'private',
  label: 'Private',
  tone: 'muted',
  help: 'Never published; export is a file you keep.',
};

/** The name, the status badges, the dates line and the actions; `children` is the status change form. */
export function WorkspaceHeader({ application, program, today, busy, actions, children }) {
  const deadline = application.submissionDeadline
    ? ` · deadline ${whenText(application.submissionDeadline, today)}`
    : '';
  return (
    <CardHeader className="space-y-2">
      <div>
        <Button size="sm" variant="ghost" onClick={actions.onClose} className="-ml-2">
          <ArrowLeft className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> All applications
        </Button>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
            {/* The program's name opens its details on the Programs tab. */}
            {program ? (
              <RecordLink
                href={programHref(program.id)}
                title="Open the program’s details"
                onOpen={actions.onOpenProgram ? () => actions.onOpenProgram(program.id) : undefined}
              >
                {program.name}
              </RecordLink>
            ) : (
              application.title
            )}
            <StatusBadge status={ambassadorStatusInfo(application.status)} />
            {application.private !== false && <StatusBadge size="xs" status={PRIVATE} />}
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            {program && (
              <OrganisationLogo name={program.provider} size="sm" className="mr-2 align-middle" />
            )}
            {program?.provider} · started {application.createdAt?.slice(0, 10)}
            {deadline}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={actions.onPacket}>
            <FileText className="mr-1 h-3.5 w-3.5" /> Packet
          </Button>
          <Button size="sm" variant="outline" onClick={actions.onExport}>
            <Download className="mr-1 h-3.5 w-3.5" /> Export JSON
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="text-destructive"
            onClick={actions.onDelete}
            disabled={busy}
          >
            <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
          </Button>
        </div>
      </div>
      {children}
    </CardHeader>
  );
}

/**
 * The line under the Submission deadline box (deadlineNote.js): that the date
 * is the program's and moves with it, or what the program says when the box
 * holds another date. It is text only, because the box is described by it.
 */
function deadlineHint(note) {
  if (!note) return undefined;
  if (note.kind === 'follows') {
    return note.closes
      ? 'The program’s closing date. It moves with the program until you type your own; empty the box to go back to it.'
      : 'The program names no closing date yet. This fills in when it does, unless you type your own.';
  }
  return `The program closes on ${note.closes}.`;
}

/**
 * The button under that line when the box holds another date than the
 * program's: it puts the program's date in the box. It only fills the box;
 * Save stores it, like anything typed. The server does not take up a closing
 * date that is already past for an application that never held it, so an
 * empty box can stay empty beside one. It sits outside the hint, so its
 * label is not read out as part of the box's description.
 */
function UseProgramDateButton({ note, onUse }) {
  if (!note || note.kind === 'follows') return null;
  return (
    <Button type="button" size="sm" variant="outline" onClick={onUse}>
      Use the program’s date
    </Button>
  );
}

/** Title, the qualification period and every dated field. */
export function DatesSection({ form, set, setForm, application, program }) {
  const setPeriod = (key) => (value) =>
    setForm((f) => ({ ...f, qualificationPeriod: { ...f.qualificationPeriod, [key]: value } }));
  const note = deadlineNote(application, program, form.submissionDeadline);
  const hints = { submissionDeadline: deadlineHint(note) };
  const actions = {
    submissionDeadline: (
      <UseProgramDateButton
        note={note}
        onUse={() => {
          set('submissionDeadline')(note.closes);
          // The button goes once the box holds the date: keep the focus on the box.
          document.getElementById('application-submissionDeadline')?.focus();
        }}
      />
    ),
  };
  return (
    <section aria-labelledby="workspace-dates">
      <h3 id="workspace-dates" className="mb-2 text-sm font-semibold">
        Dates and decision
      </h3>
      <div className="grid gap-3 md:grid-cols-3">
        <TextField
          id="application-title"
          label="Title"
          value={form.title}
          onChange={set('title')}
          className="md:col-span-3"
        />
        <TextField
          id="application-period-start"
          label="Qualification period start"
          type="date"
          value={form.qualificationPeriod.start}
          onChange={setPeriod('start')}
        />
        <TextField
          id="application-period-end"
          label="Qualification period end"
          type="date"
          value={form.qualificationPeriod.end}
          onChange={setPeriod('end')}
        />
        <div />
        {DATE_FIELDS.map(([key, label]) => (
          <TextField
            key={key}
            id={`application-${key}`}
            label={label}
            type="date"
            value={form[key]}
            onChange={set(key)}
            hint={hints[key]}
            action={actions[key]}
          />
        ))}
      </div>
    </section>
  );
}

/**
 * The written responses. A program with official `applicationQuestions`
 * gets the guided form (GuidedResponses.jsx); any other keeps the free list,
 * one entry per question with a character count on each answer.
 */
export function ResponsesSection({ responses, onChange, program, evidence, title, needed }) {
  const questions = program?.applicationQuestions;
  if (Array.isArray(questions) && questions.length > 0) {
    return (
      <GuidedResponses
        questions={questions}
        responses={responses}
        onChange={onChange}
        evidence={evidence || []}
        title={title}
        needed={needed}
      />
    );
  }
  return <FreeResponses responses={responses} onChange={onChange} needed={needed} />;
}

function FreeResponses({ responses, onChange, needed = false }) {
  const update = (index, patch) =>
    onChange(responses.map((x, i) => (i === index ? { ...x, ...patch } : x)));
  return (
    <section aria-labelledby="workspace-responses" className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 id="workspace-responses" className="text-sm font-semibold">
          Responses
        </h3>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onChange([...responses, { questionId: '', text: '' }])}
        >
          Add response
        </Button>
      </div>
      {responses.length === 0 && (
        <p className="text-sm text-muted-foreground">
          One entry per question the program asks; the character count keeps each inside its limit.
        </p>
      )}
      {responses.map((r, index) => (
        <div key={index} className="space-y-2 rounded-md border border-border p-3">
          <div className="flex items-end gap-2">
            <TextField
              id={`response-${index}-question`}
              label="Question"
              value={r.questionId}
              onChange={(v) => update(index, { questionId: v })}
              className="flex-1"
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-destructive"
              aria-label={`Remove response ${index + 1}`}
              onClick={() => onChange(responses.filter((_, i) => i !== index))}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
          <TextAreaField
            id={`response-${index}-text`}
            label="Answer"
            rows={5}
            maxLength={RESPONSE_MAX}
            value={r.text}
            needed={needed && Boolean(r.questionId.trim())}
            onChange={(v) => update(index, { text: v })}
          />
        </div>
      ))}
    </section>
  );
}

/**
 * The papers of this application, grouped by what they are (FileShelf.jsx),
 * with the links and the badge under them. A link
 * can be picked from the talks, certifications and published pieces the
 * portal holds (LinkList's Pick button); `technology` is the program's
 * technologies, and that picker's filter starts on the first of them that
 * the chosen source names.
 */
export function FilesSection({ application, files, scan, form, set, busy, technology }) {
  return (
    <section aria-labelledby="workspace-files" className="space-y-4">
      <div>
        <h3 id="workspace-files" className="text-sm font-semibold">
          Documents
        </h3>
        <p className="mb-0 text-xs text-muted-foreground">
          Agreements, certificates, invoices, pictures and anything else worth keeping. New files
          are stored in the Doc Vault. Removing one here leaves it there.
          {scan?.available &&
            ' A document added here is read, and what it says fills the written answers that are still empty. Nothing is saved until you press Save details.'}
        </p>
      </div>
      <FileShelf
        files={application.files || []}
        shelf={files}
        busy={busy}
        scan={scan}
        onType={files.setType}
        onRemove={files.removeFile}
        empty="No documents yet. Choose one from the vault, or upload it here."
      />
      <LinkList
        idPrefix="application-link"
        title="Links"
        hint="Portfolios, the submitted form, a page to come back to."
        rows={form.links}
        onChange={set('links')}
        pickSources={LINK_SOURCES}
        pickTechnology={technology}
      />
      <TextField
        id="application-badge"
        label="Badge image URL"
        type="url"
        placeholder="https://..."
        value={form.badgeImageUrl}
        onChange={set('badgeImageUrl')}
        hint="Once awarded."
      />
    </section>
  );
}

/** Notes, the program's feedback and the visibility flag. */
export function NotesSection({ form, set }) {
  return (
    <section aria-labelledby="workspace-notes" className="grid gap-3 md:grid-cols-2">
      <h3 id="workspace-notes" className="sr-only">
        Notes
      </h3>
      <TextAreaField
        id="application-notes"
        label="Notes"
        rows={5}
        value={form.notes}
        onChange={set('notes')}
      />
      <TextAreaField
        id="application-feedback"
        label="Reviewer feedback"
        rows={5}
        value={form.reviewerFeedback}
        onChange={set('reviewerFeedback')}
        hint="What the program said back."
      />
      <Field id="application-private" label="Visibility" className="md:col-span-2">
        <label className="flex items-center gap-2 text-sm">
          <input
            id="application-private"
            type="checkbox"
            checked={form.private}
            onChange={(e) => set('private')(e.target.checked)}
          />
          Private (never published; the only output is the packet and the export)
        </label>
      </Field>
    </section>
  );
}

/** Asked when a field typed in here was saved elsewhere since: nothing is saved over unasked. */
function ClashNotice({ fields, onSettle }) {
  return (
    <div role="alert" className="w-full space-y-2 text-sm text-warn">
      <p className="mb-0">
        Changed somewhere else since you started typing: {fields.join(', ')}. Which should stay?
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => onSettle(true)}>
          Keep what I typed
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => onSettle(false)}>
          Use the saved version
        </Button>
      </div>
    </div>
  );
}

/**
 * Save, Discard and the unsaved-changes note, kept in view while a section
 * scrolls; and the question to answer first when a field was changed elsewhere.
 */
export function SaveRow({ busy, dirty, clashing, onSettle, onDiscard }) {
  const asking = clashing.length > 0;
  return (
    <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 border-t border-border bg-card py-3">
      {asking && <ClashNotice fields={clashing} onSettle={onSettle} />}
      <Button type="submit" size="sm" disabled={busy || !dirty || asking}>
        {busy ? (
          <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
        ) : (
          <Save className="mr-1 h-3.5 w-3.5" />
        )}
        Save details
      </Button>
      {dirty && (
        <>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={onDiscard}>
            Discard changes
          </Button>
          <span className="text-xs text-muted-foreground">Unsaved changes</span>
        </>
      )}
    </div>
  );
}

/** Every move and every save into the profile repository, newest first, with its time, who made it and the note. */
export function HistorySection({ history }) {
  return (
    <section aria-labelledby="workspace-history">
      <h3 id="workspace-history" className="mb-2 text-sm font-semibold">
        History
      </h3>
      <ol className="space-y-1 text-sm">
        {[...(history || [])].reverse().map((row, index) => (
          <li key={`${row.at}-${index}`} className="flex flex-wrap gap-2">
            <span className="text-xs text-muted-foreground tabular-nums">
              {row.at?.slice(0, 16).replace('T', ' ')}
            </span>
            {/* A save into the profile repository is an event, not a move: its note says what was saved. */}
            {row.event !== 'saved' && (
              <span>
                {row.from ? `${ambassadorStatusInfo(row.from).label} → ` : ''}
                {ambassadorStatusInfo(row.to).label}
              </span>
            )}
            {row.note && <span className="text-muted-foreground">— {row.note}</span>}
            <span className="text-xs text-muted-foreground">by {row.by}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
