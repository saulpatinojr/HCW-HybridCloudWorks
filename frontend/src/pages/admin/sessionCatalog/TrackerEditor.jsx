/**
 * The submission tracker in the profile form (#2451): one row for each place
 * the talk was, or will be, submitted to, with exactly the three columns of
 * the sheet. Rows can be added, removed and moved; they are kept in the order
 * shown. A planned row may have no date; any other status needs one.
 */
import React, { useId } from 'react';
import AdminField from '@/components/admin/shared/AdminField';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { selectClass } from './EntryForm';
import { PROFILE_LIMITS, TRACKER_LABELS, TRACKER_STATUSES } from './catalogModel';
import { moveRow, withNewRow } from './profileModel';

function RowBoxes({ row, set }) {
  const base = useId();
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <AdminField id={`${base}-venue`} label="Vendor or event" className="space-y-1">
        <Input
          id={`${base}-venue`}
          value={row.venue}
          maxLength={PROFILE_LIMITS.venueChars}
          required
          onChange={(e) => set({ venue: e.target.value })}
        />
      </AdminField>
      <AdminField id={`${base}-date`} label="Date submitted" className="space-y-1">
        <Input
          id={`${base}-date`}
          type="date"
          value={row.submittedOn}
          required={row.status !== 'planned'}
          onChange={(e) => set({ submittedOn: e.target.value })}
        />
      </AdminField>
      <AdminField id={`${base}-status`} label="Approved?" className="space-y-1">
        <select
          id={`${base}-status`}
          className={selectClass}
          value={row.status}
          onChange={(e) => set({ status: e.target.value })}
        >
          {TRACKER_STATUSES.map((status) => (
            <option key={status} value={status}>
              {TRACKER_LABELS[status]}
            </option>
          ))}
        </select>
      </AdminField>
    </div>
  );
}

/** One of a row's buttons. Its spoken name also says which row it acts on. */
function RowButton({ does, row, ...button }) {
  return (
    <Button type="button" size="sm" variant="outline" aria-label={`${does}: ${row}`} {...button}>
      {does}
    </Button>
  );
}

export default function TrackerEditor({ rows, onChange }) {
  const setRow = (rowId, patch) =>
    onChange(rows.map((row) => (row.rowId === rowId ? { ...row, ...patch } : row)));
  return (
    <fieldset className="space-y-3 rounded-lg border border-border p-3">
      <legend className="px-1 text-sm font-medium">Submission tracker</legend>
      {rows.length === 0 && (
        <p className="text-sm text-muted-foreground">Not submitted anywhere yet.</p>
      )}
      {rows.map((row, index) => {
        const name = `Tracker row ${index + 1}`;
        return (
          <div
            key={row.rowId}
            role="group"
            aria-label={name}
            className="space-y-2 rounded-md border border-border p-3"
          >
            <RowBoxes row={row} set={(patch) => setRow(row.rowId, patch)} />
            <div className="flex flex-wrap gap-2">
              <RowButton
                does="Move up"
                row={name}
                disabled={index === 0}
                onClick={() => onChange(moveRow(rows, index, -1))}
              />
              <RowButton
                does="Move down"
                row={name}
                disabled={index === rows.length - 1}
                onClick={() => onChange(moveRow(rows, index, 1))}
              />
              <RowButton
                does="Remove"
                row={name}
                onClick={() => onChange(rows.filter(({ rowId }) => rowId !== row.rowId))}
              />
            </div>
          </div>
        );
      })}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={rows.length >= PROFILE_LIMITS.trackerRows}
        onClick={() => onChange(withNewRow(rows))}
      >
        Add a submission
      </Button>
    </fieldset>
  );
}
