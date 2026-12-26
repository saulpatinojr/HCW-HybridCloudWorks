/**
 * The Session Catalog's add-and-edit form (#2161). Lists are typed one item
 * per line; references and co-speakers as "a | b" per line. The server checks
 * every value again and answers a sentence naming the field when one is
 * refused. The catalog id is chosen once, when the entry is made.
 */
import React, { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { FORMATS, LEVELS, SHORT_750_MAX, STATUSES, TRACKS, slugFromTitle } from './catalogModel';

const selectClass =
  'flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring';

/** The id of a row's hint line, for the box's `aria-describedby`; nothing when there is no hint. */
const hintIdOf = (id, hint) => (hint ? `${id}-hint` : undefined);

/**
 * A label, the box and the hint under it. The box names the hint as its
 * description (`aria-describedby={hintIdOf(id, hint)}`), so a screen reader
 * reads the hint with the box.
 */
function Row({ label, hint, children, id }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && (
        <p id={hintIdOf(id, hint)} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

function TextRow({ name, label, form, set, multiline = false, hint, rows = 3, maxLength }) {
  const id = `${useId()}-${name}`;
  const Box = multiline ? Textarea : Input;
  return (
    <Row id={id} label={label} hint={hint}>
      <Box
        id={id}
        value={form[name]}
        rows={multiline ? rows : undefined}
        maxLength={maxLength}
        aria-describedby={hintIdOf(id, hint)}
        onChange={(e) => set({ [name]: e.target.value })}
      />
    </Row>
  );
}

function SelectRow({ name, label, form, set, options, blank = true }) {
  const id = `${useId()}-${name}`;
  return (
    <Row id={id} label={label}>
      <select
        id={id}
        className={selectClass}
        value={form[name]}
        onChange={(e) => set({ [name]: e.target.value })}
      >
        {blank && <option value="">Not set</option>}
        {options.map((o) => (
          <option key={o} value={String(o)}>
            {o}
          </option>
        ))}
      </select>
    </Row>
  );
}

function Tracks({ form, set }) {
  const toggle = (track) => {
    const tracks = form.tracks.includes(track)
      ? form.tracks.filter((t) => t !== track)
      : [...form.tracks, track];
    set({
      tracks,
      suggestedTrack: tracks.includes(form.suggestedTrack) ? form.suggestedTrack : '',
    });
  };
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">Session focus (tracks)</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {TRACKS.map((track) => (
          <label key={track} className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              checked={form.tracks.includes(track)}
              onChange={() => toggle(track)}
            />
            {track}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Speaker({ form, set }) {
  const put = (key) => (e) => set({ speaker: { ...form.speaker, [key]: e.target.value } });
  const base = useId();
  const rows = [
    ['name', 'Name'],
    ['displayEmail', 'Display email'],
    ['titleCompany', 'Title and company'],
    ['headshotRef', 'Headshot (a link or an Image Gallery path)'],
  ];
  return (
    <fieldset className="space-y-2 rounded-lg border border-border p-3">
      <legend className="px-1 text-sm font-medium">Speaker profile</legend>
      {rows.map(([key, label]) => (
        <Row key={key} id={`${base}-${key}`} label={label}>
          <Input id={`${base}-${key}`} value={form.speaker[key]} onChange={put(key)} />
        </Row>
      ))}
      <Row id={`${base}-bio`} label="Bio">
        <Textarea id={`${base}-bio`} rows={4} value={form.speaker.bio} onChange={put('bio')} />
      </Row>
    </fieldset>
  );
}

export default function EntryForm({ mode, form, onChange, onSubmit, onCancel, busy }) {
  const set = (patch) => onChange({ ...form, ...patch });
  const idBox = `${useId()}-catalogId`;
  const setTitle = (e) => {
    const title = e.target.value;
    // A new entry's id follows its title until the owner types an id of their own.
    const follows =
      mode === 'new' && (form.catalogId === '' || form.catalogId === slugFromTitle(form.title));
    set({ title, ...(follows ? { catalogId: slugFromTitle(title) } : {}) });
  };
  const titleId = `${idBox}-title`;
  const submit = (e) => {
    e.preventDefault();
    onSubmit();
  };
  const p = { form, set };
  return (
    <form
      onSubmit={submit}
      className="space-y-4 rounded-xl border border-border bg-card p-4"
      aria-label={mode === 'new' ? 'New catalog entry' : 'Edit catalog entry'}
    >
      <Row id={titleId} label="Title">
        <Input id={titleId} value={form.title} onChange={setTitle} required maxLength={300} />
      </Row>
      <Row
        id={idBox}
        label="Catalog id"
        hint={
          mode === 'new'
            ? 'Lower-case letters, digits and hyphens. Cannot be changed later.'
            : 'Set when the entry was made.'
        }
      >
        <Input
          id={idBox}
          value={form.catalogId}
          disabled={mode !== 'new'}
          aria-describedby={`${idBox}-hint`}
          onChange={(e) => set({ catalogId: e.target.value })}
          required
          maxLength={80}
        />
      </Row>
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectRow name="status" label="Catalog status" options={STATUSES} blank={false} {...p} />
        <SelectRow name="sessionFormat" label="Session format" options={FORMATS} {...p} />
        <SelectRow name="level" label="Level" options={LEVELS} {...p} />
      </div>
      <TextRow
        name="durations"
        label="Durations available (minutes)"
        hint="For example: 30, 45, 60"
        {...p}
      />
      <Tracks {...p} />
      <SelectRow name="suggestedTrack" label="Suggested track" options={form.tracks} {...p} />
      <TextRow name="solutionAreas" label="Solution areas" multiline hint="One per line." {...p} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextRow
          name="audienceCompanyTypes"
          label="Audience: company types"
          multiline
          hint="One per line."
          {...p}
        />
        <TextRow
          name="audienceRoles"
          label="Audience: roles"
          multiline
          hint="One per line."
          {...p}
        />
      </div>
      <TextRow name="prerequisites" label="Prerequisites" multiline {...p} />
      <TextRow name="language" label="Language" {...p} />
      <TextRow
        name="shortDescription"
        label="Short description"
        multiline
        hint={`${form.shortDescription.length} characters`}
        {...p}
      />
      <TextRow
        name="shortDescription750"
        label="Short description, 750-character version"
        multiline
        maxLength={SHORT_750_MAX}
        hint={`${form.shortDescription750.length} of ${SHORT_750_MAX} characters`}
        {...p}
      />
      <TextRow name="abstract" label="Full description / abstract" multiline rows={8} {...p} />
      <TextRow
        name="learningObjectives"
        label="Learning objectives"
        multiline
        hint="One per line."
        {...p}
      />
      <TextRow name="demoDescription" label="Demo description" multiline {...p} />
      <TextRow name="attendeeTakeaway" label="Attendee takeaway" multiline {...p} />
      <TextRow name="takeawayMaterials" label="Takeaway materials" multiline {...p} />
      <TextRow name="committeeNote" label="Note for the program committee" multiline {...p} />
      <TextRow
        name="technicalReferences"
        label="Technical references"
        multiline
        hint="One per line: Label | https://…"
        {...p}
      />
      <TextRow name="labRepoUrl" label="Lab repository link" {...p} />
      <TextRow name="gistUrls" label="Gist links" multiline hint="One per line." {...p} />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextRow name="slidesUrl" label="Slides link" {...p} />
        <TextRow name="demoUrl" label="Demo link" {...p} />
      </div>
      <TextRow name="organizerNote" label="Note to organizers (default text)" multiline {...p} />
      <Speaker {...p} />
      <TextRow
        name="coSpeakers"
        label="Co-speakers"
        multiline
        hint="One per line: Name | email | title and company"
        {...p}
      />
      <TextRow name="bestProgramFit" label="Best program fit" multiline {...p} />
      <TextRow
        name="programFitTags"
        label="Program fit tags"
        multiline
        hint="One per line."
        {...p}
      />

      <fieldset className="space-y-3 rounded-lg border border-dashed border-border p-3">
        <legend className="px-1 text-sm font-medium">
          Internal (never for a form or a committee)
        </legend>
        <TextRow name="titleRationale" label="Title rationale" multiline {...p} />
        <TextRow
          name="acceptanceScore"
          label="Acceptance score (0 to 100)"
          hint="Your own editorial score. Never shown anywhere else."
          {...p}
        />
        <TextRow name="reviewerNotes" label="Reviewer notes" multiline {...p} />
      </fieldset>

      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
