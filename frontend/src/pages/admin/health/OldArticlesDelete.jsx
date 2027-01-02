/**
 * The parts of the Old article store card that delete: the tick on a group,
 * the tick on a record, and the bar with the button and its question.
 */
import React, { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ConfirmModal from '@/components/admin/ConfirmModal';
import { canTick } from './useOldArticlesDelete';
import { groupWords, recordFacts, recordTitle } from './oldArticlesWords';

const TICK = 'h-4 w-4 shrink-0 cursor-pointer';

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

export function TickRecord({ record, answer, removal, describedBy }) {
  if (!canTick(answer, record)) return null;
  return (
    <label className="flex min-h-[var(--touch)] min-w-[var(--touch)] shrink-0 cursor-pointer items-start justify-center pt-1">
      <input
        type="checkbox"
        className={TICK}
        aria-label={`Select ${recordTitle(record)}`}
        aria-describedby={describedBy}
        checked={removal.ticked.has(record.id)}
        disabled={removal.busy}
        onChange={(event) => removal.tick([record], event.target.checked)}
      />
    </label>
  );
}

/** Every record about to go, under the name of its group: one ticked in a closed group is seen here. */
function Chosen({ groups, chosen }) {
  const ids = new Set(chosen.map((record) => record.id));
  return (
    <div className="max-h-72 space-y-3 overflow-y-auto text-sm [overflow-wrap:anywhere]">
      {groups.map((group) => {
        const records = (group.records || []).filter((record) => ids.has(record.id));
        if (!records.length) return null;
        return (
          <div key={group.id}>
            <p className="font-medium">
              {groupWords(group.id).label}: {records.length}
            </p>
            <ul className="list-disc space-y-1 pl-5">
              {records.map((record) => (
                <li key={record.id}>
                  {recordTitle(record)}{' '}
                  <span className="text-muted-foreground">({recordFacts(record)})</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

export function DeleteBar({ removal }) {
  const said = useRef(null);
  const [asking, setAsking] = useState(false);
  const { answer, chosen, busy, message } = removal;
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
      <span ref={said} tabIndex={-1} role="status" className="text-sm text-muted-foreground">
        {message || (chosen.length ? '' : 'Open a group and select the records to delete.')}
      </span>
      <ConfirmModal
        open={asking}
        title={`Delete ${many} for good?`}
        description="There is no trash for the old store, so this page cannot bring them back. To keep a list, press Cancel and then Copy the summary. Your articles and pictures are not touched."
        preview={<Chosen groups={answer.groups} chosen={chosen} />}
        confirmLabel={`Delete ${many}`}
        onConfirm={() => {
          setAsking(false);
          removal.run();
          // The button that opened the question is off now: the progress gets the focus.
          setTimeout(() => said.current?.focus(), 0);
        }}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}
