/**
 * Archive a live page, with ten seconds to change your mind (AP-F13, #937).
 *
 * Until 2026-10-15 the row's button was Delete Live Page: one confirm, then
 * `softDeleteLivePage` took the page off the site and stamped it for a
 * cleanup nothing in the API ever ran. Archive is the same first step —
 * `published → archived` through the shared transitions (ADR 0033 §2), so the
 * server writes the audit row and clears every public gate — and the toast it
 * raises carries Undo, the edge back (`archived → published`), for
 * UNDO_WINDOW_MS. After that the page is on the Editor's Archive board, where
 * Restore to live and Delete permanently are explicit.
 *
 * No confirm dialog: the undo is the safety, and a dialog in front of a
 * reversible action trains the hand to click through it. An archived row's
 * key is remembered so it leaves the list without a refetch, and comes back
 * the same way when Undo succeeds. The key is the row's live URL, or where it
 * came from and its id for a row with no web address (liveItems.js
 * liveRowKey), so such a row leaves the list too. Archive itself never needs
 * the address: the transition is sent for the record's id (archiveTargetId).
 *
 * Undo is sent once per target. While its request is in flight the toast's
 * action is disabled and further clicks return early: a second
 * `archived → published` would meet `published`, which has no edge to
 * itself, and its 400 would read "Undo failed" after the first succeeded.
 *
 * A legacy blog linked to the page is carried by the server, both ways: the
 * transition archives every linked `blogs` document the site serves and its
 * Undo brings back exactly those (lib/cms/content-update.js).
 *
 * Archive needs the publisher role, as the Delete it replaced did: taking a
 * page off the public site is a publisher's action, and the API refuses an
 * editor's `published → archived` (content-update.js), as it refuses the
 * edge back. The refusal is shown under the list like any other.
 *
 * Not every live row can be archived. Live Pages lists every `Live: true`
 * document, and a live page can be in `editing` (sent back to the editor
 * while it stays up) or another status with no edge to `archived`; the API
 * answers that with a 400. So the button is offered only where the
 * transition table has the edge (ARCHIVABLE_STATUSES), and elsewhere it is
 * disabled with a title saying why.
 */
import React, { useCallback, useRef, useState } from 'react';
import { ToastAction } from '@/components/ui/toast';
import { toast } from '@/components/ui/use-toast';
import { useContentTransitions } from '@/pages/admin/queue/useContentTransitions';
import { ARCHIVED_STATUS } from '@/pages/admin/editor-list/editorItems';
import { contentStatusInfo } from '@/lib/status';
import { getTitle, liveRecordKey, liveRowKey } from './liveItems';

/** How long the Undo stays offered. use-toast.js caps a duration at 30 s. */
export const UNDO_WINDOW_MS = 10_000;

/**
 * The contentStatus values the API archives from, as the API reads them:
 * VALID_TRANSITIONS (functions/src/lib/cms/content-status.js) gives
 * `archived` as a next step of `published` and `rejected` only, after the
 * three legacy `published_*` spellings are normalized
 * (content-update-validation.js). Matched exactly, as the server matches
 * them. useLivePageArchive.test.jsx reads the server's table and holds this
 * list to it.
 */
export const ARCHIVABLE_STATUSES = Object.freeze([
  'published',
  'published_blog',
  'published_news',
  'published_both',
  'rejected',
]);

export const NO_CONTENT_RECORD_REASON =
  'A legacy page with no content record cannot be archived here';

/**
 * Why a row cannot be archived, or '' when it can. A legacy blog row is
 * judged by its target, not its own status: the content record behind it is
 * what the transition moves, and its status is not on the row, so the API
 * decides for it as before.
 */
export function archiveBlockedReason(item) {
  if (!archiveTargetId(item)) return NO_CONTENT_RECORD_REASON;
  if (item.__source !== 'content') return '';
  if (ARCHIVABLE_STATUSES.includes(item.contentStatus)) return '';
  const raw = String(item.contentStatus || '');
  const { id, label } = contentStatusInfo(raw);
  // The badge reads `Published` and `published_live` as published; the API
  // does not, and "this one is Published" would contradict itself.
  if (id === 'published' || id === 'rejected') {
    return `This page’s status is written “${raw}”, which Archive does not accept. Open Editor to move it on first.`;
  }
  return `Only a published or rejected page can be archived; this one is ${label}. Open Editor to move it on first.`;
}

