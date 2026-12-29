/**
 * The form for one talk (#573, ADR 0033 Spotlight slice; laid out like the
 * public pages at the owner's word, 2026-12-28).
 *
 * Three parts in the order a reader meets them: "The talk" is what the
 * Speaking page shows, "Where it stands" is the owner's own record, and
 * "Sessions and proof" is what was given there. Beside them, first on a
 * phone, is the switch that puts the talk on the site, over the very card a
 * visitor gets, drawn from what is typed. The Save bar stays in view.
 *
 * A Sessionize event takes only what Sessionize does not provide; a talk added
 * by hand also takes its name and date. On the Speaking page's own tabs the
 * form is the whole page (`wide`); on Events to apply to it opens in the row.
 *
 * It is a real <form>: the URL inputs validate on submit, Enter saves, and
 * Cancel goes through the editor's unsaved-changes guard. Below it, outside
 * the form, a stored talk lists its pieces in the Pipeline (TalkPipeline).
 *
 * Two of its links can be picked instead of pasted (#1951): the slides link
 * from the live pieces (the published pages visitors can open), and the
 * picture from the Image gallery. A pick fills the field through the same
 * `set` typing uses, so it marks the form unsaved and is checked on save like
 * typed text. The buttons are shared (PickRecordButton, PickImageButton), and
 * they say why sitting inside this form does not let their dialogs send it.
 * Recordings have no list to pick from yet, so a session's recording is typed.
 */

