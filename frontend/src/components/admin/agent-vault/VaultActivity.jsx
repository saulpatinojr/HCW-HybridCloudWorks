/** Activity: the notes changed last, any note by name, and what was written or refused. */
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import EmptyState from '@/components/admin/shared/EmptyState';
import LabelledSearch from '@/components/admin/shared/LabelledSearch';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { Row, Rows } from '@/components/admin/shared/Rows';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { relativeTime } from '@/components/admin/shared/relativeTime';
import { NoteDialog } from './VaultParts';
import { eventLine, noteParts, notesToShow } from './vaultView';

function NoteRow({ path, modified, onOpen }) {
  const { name, folder } = noteParts(path);
  return (
    <Row
      lead={relativeTime(modified)}
      title={name}
      actions={
        <Button
          size="sm"
          variant="secondary"
          aria-label={`Open ${name}`}
          onClick={() => onOpen(path)}
        >
          Open
        </Button>
      }
    >
      {folder}
    </Row>
  );
}

function NoteList({ vault, onOpen }) {
  const [search, setSearch] = useState('');
  const { notes, more } = notesToShow(vault, search);
  return (
    <section className="space-y-4" aria-labelledby="vault-notes">
      <SectionHeading id="vault-notes" as="h2" title="Notes">
        The notes changed last come first. Search to find any note in the vault by its name or
        folder.
      </SectionHeading>
      <LabelledSearch
        id="vault-search"
        label="Find a note by name or folder"
        value={search}
        onChange={setSearch}
        className="max-w-xl"
      />
      {notes.length > 0 ? (
        <Rows label="Notes">
          {notes.map((note) => (
            <NoteRow key={note.path} {...note} onOpen={onOpen} />
          ))}
        </Rows>
      ) : (
        <EmptyState
          variant={search ? 'filtered' : 'empty'}
          title={search ? 'No note has that in its name' : 'No notes yet'}
        />
      )}
      {more > 0 && (
        <p className="mb-0 text-sm text-muted-foreground">
          {more} more match. Type more of the name to narrow it down.
        </p>
      )}
    </section>
  );
}

function EventRow({ event }) {
  const { title, tone, chip } = eventLine(event);
  return (
    <Row
      lead={relativeTime(event.at)}
      title={title}
      facts={<StatusBadge status={{ id: event.outcome, label: chip, tone }} />}
    >
      {event.path && <span className="block break-words">{event.path}</span>}
      {event.reason && <span className="block break-words">{event.reason}</span>}
    </Row>
  );
}

function EventList({ events }) {
  return (
    <section className="space-y-4" aria-labelledby="vault-events">
      <SectionHeading id="vault-events" as="h2" title="Changes and refusals">
        What each agent tried to change since the notes service last started, and what the lab host
        refused. Reading is not listed.
      </SectionHeading>
      {events.length > 0 ? (
        <Rows label="Changes and refusals">
          {events.map((event, index) => (
            <EventRow key={`${event.at}-${index}`} event={event} />
          ))}
        </Rows>
      ) : (
        <EmptyState title="Nothing has been changed or refused since the service started" />
      )}
    </section>
  );
}

export default function VaultActivity({ vault }) {
  const [open, setOpen] = useState(null);
  return (
    <div className="space-y-10">
      {/* The page says why above; what was changed or refused came with the switches. */}
      {!vault.notesError && <NoteList vault={vault} onOpen={setOpen} />}
      <EventList events={vault.control.recent} />
      <NoteDialog path={open} onClose={() => setOpen(null)} />
    </div>
  );
}
