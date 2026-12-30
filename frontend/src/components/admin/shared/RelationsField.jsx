/**
 * RelationsField: what a piece of content covers, as one form field.
 *
 *   Related records                                   [ Add ]
 *   Labs            Terraform validate, step by step   [x]
 *   Certifications  Example certification              [x]
 *
 * A piece can point at the designs, labs, certifications, talks and live
 * pieces it covers. Each entry is a reference, the record's source and id
 * (lib/relations.js); the name and the link shown here come from the record
 * itself, read by the server each time the piece is answered, so nothing is
 * typed and nothing is copied.
 *
 * ADDING. The button opens the shared record picker (PickRecordButton) with
 * every relation source in its "From" pull-down. A record that is already
 * on the list, and the piece itself, cannot be picked. When the list holds
 * the most a piece may keep, the button is switched off and a line says why.
 *
 * WHAT EACH ENTRY SHOWS. The source's label, then the record's name as a
 * link to its page when it has one. Two quieter cases say so in words:
 *
 *   - "No longer listed": the record is gone, was taken down, or is a lab
 *     that is not open. The entry stays until it is removed, so the owner
 *     sees it and decides.
 *   - "Name not read": the server did not name the record this time. That
 *     is what a server older than this field answers, and what any server
 *     answers when the source could not be read. The entry shows its id.
 *
 * THE FIELD IS CONTROLLED: it draws `value` and calls `onChange` with the
 * new list. Saving is the form's own business (RelationsEditor, beside this
 * file, is the one that saves a piece's list by itself).
 *
 * It may sit inside a <form>: the picker's dialog keeps its own submit to
 * itself (PickRecordButton), and every button here is a plain button.
 */
import React, { useId } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import PickRecordButton from '@/components/admin/shared/PickRecordButton';
import RecordLink from '@/components/admin/shared/RecordLink';
import {
  RELATIONS_MAX,
  RELATION_SOURCE_IDS,
  relationFromRow,
  relationKey,
  relationSourceLabel,
  relationsOf,
} from '@/lib/relations';

export const RELATIONS_LABEL = 'Related records';
export const ADD_LABEL = 'Add a related record';
export const NOT_LISTED = 'No longer listed';
export const NOT_NAMED = 'Name not read';
export const EMPTY_TEXT = 'Nothing added yet.';
export const FULL_TEXT = `A piece names ${RELATIONS_MAX} records at most. Remove one to add another.`;

/** What an entry is called: the record's name, or its id when the server did not name it. */
export const relationName = (ref) => (typeof ref.title === 'string' && ref.title.trim()) || ref.id;

/** The quiet words beside an entry, or '' for a record that was found and named. */
function noteOf(ref) {
  if (ref.found === false) return NOT_LISTED;
  return ref.found === true ? '' : NOT_NAMED;
}

/** The record's name: a link to its page when it has one, otherwise plain words. */
function RelationName({ relation }) {
  const name = relationName(relation);
  if (!relation.url) return <span className="break-words">{name}</span>;
  return (
    <RecordLink href={relation.url} title={`Opens ${name} on its own page`} className="break-words">
      {name}
    </RecordLink>
  );
}

function RelationRow({ relation, disabled, onRemove }) {
  const note = noteOf(relation);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-border p-2 text-sm">
      <span className="shrink-0 text-muted-foreground">{relationSourceLabel(relation.source)}</span>
      <span className="min-w-0 flex-1">
        <RelationName relation={relation} />
        {note && <span className="ml-2 text-muted-foreground">({note})</span>}
      </span>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="h-8 w-8 shrink-0"
        aria-label={`Remove ${relationName(relation)}`}
        title={`Remove ${relationName(relation)}`}
        disabled={disabled}
        onClick={onRemove}
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </Button>
    </li>
  );
}

/**
 * Why a picker row cannot be added, in a few words, or '' when it can: it
 * is on the list already, or it is the piece being edited.
 */
function blockedReasonFor(relations, ownId) {
  const taken = new Set(relations.map(relationKey));
  return (row, source) => {
    if (source === 'content' && ownId && String(row.id) === String(ownId)) return 'this piece';
    return taken.has(relationKey({ source, id: String(row.id) })) ? 'already added' : '';
  };
}

/**
 * @param {object} props
 * @param {Array<{ source: string, id: string, title?: string, url?: string|null, found?: boolean }>} props.value the piece's relations, as the server answered them or as edited since
 * @param {(relations: object[]) => void} props.onChange called with the new list
 * @param {string} [props.ownId] the id of the piece being edited, so it cannot name itself
 * @param {boolean} [props.disabled] the form is saving: nothing can be added or removed
 * @param {string} [props.label] the field's heading, "Related records" when not given
 */
export default function RelationsField({
  value,
  onChange,
  ownId,
  disabled = false,
  label = RELATIONS_LABEL,
}) {
  const headingId = useId();
  const fullId = useId();
  const relations = relationsOf(value);
  const full = relations.length >= RELATIONS_MAX;
  const remove = (ref) =>
    onChange(relations.filter((entry) => relationKey(entry) !== relationKey(ref)));

  return (
    <div className="space-y-2" role="group" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={headingId} className="text-base font-semibold text-foreground">
          {label}
        </h3>
        <PickRecordButton
          sources={RELATION_SOURCE_IDS}
          label={ADD_LABEL}
          word="Add"
          description="Press one to add it. Its name and link are read from the record, never copied."
          describedBy={full ? fullId : undefined}
          blockedReason={blockedReasonFor(relations, ownId)}
          disabled={disabled || full}
          onPick={(row, source) => onChange([...relations, relationFromRow(row, source)])}
        />
      </div>
      {full && (
        <p id={fullId} className="mb-0 text-sm text-muted-foreground">
          {FULL_TEXT}
        </p>
      )}
      {relations.length === 0 ? (
        <p className="mb-0 text-sm text-muted-foreground">{EMPTY_TEXT}</p>
      ) : (
        <ul className="space-y-1" aria-labelledby={headingId}>
          {relations.map((relation) => (
            <RelationRow
              key={relationKey(relation)}
              relation={relation}
              disabled={disabled}
              onRemove={() => remove(relation)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
