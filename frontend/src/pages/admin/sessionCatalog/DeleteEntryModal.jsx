/**
 * "Delete this entry?" with the sessions that are based on it (#2451). The
 * list is a warning, not a refusal: deleting stays the owner's choice. The
 * later sessions keep the link and the title they stored, but it opens
 * nothing any more, so the dialog suggests retiring the entry instead.
 *
 * It is drawn only while it is open, so each opening checks again.
 */
import React, { useEffect, useState } from 'react';
import ConfirmModal from '@/components/admin/ConfirmModal';
import { readEntriesBasedOn } from './basedOnEntries';

export const CHECKING = 'Checking whether another session is based on this one…';
export const CHECK_FAILED =
  'The page could not check whether another session is based on this one. If one is, its link will open nothing after this.';

function Warning({ entries, failed }) {
  if (failed) return <p role="alert">{CHECK_FAILED}</p>;
  if (!entries) return <p role="status">{CHECKING}</p>;
  if (entries.length === 0) return <p role="status">No other session is based on this one.</p>;
  return (
    <div role="alert" className="space-y-2">
      <p className="font-medium">Sessions based on this one:</p>
      <ul className="ml-4 list-disc">
        {entries.map((entry) => (
          <li key={entry.catalogId} className="break-words">
            {entry.title || entry.catalogId}
          </li>
        ))}
      </ul>
      <p>
        They keep its title, but their link will open nothing. To keep it, press Cancel, then Edit,
        and set the Catalog status to retired.
      </p>
    </div>
  );
}

export default function DeleteEntryModal({ catalogId, onConfirm, onCancel }) {
  const [state, setState] = useState({ entries: null, failed: false });
  useEffect(() => {
    let live = true;
    (async () => {
      let next;
      try {
        next = { entries: await readEntriesBasedOn(catalogId), failed: false };
      } catch {
        next = { entries: null, failed: true };
      }
      if (live) setState(next);
    })();
    return () => {
      live = false;
    };
  }, [catalogId]);

  return (
    <ConfirmModal
      open
      title="Delete this entry?"
      description="The entry, its session profile, its sheet PDF and its change log are removed from the catalog. This cannot be undone from this page."
      preview={
        <div className="text-sm">
          <Warning entries={state.entries} failed={state.failed} />
        </div>
      }
      confirmLabel="Delete"
      confirmDisabled={!state.entries && !state.failed}
      destructive
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
