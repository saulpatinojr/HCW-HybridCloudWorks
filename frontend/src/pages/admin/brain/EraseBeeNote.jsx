import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ConfirmModal from '@/components/admin/ConfirmModal';
import { beeApi } from '@/lib/brainApi';
import ErrorNote from './ErrorNote';

/** A note that came from the owner's Bee, by its id (functions/src/lib/brain/model.js BEE_NOTE). */
export const isBeeNote = (id) => /^bee-(voice|talk)-[0-9a-f]{40}$/.test(id || '');

/** "Delete for good" on a Bee note (ADR 0058): the note, its history and its search entry. */
export default function EraseBeeNote({ id, onErased }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function erase() {
    setBusy(true);
    setError('');
    try {
      await beeApi.erase(id);
      setAsking(false);
      onErased();
    } catch (err) {
      setAsking(false);
      setError(`${err.message} Press Delete for good again to finish.`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      {error && <ErrorNote>{error}</ErrorNote>}
      <Button variant="outline" className="text-destructive" onClick={() => setAsking(true)}>
        <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
        Delete for good
      </Button>
      <ConfirmModal
        open={asking}
        destructive
        busy={busy}
        busyLabel="Deleting…"
        title="Delete this note for good?"
        description="The note, its history, its recovery copies and its search entry are removed, and Bee does not bring it back. You can’t undo this. If Obsidian has the note, its next sync moves the file to the trash there. A draft you made from it stays. The original in the Bee app is separate."
        confirmLabel="Delete for good"
        onConfirm={erase}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}
