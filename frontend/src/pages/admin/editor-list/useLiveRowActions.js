import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useContentTransitions } from '../queue/useContentTransitions';
import { ARCHIVED_STATUS } from './editorItems';

/**
 * Unpublish and Archive for the Editor list's live rows, through the shared
 * transitions (ADR 0033 §2); the server records both, so no client audit row
 * is written here. `onArchived` runs after a successful archive, so the page
 * can read its lists again and the row leaves at once (#2064).
 */
export function useLiveRowActions({ onArchived }) {
  const navigate = useNavigate();
  const [actionId, setActionId] = useState('');
  const [localActionError, setActionError] = useState('');
  const transitions = useContentTransitions();
  const actionError = localActionError || Object.values(transitions.errors).find(Boolean) || '';

  /**
   * Recall an item from the Editor board to the Review Queue, noting in the
   * review the status it left.
   */
  const doUnpublish = async (item) => {
    setActionError('');
    setActionId(item.id);
    const currentStatus = item.contentStatus || '';
    const result = await transitions.recall(item.id, {
      currentStatus,
      reviewNotes: `Unpublished from Editor board (was ${currentStatus || 'unknown'}) - returned to review queue`,
      label: 'Unpublish',
    });
    setActionId('');
    if (result) navigate('/admin/review-queue');
  };

  /** Archive an item from the Editor board through the shared transition, with Live off. */
  const doArchive = async (item) => {
    setActionError('');
    setActionId(item.id);
    const result = await transitions.transition(item, ARCHIVED_STATUS, {
      markLive: false,
      reviewNotes: 'Archived from Editor board',
      label: 'Archive',
    });
    setActionId('');
    if (result) onArchived();
  };

  return { actionId, actionError, doUnpublish, doArchive };
}
