/**
 * The parts of the Old article store card that delete: the tick on a group,
 * the tick on a record, and the bar with the button and its question.
 */
import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ConfirmModal from '@/components/admin/ConfirmModal';
import { canTick } from './useOldArticlesDelete';
import { recordTitle } from './oldArticlesWords';

const TICK = 'h-4 w-4 shrink-0 cursor-pointer';
/** Titles named in the question; the rest are counted. */
const TITLES_NAMED = 10;

export function TickGroup({ group, answer, removal }) {
  const open = (group.records || []).filter((record) => canTick(answer, record));
  // One that an article still names is ticked by hand only.
  const plain = open.filter((record) => !record.linked);
  if (!open.length) return null;
  const linked = open.length - plain.length;
  return (
    <div className="pb-2 text-sm">
      {plain.length ? (
        <label className="flex min-h-[var(--touch)] cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            className={TICK}
            checked={plain.every((record) => removal.ticked.has(record.id))}
            disabled={removal.busy}
            onChange={(event) => removal.tick(plain, event.target.checked)}
          />
          Select all {plain.length} in this group
        </label>
      ) : null}
      {linked ? (
        <p className="text-muted-foreground">
          {linked} still linked from an article: select {linked === 1 ? 'it' : 'them'} one by one.
        </p>
      ) : null}
    </div>
  );
}

export function TickRecord({ record, answer, removal }) {
  if (!canTick(answer, record)) return null;
  return (
    <input
      type="checkbox"
      className={`${TICK} mt-1`}
      aria-label={`Select ${recordTitle(record)}`}
      checked={removal.ticked.has(record.id)}
      disabled={removal.busy}
      onChange={(event) => removal.tick([record], event.target.checked)}
    />
  );
}

function Titles({ records }) {
  const more = records.length - TITLES_NAMED;
  return (
    <ul className="max-h-60 list-disc space-y-1 overflow-y-auto pl-5 text-sm [overflow-wrap:anywhere]">
      {records.slice(0, TITLES_NAMED).map((record) => (
        <li key={record.id}>{recordTitle(record)}</li>
      ))}
      {more > 0 ? <li>and {more} more</li> : null}
    </ul>
  );
}

export function DeleteBar({ removal }) {
  const [asking, setAsking] = useState(false);
  const { chosen, busy, message } = removal;
  const many = `${chosen.length} ${chosen.length === 1 ? 'record' : 'records'}`;
  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="old-articles-delete">
      <Button
        type="button"
        size="sm"
        variant="destructive"
        disabled={busy || !chosen.length}
        onClick={() => setAsking(true)}
      >
        <Trash2 className="mr-1 h-4 w-4" aria-hidden="true" />
        {chosen.length ? `Delete ${many}` : 'Delete selected'}
      </Button>
      <span role="status" className="text-sm text-muted-foreground">
        {message || (chosen.length ? '' : 'Open a group and select the records to delete.')}
      </span>
      <ConfirmModal
        open={asking}
        title={`Delete ${many} for good?`}
        description="There is no trash for the old store, so this page cannot bring them back. Your articles and pictures are not touched."
        preview={<Titles records={chosen} />}
        confirmLabel={`Delete ${many}`}
        onConfirm={() => {
          setAsking(false);
          removal.run();
        }}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}
