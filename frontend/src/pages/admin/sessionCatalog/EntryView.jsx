/**
 * One Session catalog entry, read-only, with a Copy button beside each field
 * so it can be pasted into a conference's call-for-papers form. The internal
 * fields are marked "Internal" and kept in their own box at the end, so they
 * are not copied into a form by mistake.
 */
import React from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { describeChange, SHORT_750_MAX } from './catalogModel';
import CopyField from './CopyField';
import { sheetWarnings } from './profileModel';

const joinLines = (list) => (list || []).join('\n');
const bullets = (list) => (list || []).map((l) => `• ${l}`).join('\n');
const refs = (list) =>
  (list || []).map((r) => (r.label ? `${r.label}: ${r.url}` : r.url)).join('\n');
const person = (p) => [p?.name, p?.titleCompany, p?.displayEmail].filter(Boolean).join(', ');

export default function EntryView({ item, onEdit, onDelete, busy }) {
  const speaker = item.speaker || {};
  const warnings = sheetWarnings(item);
  return (
    <article
      className="space-y-4 rounded-xl border border-border bg-card p-4 md:p-6"
      aria-label={item.title}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="type-section-title text-foreground">{item.title}</h2>
          <p className="text-sm text-muted-foreground">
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

      <CopyField label="Title" text={item.title} />
      <CopyField
        label="Format and length"
        text={[
          item.sessionFormat,
          (item.durations || []).map((d) => `${d} min`).join(' / '),
          item.level ? `Level ${item.level}` : '',
        ]
          .filter(Boolean)
          .join(', ')}
      />
      <CopyField
        label="Tracks"
        text={(item.tracks || []).join(', ')}
        note={item.suggestedTrack ? `suggested: ${item.suggestedTrack}` : ''}
      />
      <CopyField label="Solution areas" text={(item.solutionAreas || []).join(', ')} />
      <CopyField
        label="Audience: company types"
        text={(item.audienceCompanyTypes || []).join(', ')}
      />
      <CopyField label="Audience: roles" text={(item.audienceRoles || []).join(', ')} />
      <CopyField label="Prerequisites" text={item.prerequisites} />
      <CopyField label="Language" text={item.language} />
      <CopyField
        label="Short description"
        text={item.shortDescription}
        note={`${item.shortDescriptionChars ?? 0} characters`}
        warning={warnings['short-abstract-length']}
      />
      <CopyField
        label="Short description (750)"
        text={item.shortDescription750}
        note={`${item.shortDescription750Chars ?? 0} of ${SHORT_750_MAX} characters`}
      />
      <CopyField
        label="Full description"
        text={item.abstract}
        warning={warnings['full-description-length']}
      />
      <CopyField
        label="Learning objectives"
        text={bullets(item.learningObjectives)}
        warning={warnings['three-objectives']}
      />
      <CopyField label="Demo" text={item.demoDescription} />
      <CopyField label="Attendee takeaway" text={item.attendeeTakeaway} />
      <CopyField label="Takeaway materials" text={item.takeawayMaterials} />
      <CopyField label="Note for the program committee" text={item.committeeNote} />
      <CopyField label="Technical references" text={refs(item.technicalReferences)} />
      <CopyField label="Lab repository" text={item.labRepoUrl} />
      <CopyField label="Gists" text={joinLines(item.gistUrls)} />
      <CopyField label="Slides" text={item.slidesUrl} />
      <CopyField label="Demo link" text={item.demoUrl} />
      <CopyField label="Note to organizers" text={item.organizerNote} />
      <CopyField label="Speaker" text={person(speaker)} />
      <CopyField label="Speaker bio" text={speaker.bio} />
      <CopyField label="Headshot" text={speaker.headshotRef} />
      <CopyField label="Co-speakers" text={(item.coSpeakers || []).map(person).join('\n')} />
      <CopyField
        label="Best program fit"
        text={item.bestProgramFit}
        note={(item.programFitTags || []).join(', ')}
      />

      <section
        className="space-y-3 rounded-lg border border-dashed border-border p-3"
        aria-label="Internal fields"
      >
        <h3 className="type-card-title text-foreground">
          Internal (never for a form or a committee)
        </h3>
        <CopyField label="Title rationale" text={item.titleRationale} />
        <CopyField
          label="Acceptance score"
          text={
            item.acceptanceScore === null || item.acceptanceScore === undefined
              ? ''
              : String(item.acceptanceScore)
          }
        />
        <CopyField label="Reviewer notes" text={item.reviewerNotes} />
      </section>

      {item.changeLog?.length > 0 && (
        <section aria-label="Change log" className="space-y-1">
          <h3 className="type-card-title text-foreground">Change log</h3>
          <ul className="space-y-0.5 text-sm text-muted-foreground">
            {[...item.changeLog].reverse().map((entry) => (
              <li key={entry.version}>{describeChange(entry)}</li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
