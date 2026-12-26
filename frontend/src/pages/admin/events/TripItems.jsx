/**
 * The trip under one event (#2228): flights, hotel nights, dinners, tours,
 * each with its date (and time when there is one). Add, change and remove
 * happen here, in place; each save answers the whole event, which replaces
 * the one on screen. Nothing here books anything: a link is only where the
 * owner keeps their own booking.
 */
import React, { useId, useState } from 'react';
import { ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field, selectClass } from './EventForm';
import {
  TRIP_LABELS,
  TRIP_TYPES,
  emptyTrip,
  formatDays,
  tripFromItem,
  tripPayload,
} from './eventsModel';

function TripForm({ trip, onChange, onSubmit, onCancel, busy, title }) {
  const set = (patch) => onChange({ ...trip, ...patch });
  // Each hint is named by its box, so a screen reader reads it with the box.
  const timeHintId = useId();
  const linkHintId = useId();
  return (
    <form
      aria-label={title}
      className="space-y-3 rounded-xl border border-border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="What">
          <Input
            aria-label="What"
            value={trip.title}
            onChange={(e) => set({ title: e.target.value })}
          />
        </Field>
        <Field label="Kind">
          <select
            aria-label="Kind"
            className={selectClass}
            value={trip.type}
            onChange={(e) => set({ type: e.target.value })}
          >
            {TRIP_TYPES.map((type) => (
              <option key={type} value={type}>
                {TRIP_LABELS[type]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Date">
          <Input
            aria-label="Date"
            type="date"
            value={trip.date}
            onChange={(e) => set({ date: e.target.value })}
          />
        </Field>
        <Field label="Time" hint="Optional. Local time where the trip is." hintId={timeHintId}>
          <Input
            aria-label="Time"
            aria-describedby={timeHintId}
            type="time"
            value={trip.time}
            onChange={(e) => set({ time: e.target.value })}
          />
        </Field>
      </div>
      <Field
        label="Link"
        hint="Optional, such as your own booking page. Starts with https://"
        hintId={linkHintId}
      >
        <Input
          aria-label="Link"
          aria-describedby={linkHintId}
          type="url"
          value={trip.url}
          onChange={(e) => set({ url: e.target.value })}
        />
      </Field>
      <Field label="Notes">
        <Textarea
          aria-label="Notes"
          rows={2}
          value={trip.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !trip.title.trim() || !trip.date}>
          Save trip item
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function TripRow({ item, onEdit, onDelete, busy }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border px-3 py-2">
      <div className="min-w-0 space-y-0.5 text-sm">
        <p className="font-medium text-foreground">
          {TRIP_LABELS[item.type] || 'Other'}: {item.title}
        </p>
        <p className="text-xs text-muted-foreground">
          {formatDays(item.date)}
          {item.time ? ` at ${item.time}` : ''}
        </p>
        {item.notes && (
          <p className="whitespace-pre-wrap text-xs text-muted-foreground">{item.notes}</p>
        )}
        {item.url && (
          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs underline"
          >
            Open link (new tab) <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        )}
      </div>
      <div className="flex gap-1">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={`Edit ${item.title}`}
          onClick={onEdit}
          disabled={busy}
        >
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={`Delete ${item.title}`}
          onClick={onDelete}
          disabled={busy}
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}

export default function TripItems({ event, data }) {
  const [editingId, setEditing] = useState(null); // null | 'new' | itemId
  // A trip item removed elsewhere while it was being edited ends its form.
  const editing =
    editingId === 'new' || event.tripItems.some((item) => item.id === editingId) ? editingId : null;
  const [trip, setTrip] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const close = () => {
    setEditing(null);
    setTrip(null);
  };
  const save = async () => {
    const fields = tripPayload(trip);
    const saved =
      editing === 'new'
        ? await data.addTrip(event, fields)
        : await data.updateTrip(event, editing, fields);
    if (saved) close();
  };
  const confirmDelete = async () => {
    const item = deleting;
    setDeleting(null);
    await data.removeTrip(event, item.id);
  };

  return (
    <section className="space-y-3" aria-label="Trip">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">Trip</h3>
        {!editing && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="gap-1"
            onClick={() => {
              setEditing('new');
              setTrip(emptyTrip(event));
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Add a trip item
          </Button>
        )}
      </div>
      {editing === 'new' && (
        <TripForm
          title="New trip item"
          trip={trip}
          onChange={setTrip}
          onSubmit={save}
          onCancel={close}
          busy={data.busy}
        />
      )}
      {event.tripItems.length === 0 && editing !== 'new' && (
        <p className="text-sm text-muted-foreground">
          Nothing yet. Add flights, hotel nights, dinners or tours to see the whole trip in one
          place.
        </p>
      )}
      <ul className="space-y-2">
        {event.tripItems.map((item) =>
          editing === item.id ? (
            <li key={item.id}>
              <TripForm
                title="Edit trip item"
                trip={trip}
                onChange={setTrip}
                onSubmit={save}
                onCancel={close}
                busy={data.busy}
              />
            </li>
          ) : (
            <TripRow
              key={item.id}
              item={item}
              busy={data.busy || Boolean(editing)}
              onEdit={() => {
                setEditing(item.id);
                setTrip(tripFromItem(item));
              }}
              onDelete={() => setDeleting(item)}
            />
          )
        )}
      </ul>
      <ConfirmModal
        open={Boolean(deleting)}
        title="Delete this trip item?"
        description="It is removed from the event and the Calendar. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </section>
  );
}
