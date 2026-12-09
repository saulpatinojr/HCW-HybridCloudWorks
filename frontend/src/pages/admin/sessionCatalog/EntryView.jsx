/**
 * One Session Catalog entry, read-only, with a Copy button beside each field
 * so it can be pasted into a conference's call-for-papers form. The internal
 * fields are marked "Internal" and kept in their own box at the end, so they
 * are not copied into a form by mistake.
 */
import React, { useState } from 'react';
import { Copy, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { describeChange, SHORT_750_MAX } from './catalogModel';
import { copyToClipboard } from './copy';

function CopyButton({ label, text }) {
  const [state, setState] = useState('');
  const run = async () =>
    setState((await copyToClipboard(text)) ? 'Copied' : 'Select and copy by hand');
  return (
    <Button
      size="sm"
      variant="ghost"
      className="h-7 gap-1 px-2 text-xs"
      onClick={run}
      aria-label={`Copy ${label}`}
    >
      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
      <span aria-live="polite">{state || 'Copy'}</span>
    </Button>
  );
}

function Field({ label, text, note }) {
  if (!text) return null;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">
          {label}
          {note && <span className="ml-2 text-xs font-normal text-muted-foreground">{note}</span>}
        </h3>
        <CopyButton label={label} text={text} />
      </div>
      <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

const joinLines = (list) => (list || []).join('\n');
const bullets = (list) => (list || []).map((l) => `• ${l}`).join('\n');
const refs = (list) =>
  (list || []).map((r) => (r.label ? `${r.label}: ${r.url}` : r.url)).join('\n');
const person = (p) => [p?.name, p?.titleCompany, p?.displayEmail].filter(Boolean).join(', ');

export default function EntryView({ item, onEdit, onDelete, busy }) {
  const speaker = item.speaker || {};
  return (
    <article
      className="space-y-5 rounded-xl border border-border bg-card p-4"
      aria-label={item.title}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">{item.title}</h2>
          <p className="text-xs text-muted-foreground">
            {item.catalogId} · {item.status} · version {item.version}
            {item.updatedAt ? ` · updated ${new Date(item.updatedAt).toLocaleString()}` : ''}
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={onEdit} disabled={busy} className="gap-1">
            <Pencil className="h-4 w-4" aria-hidden="true" /> Edit
          </Button>
          <Button size="sm" variant="outline" onClick={onDelete} disabled={busy} className="gap-1">
            <Trash2 className="h-4 w-4" aria-hidden="true" /> Delete
          </Button>
        </div>
      </header>

      <Field label="Title" text={item.title} />
      <Field
        label="Format and length"
        text={[
          item.sessionFormat,
          (item.durations || []).map((d) => `${d} min`).join(' / '),
          item.level ? `Level ${item.level}` : '',
        ]
          .filter(Boolean)
          .join(', ')}
      />
      <Field
        label="Tracks"
        text={(item.tracks || []).join(', ')}
        note={item.suggestedTrack ? `suggested: ${item.suggestedTrack}` : ''}
      />
      <Field label="Solution areas" text={(item.solutionAreas || []).join(', ')} />
      <Field label="Audience: company types" text={(item.audienceCompanyTypes || []).join(', ')} />
      <Field label="Audience: roles" text={(item.audienceRoles || []).join(', ')} />
      <Field label="Prerequisites" text={item.prerequisites} />
      <Field label="Language" text={item.language} />
      <Field
        label="Short description"
        text={item.shortDescription}
        note={`${item.shortDescriptionChars ?? 0} characters`}
      />
      <Field
        label="Short description (750)"
        text={item.shortDescription750}
        note={`${item.shortDescription750Chars ?? 0} of ${SHORT_750_MAX} characters`}
      />
      <Field label="Full description" text={item.abstract} />
      <Field label="Learning objectives" text={bullets(item.learningObjectives)} />
      <Field label="Demo" text={item.demoDescription} />
      <Field label="Attendee takeaway" text={item.attendeeTakeaway} />
      <Field label="Takeaway materials" text={item.takeawayMaterials} />
      <Field label="Note for the program committee" text={item.committeeNote} />
      <Field label="Technical references" text={refs(item.technicalReferences)} />
      <Field label="Lab repository" text={item.labRepoUrl} />
      <Field label="Gists" text={joinLines(item.gistUrls)} />
      <Field label="Slides" text={item.slidesUrl} />
      <Field label="Demo link" text={item.demoUrl} />
      <Field label="Note to organizers" text={item.organizerNote} />
      <Field label="Speaker" text={person(speaker)} />
      <Field label="Speaker bio" text={speaker.bio} />
      <Field label="Headshot" text={speaker.headshotRef} />
      <Field label="Co-speakers" text={(item.coSpeakers || []).map(person).join('\n')} />
      <Field
        label="Best program fit"
        text={item.bestProgramFit}
        note={(item.programFitTags || []).join(', ')}
      />

      <section
        className="space-y-3 rounded-lg border border-dashed border-border p-3"
        aria-label="Internal fields"
      >
        <h3 className="text-sm font-semibold text-foreground">
          Internal (never for a form or a committee)
        </h3>
        <Field label="Title rationale" text={item.titleRationale} />
        <Field
          label="Acceptance score"
          text={
            item.acceptanceScore === null || item.acceptanceScore === undefined
              ? ''
              : String(item.acceptanceScore)
          }
        />
        <Field label="Reviewer notes" text={item.reviewerNotes} />
      </section>

      {item.changeLog?.length > 0 && (
        <section aria-label="Change log" className="space-y-1">
          <h3 className="text-sm font-semibold text-foreground">Change log</h3>
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {[...item.changeLog].reverse().map((entry) => (
              <li key={entry.version}>{describeChange(entry)}</li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