import React, { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import AdminField from '@/components/admin/shared/AdminField';
import PickImageButton from '@/components/admin/shared/PickImageButton';
import PickRecordButton, { PickRow } from '@/components/admin/shared/PickRecordButton';
import TimeFields from '@/components/admin/shared/TimeFields';
import SharedTechnologiesField from '@/components/admin/shared/TechnologiesField';
import SessionCard from '@/components/widgets/SessionCard';
import { sessionView } from '@/components/widgets/sessionView';
import { recordLink } from '@/lib/recordSources';
import { sessionIsListed } from '@/lib/speakingPage';
import { cn } from '@/lib/utils';
import {
  EMPTY_EVIDENCE,
  EMPTY_SESSION,
  SPEAKING_STATUSES,
  formatLongDate,
  speakingStatusInfo,
} from './eventModel';
import { SESSION_STATUS_OPTIONS } from './sessionStatus';
import { EditorNotices } from './TabParts';
import TalkPipeline from './TalkPipeline';
import TalkEventBox from './TalkEventBox';

const WHOLE_ROW = 'md:col-span-2';
const LABEL = 'text-base font-semibold';

/**
 * The shared admin field (`AdminField`). It draws the label, the box and the
 * hint under it, and gives the box the hint as its description
 * (`aria-describedby`), so a screen reader reads the hint with the box. A box
 * inside a row with a button (`TextField`) is given as a function, which is
 * handed the description.
 */
function Field({ id, label, hint, className, children }) {
  return (
    <AdminField
      id={id}
      label={label}
      hint={hint}
      className={cn('min-w-0 space-y-2', className)}
      plainLabel
      labelClassName={LABEL}
    >
      {children}
    </AdminField>
  );
}

/** `action` is a button drawn beside the input, such as a Pick button (PickRow). */
function TextField({
  id,
  label,
  type = 'text',
  placeholder,
  value,
  onChange,
  hint,
  min,
  action,
  className,
}) {
  return (
    <Field id={id} label={label} hint={hint} className={className}>
      {({ describedBy }) => (
        <PickRow action={action}>
          <input
            type={type}
            className="site-field"
            placeholder={placeholder}
            id={id}
            value={value}
            min={min}
            aria-describedby={describedBy}
            onChange={(e) => onChange(e.target.value)}
          />
        </PickRow>
      )}
    </Field>
  );
}

function TextArea({ id, label, value, onChange, hint, rows }) {
  return (
    <Field id={id} label={label} hint={hint} className={WHOLE_ROW}>
      <textarea
        id={id}
        rows={rows}
        className="site-field"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

/** What the form does, as its name: a talk not stored yet, or one that is. */
export function formTitle(editingId) {
  return editingId === 'new' ? 'Add a talk' : 'Edit a talk';
}

/** The talk's name and date as the form has them now. */
function talkNow(form, editingEvent) {
  return {
    name: editingEvent
      ? editingEvent._storedDoc?.eventName || editingEvent.name || ''
      : form._manualName || '',
    date: editingEvent ? editingEvent._storedDoc?.date || editingEvent.date : form._manualDate,
  };
}

/** One part of the form: its heading, a line that says who sees it, its fields. */
function Part({ title, note, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-6 rounded-xl border bg-card p-4 md:p-6">
      <div>
        <h2 id={id} className="type-section-title m-0 text-ink">
          {title}
        </h2>
        <p className="m-0 mt-1 text-ink-2">{note}</p>
      </div>
      {children}
    </section>
  );
}

const Grid = ({ children }) => (
  <div className="grid grid-cols-1 gap-6 md:grid-cols-2">{children}</div>
);

/**
 * The technologies the talk is about. The tick boxes are the shared
 * TechnologiesField (components/admin/shared), which a program's settings on
 * the Ambassador page draw too; this is the talk form's own wording.
 */
export function TechnologiesField({ value, onChange }) {
  return (
    <SharedTechnologiesField
      value={value}
      onChange={onChange}
      className={cn('space-y-2', WHOLE_ROW)}
      labelClassName={LABEL}
      hint="Pick any that fit, or none. They help you find the talk here; visitors do not see them."
    />
  );
}

/** What the Speaking page shows. A Sessionize event's name and date are Sessionize's own. */
function TalkPart({ form, set, editingEvent }) {
  return (
    <Part title="The talk" note="This is what the Speaking page shows.">
      {editingEvent && (
        <p className="m-0 rounded-lg bg-low p-4">
          The name and date come from Sessionize: <b>{editingEvent.name}</b>
          {editingEvent.date && <>, {formatLongDate(editingEvent.date)}</>} (number{' '}
          {editingEvent.id}).
        </p>
      )}
      <Grid>
        {!editingEvent && (
          <>
            <TextField
              id="speaking-event-name"
              label="Event name"
              hint="Needed before you can save."
              value={form._manualName || ''}
              onChange={set('_manualName')}
              className={WHOLE_ROW}
            />
            <TextField
              id="speaking-event-date"
              label="Date"
              type="date"
              value={form._manualDate || ''}
              onChange={set('_manualDate')}
            />
          </>
        )}
        <div className={WHOLE_ROW}>
          <TimeFields
            idPrefix="speaking-event"
            value={form}
            onChange={(key, value) => set(key)(value)}
            labelClassName={LABEL}
            hint="As the organizer gave it."
          />
        </div>
        <TextField
          id="speaking-event-location"
          label="Where"
          hint={
            editingEvent
              ? 'A city, or Virtual. Leave it empty to keep what Sessionize says.'
              : 'A city, or Virtual.'
          }
          value={form.location}
          onChange={set('location')}
        />
        <TextArea
          id="speaking-event-description"
          label="What it’s about"
          rows={5}
          hint="Two or three sentences, as you would say them."
          value={form.description}
          onChange={set('description')}
        />
        <TextField
          id="speaking-event-topic"
          label="Topic"
          placeholder="Azure landing zones"
          value={form.topic}
          onChange={set('topic')}
        />
        <TextField
          id="speaking-event-url"
          label="Event page"
          type="url"
          placeholder="https://..."
          hint={editingEvent ? 'Leave it empty to keep the link from Sessionize.' : undefined}
          value={form.eventUrl}
          onChange={set('eventUrl')}
        />
        <TechnologiesField value={form.technologies} onChange={set('technologies')} />
        <TextField
          id="speaking-event-presentation-url"
          label="Slides"
          type="url"
          placeholder="https://..."
          hint="A link to the deck, once you have it."
          value={form.presentationUrl}
          onChange={set('presentationUrl')}
          className={WHOLE_ROW}
          action={
            <PickRecordButton
              source="content"
              label="Pick a live piece"
              needsLink
              onPick={(row) => set('presentationUrl')(recordLink(row))}
            />
          }
        />
        <TextField
          id="speaking-event-image-url"
          label="Picture"
          type="url"
          placeholder="https://..."
          hint="A link to a picture. Leave it empty and the page draws one."
          value={form.eventImageUrl}
          onChange={set('eventImageUrl')}
          className={WHOLE_ROW}
          // A whole web address: this field's checks, here and on the server, take nothing else.
          action={<PickImageButton absolute onPick={set('eventImageUrl')} />}
        />
      </Grid>
    </Part>
  );
}

function StatusField({ form, set }) {
  return (
    <Field id="speaking-event-status" label="Status" hint={speakingStatusInfo(form.status).help}>
      <select
        id="speaking-event-status"
        className="site-field"
        value={form.status}
        onChange={(e) => set('status')(e.target.value)}
      >
        {SPEAKING_STATUSES.map((status) => (
          <option key={status} value={status}>
            {speakingStatusInfo(status).label}
          </option>
        ))}
      </select>
    </Field>
  );
}

function StandingPart({ form, set }) {
  return (
    <Part title="Where it stands" note="Only you see this part.">
      <Grid>
        <StatusField form={form} set={set} />
        <TextField
          id="speaking-event-cfp"
          label="Call for speakers closes"
          type="date"
          value={form.cfpDeadline}
          onChange={set('cfpDeadline')}
          hint="Your Calendar shows this day."
        />
        <TextField
          id="speaking-event-audience"
          label="Who’s coming"
          placeholder="Platform engineers, about 200"
          value={form.audience}
          onChange={set('audience')}
        />
        <TextField
          id="speaking-event-attendance"
          label="How many came"
          type="number"
          min="0"
          hint="In the room or on the stream. Fill this in afterward."
          value={form.attendance}
          onChange={set('attendance')}
        />
        <TextArea
          id="speaking-event-feedback"
          label="What the room said"
          rows={3}
          hint="A quote, a rating, or what to change next time."
          value={form.feedback}
          onChange={set('feedback')}
        />
      </Grid>
    </Part>
  );
}

/** What the switch means for a visitor, given the talk's status too. */
function shownWords(form) {
  if (!form.display) return 'Only you can see this talk.';
  if (!sessionIsListed({ status: form.status })) {
    return `Its status is ${speakingStatusInfo(form.status).label}, so it stays off your site for now.`;
  }
  return 'Visitors can see this talk.';
}

/** The switch, over the card a visitor gets, drawn from what is typed. */
function OnYourPage({ form, set, editingEvent }) {
  const shown = form.display && sessionIsListed({ status: form.status });
  const { name, date } = talkNow(form, editingEvent);
  const view = sessionView(
    {
      id: 'preview',
      name: name || 'Your event',
      date,
      location: form.location || editingEvent?.location,
      description: form.description,
      eventImageUrl: form.eventImageUrl,
      eventUrl: form.eventUrl || editingEvent?.website,
      presentationUrl: form.presentationUrl,
    },
    0
  );
  return (
    <section aria-label="On your Speaking page" className="rounded-xl border bg-card p-4 md:p-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <label htmlFor="display-toggle" className="type-card-title text-ink">
            On your Speaking page
          </label>
          <p id="display-toggle-hint" className="m-0 mt-1 text-sm text-ink-2">
            {shownWords(form)}
          </p>
        </div>
        <input
          type="checkbox"
          role="switch"
          id="display-toggle"
          className="site-switch"
          checked={form.display}
          aria-describedby="display-toggle-hint"
          onChange={(e) => set('display')(e.target.checked)}
        />
      </div>
      {/* A picture of the card and not the card itself: its links are dead here. */}
      <div inert className={cn('mt-6', !shown && 'opacity-50')} data-testid="talk-preview">
        <SessionCard view={view} isExpanded onToggle={() => {}} onImage={() => {}} />
      </div>
      <p className="m-0 mt-3 text-sm text-ink-2">It changes as you type.</p>
    </section>
  );
}

/** One column of a list row: a pull-down when the field has `options`, else a text box. */
function ListInput({ id, field, value, onChange }) {
  const change = (e) => onChange(e.target.value);
  if (field.options) {
    return (
      <select id={id} className="site-field" value={value} onChange={change}>
        {field.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    );
  }
  if (field.multiline) {
    return <textarea id={id} rows={2} className="site-field" value={value} onChange={change} />;
  }
  return (
    <input
      id={id}
      type={field.type || 'text'}
      className="site-field"
      placeholder={field.placeholder}
      value={value}
      onChange={change}
    />
  );
}

/** A list of small records with add and remove; `fields` names each column. */
function ListEditor({ idPrefix, title, one, add, hint, rows, empty, fields, onChange }) {
  const update = (index, key, value) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  const remove = (index) => onChange(rows.filter((_, i) => i !== index));
  return (
    <fieldset
      className="m-0 min-w-0 space-y-4 border-0 p-0"
      aria-describedby={hint ? `${idPrefix}-hint` : undefined}
    >
      <legend className="type-card-title p-0 text-ink">{title}</legend>
      {/* The group names this line as its description, so it is read with the list. */}
      {hint && (
        <p id={`${idPrefix}-hint`} className="m-0 text-sm text-ink-2">
          {hint}
        </p>
      )}
      {rows.length === 0 && <p className="m-0 text-ink-2">None yet.</p>}
      {rows.map((row, index) => (
        <div key={index} className="grid gap-4 rounded-lg bg-low p-4 md:grid-cols-2">
          {fields.map((field) => (
            <Field
              key={field.key}
              id={`${idPrefix}-${index}-${field.key}`}
              label={field.label}
              className={field.wide ? WHOLE_ROW : undefined}
            >
              <ListInput
                id={`${idPrefix}-${index}-${field.key}`}
                field={field}
                value={row[field.key] || ''}
                onChange={(value) => update(index, field.key, value)}
              />
            </Field>
          ))}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="justify-self-start text-destructive md:col-span-2"
            onClick={() => remove(index)}
            aria-label={`Remove ${one} ${index + 1}`}
          >
            <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" /> Remove
          </Button>
        </div>
      ))}
      <Button type="button" size="sm" variant="outline" onClick={() => onChange([...rows, empty])}>
        <Plus className="mr-2 h-4 w-4" aria-hidden="true" /> {add}
      </Button>
    </fieldset>
  );
}

const SESSION_FIELDS = [
  { key: 'title', label: 'Session title', wide: true },
  { key: 'abstract', label: 'What it covers', wide: true, multiline: true },
  { key: 'slidesUrl', label: 'Slides', type: 'url', placeholder: 'https://...' },
  { key: 'videoUrl', label: 'Recording', type: 'url', placeholder: 'https://...' },
  // The same statuses a talk has (sessionStatus.js); the empty choice stores nothing.
  { key: 'status', label: 'Session status', options: SESSION_STATUS_OPTIONS },
];

const EVIDENCE_FIELDS = [
  { key: 'label', label: 'What it is', placeholder: 'Photos, attendee list, organizer email' },
  { key: 'url', label: 'Link', type: 'url', placeholder: 'https://...' },
];

function SessionsPart({ form, set }) {
  return (
    <Part
      title="Sessions and proof"
      note="What you gave at this event, and what shows it happened."
    >
      <ListEditor
        idPrefix="speaking-session"
        title="Sessions"
        one="session"
        add="Add a session"
        hint="Leave the status on “Same as the talk”, unless this session got a different answer. A session that is an Idea, Proposed or Declined stays off your site."
        rows={form.sessions}
        empty={EMPTY_SESSION}
        fields={SESSION_FIELDS}
        onChange={set('sessions')}
      />
      <ListEditor
        idPrefix="speaking-evidence"
        title="Proof"
        one="proof"
        add="Add proof"
        hint="Links that show it happened. The Ambassador page can use them."
        rows={form.evidence}
        empty={EMPTY_EVIDENCE}
        fields={EVIDENCE_FIELDS}
        onChange={set('evidence')}
      />
    </Part>
  );
}

/** Save and Cancel, always in view, with whether anything is waiting to be saved. */
function SaveBar({ dirty, saving, canSave, isNew, onCancel }) {
  let words = isNew ? 'Not saved yet.' : 'Everything is saved.';
  if (dirty) words = 'You have changes that aren’t saved.';
  if (saving) words = 'Saving…';
  return (
    <div className="admin-savebar">
      <p role="status" className="m-0 min-w-0 flex-1 basis-48">
        {words}
      </p>
      <Button type="button" variant="outline" onClick={onCancel}>
        Cancel
      </Button>
      <Button type="submit" disabled={Boolean(saving) || !canSave}>
        {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
        Save
      </Button>
    </div>
  );
}

/** The talk's name, and its day and place in one line, as the form has them now. */
function headWords(form, editingEvent) {
  const { name, date } = talkNow(form, editingEvent);
  const listed = editingEvent?.location;
  const where = form.location || (typeof listed === 'string' && listed);
  return { name, dayAndPlace: [date && formatLongDate(date), where].filter(Boolean).join(', ') };
}

/** The top of the form: which talk it is, and what the form is for. */
function FormHead({ form, editingEvent, title, wide }) {
  const Heading = wide ? 'h1' : 'h3';
  const { name, dayAndPlace } = headWords(form, editingEvent);
  return (
    <div>
      <Heading
        tabIndex={-1}
        className={cn('m-0 text-ink outline-none', wide ? 'type-page-title' : 'type-card-title')}
      >
        {name || title}
      </Heading>
      <p className={cn('m-0 mt-3 text-ink-2', wide && 'type-lead')}>
        {dayAndPlace && `${dayAndPlace}. `}Change what visitors read, or keep a note for yourself.
      </p>
    </div>
  );
}

export default function EventForm({ editor, wide = false }) {
  const { editingId, editingEvent, form, setForm, saving, save, requestClose, dirty } = editor;
  const canSave = Boolean(editingEvent) || Boolean((form._manualName || '').trim());
  const set = (key) => (value) => setForm((f) => ({ ...f, [key]: value }));
  const parts = { form, set, editingEvent };
  const title = formTitle(editingId);
  const stored = Boolean(editingId) && editingId !== 'new';

  return (
    <div className="space-y-8">
      <FormHead form={form} editingEvent={editingEvent} title={title} wide={wide} />
      {wide && <EditorNotices editor={editor} />}
      <form
        aria-label={title}
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <div
          className={cn(
            'grid grid-cols-1 items-start gap-6',
            wide && 'xl:grid-cols-[minmax(0,1fr)_24rem] xl:gap-8'
          )}
        >
          <div className={cn('min-w-0', wide && 'xl:sticky xl:top-6 xl:order-last')}>
            <OnYourPage {...parts} />
          </div>
          <div className="min-w-0 space-y-6">
            <TalkPart {...parts} />
            <StandingPart {...parts} />
            <SessionsPart {...parts} />
          </div>
        </div>
        <SaveBar
          dirty={dirty}
          saving={saving}
          canSave={canSave}
          isNew={editingId === 'new'}
          onCancel={requestClose}
        />
      </form>
      <TalkPipeline editor={editor} />
      {/* The owner's own: the talk's event on the private Events page (#2228). */}
      {editor.isOwner && stored && <TalkEventBox key={editingId} talkId={editingId} />}
    </div>
  );
}