/**
 * The content record an archive acts on: the row itself for a content
 * record (that is the document `live=true` listed), the content a legacy
 * blog points at — or nothing, for a legacy page with no content behind it,
 * which the row then cannot archive.
 */
export function archiveTargetId(item) {
  if (item?.__source === 'content') return item.id || '';
  return item?.sourceContentId || item?.publishedContentId || '';
}

/** The toast's Undo: offered, or disabled while its request is in flight. */
function undoAction({ pending, onClick }) {
  return (
    <ToastAction
      altText="Undo and put the page back on the site"
      disabled={pending}
      onClick={onClick}
    >
      {pending ? 'Undoing…' : 'Undo'}
    </ToastAction>
  );
}

/**
 * Archive a live page with an Undo toast (see the header): the row in flight,
 * the rows taken off locally, the last refusal, and why the API would refuse a
 * row.
 */
export function useLivePageArchive() {
  const transitions = useContentTransitions();
  const [archivingId, setArchivingId] = useState('');
  const [locallyArchivedKeys, setLocallyArchivedKeys] = useState({});
  // The targets whose Undo is in flight. A ref, not state: the guard must
  // hold for a second click in the same tick, before any re-render.
  const undoing = useRef(new Set());
  // The targets whose Archive is in flight, for the same reason: the button's
  // disabled state lands only after a re-render, and a second post in the
  // same tick would meet `archived`, which has no edge to itself, and show
  // "Archive failed" under a page that was archived (CodeRabbit on #1193).
  const archiving = useRef(new Set());

  const remember = useCallback((key, archived) => {
    if (key) setLocallyArchivedKeys((prev) => ({ ...prev, [key]: archived }));
  }, []);

  const undo = useCallback(
    async (item, targetId, handle, onUndo) => {
      if (undoing.current.has(targetId)) return;
      undoing.current.add(targetId);
      handle.update({ action: undoAction({ pending: true, onClick: onUndo }) });
      let result;
      try {
        result = await transitions.transition({ ...item, id: targetId }, 'published', {
          markLive: true,
          reviewNotes: 'Undo: restored to live from Live Pages',
          label: 'Undo',
        });
      } finally {
        undoing.current.delete(targetId);
      }
      if (result) {
        handle.dismiss();
        remember(liveRowKey(item), false);
        toast({ title: 'Back on the site', description: `${getTitle(item)} is live again.` });
      } else {
        // Refused: the failure is shown under the list, and Undo is offered
        // again while the toast stays.
        handle.update({ action: undoAction({ pending: false, onClick: onUndo }) });
      }
    },
    [remember, transitions]
  );

  /** Marks the row archived and shows the "Archived" toast with its Undo. */
  const offerUndo = useCallback(
    (item, targetId) => {
      remember(liveRowKey(item), true);
      /** This archive's Undo, which passes itself along so a refused Undo can be offered again. */
      const onUndo = () => undo(item, targetId, handle, onUndo);
      const handle = toast({
        title: 'Archived',
        description: `${getTitle(item)} is off the site and on the Archive board.`,
        duration: UNDO_WINDOW_MS,
        action: undoAction({ pending: false, onClick: onUndo }),
      });
    },
    [remember, undo]
  );

  const archiveLivePage = useCallback(
    async (item) => {
      const targetId = archiveTargetId(item);
      if (archiveBlockedReason(item) || archiving.current.has(targetId)) return null;
      archiving.current.add(targetId);
      // By source and id: two rows can share an id (liveItems.js liveRecordKey).
      setArchivingId(liveRecordKey(item));
      let result;
      try {
        result = await transitions.transition({ ...item, id: targetId }, ARCHIVED_STATUS, {
          markLive: false,
          reviewNotes: 'Archived from Live Pages',
          label: 'Archive',
        });
      } finally {
        // Cleared on a throw too, so the row is never left reading "Archiving…".
        archiving.current.delete(targetId);
        setArchivingId('');
      }
      // A refused archive resolves null, which is what the caller is given.
      if (result) offerUndo(item, targetId);
      return result;
    },
    [offerUndo, transitions]
  );

  return {
    archivingId,
    archiveError: Object.values(transitions.errors).find(Boolean) || '',
    locallyArchivedKeys,
    archiveLivePage,
    archiveBlockedReason,
  };
}
