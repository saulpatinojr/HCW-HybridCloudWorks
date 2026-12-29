/**
 * Direction: the owner's own notes in From Owner, to read, change and add to.
 *
 * A save sends the version the note was opened with, so it is refused when
 * the note changed in between. A refused save keeps the typed text.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import ConfirmModal from '@/components/admin/ConfirmModal';
import AdminField from '@/components/admin/shared/AdminField';
import CardHeading, { SectionHeading } from '@/components/admin/shared/CardHeading';
import EmptyState from '@/components/admin/shared/EmptyState';
import { Row, Rows } from '@/components/admin/shared/Rows';
import { LEAVE_CONFIRM, useUnsavedGuard } from '@/pages/admin/drafts/useUnsavedGuard';
import { saveVaultNote } from '@/lib/agentVault';
import { NoteGate, useVaultNote, useVaultWrite } from './VaultParts';
import { nameProblem, noteParts, ownerNotes, pathForName } from './vaultView';

/** The form for one note. `note` is null for a new one. */
function NoteForm({ note, paths, onDone, onCancel, onUnsure }) {
  const [name, setName] = useState('');
  const [body, setBody] = useState(note?.body ?? '');
  const [discarding, setDiscarding] = useState(false);
  const { busyIds, run } = useVaultWrite();
  const busy = busyIds.has('note');
  const changed = name.trim() !== '' || body !== (note?.body ?? '');
  // The page keeps the form behind its other tabs, so only leaving the page is asked about.
  const leave = useUnsavedGuard(changed, { keptOnPath: true });
  // The list this form replaced had the focus; a keyboard carries on in the first field.
  const firstField = useRef(null);
  useEffect(() => firstField.current?.focus(), []);
  const problem = note ? '' : nameProblem(name, paths);
  const ready = changed && body.trim() !== '' && !problem && (note || name.trim() !== '');

  const save = async () => {
    const path = note?.path ?? pathForName(name);
    const saved = await run(
      'note',
      () => saveVaultNote({ path, body, version: note?.version ?? null }),
      'Both agents can read it now.',
      onUnsure
    );
    if (saved) onDone();
  };

  return (
    <Card>
      <CardHeading title={note ? noteParts(note.path).name : 'New note'} />
      <CardContent className="space-y-4 pt-0">
        {!note && (
          <AdminField
            id="vault-note-name"
            label="Name"
            hint="A few plain words, such as: Priorities this week."
            error={problem}
          >
            <Input
              id="vault-note-name"
              ref={firstField}
              value={name}
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
            />
          </AdminField>
        )}
        <AdminField
          id="vault-note-body"
          label="What you want them to know"
          hint="Both agents read this. Never put a password or a key in a note."
        >
          <Textarea
            id="vault-note-body"
            ref={note ? firstField : undefined}
            rows={12}
            value={body}
            disabled={busy}
            onChange={(event) => setBody(event.target.value)}
          />
        </AdminField>
        <div className="flex flex-wrap gap-3">
          <Button disabled={!ready || busy} onClick={save}>
            {busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" />}
            Save note
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => (changed ? setDiscarding(true) : onCancel())}
          >
            Close
          </Button>
        </div>
      </CardContent>
      <ConfirmModal
        open={discarding}
        title="Close without saving?"
        description="What you typed is not saved and will be lost."
        confirmLabel="Close without saving"
        onConfirm={onCancel}
        onCancel={() => setDiscarding(false)}
      />
      <ConfirmModal
        open={leave.leaving}
        {...LEAVE_CONFIRM}
        onConfirm={leave.confirmLeave}
        onCancel={leave.cancelLeave}
      />
    </Card>
  );
}

function EditNote({ path, ...rest }) {
  const read = useVaultNote(path);
  return <NoteGate read={read}>{(note) => <NoteForm note={note} {...rest} />}</NoteGate>;
}

function OwnerNoteRow({ path, onEdit }) {
  const { name } = noteParts(path);
  return (
    <Row
      title={name}
      actions={
        <Button
          size="sm"
          variant="secondary"
          aria-label={`Open ${name}`}
          onClick={() => onEdit(path)}
        >
          Open
        </Button>
      }
    />
  );
}

/** `editing` is a path, 'new', or null while the list is shown. */
export default function VaultDirection({ vault, onSaved }) {
  const [editing, setEditing] = useState(null);
  const notes = ownerNotes(vault.paths);
  const newNote = useRef(null);
  const wasEditing = useRef(false);
  // Back on the list, the focus goes to its first button and not to the top of the page.
  useEffect(() => {
    if (wasEditing.current && !editing) newNote.current?.focus();
    wasEditing.current = Boolean(editing);
  }, [editing]);
  const close = () => setEditing(null);
  const done = () => {
    close();
    onSaved();
  };

  const form = { paths: vault.paths, onDone: done, onCancel: close, onUnsure: onSaved };
  if (editing === 'new') return <NoteForm note={null} {...form} />;
  if (editing) return <EditNote key={editing} path={editing} {...form} />;
  // The page says why above; an empty list here would say there are no notes.
  if (vault.notesError) return null;
  return (
    <section className="space-y-4" aria-labelledby="vault-direction">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <SectionHeading id="vault-direction" as="h2" title="Your notes">
          These are in the From Owner folder. Both agents can read them, and neither can change
          them. An agent reads a note as information; it never counts as your approval.
        </SectionHeading>
        <Button ref={newNote} size="sm" onClick={() => setEditing('new')}>
          <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
          New note
        </Button>
      </div>
      {notes.length > 0 ? (
        <Rows label="Your notes">
          {notes.map((path) => (
            <OwnerNoteRow key={path} path={path} onEdit={setEditing} />
          ))}
        </Rows>
      ) : (
        <EmptyState
          title="You have no notes here yet"
          description="Add one to tell both agents what matters now."
        />
      )}
    </section>
  );
}
