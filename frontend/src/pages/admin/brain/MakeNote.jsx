/**
 * "Make this a note" for a held capture (#2476). It opens the tags to pick,
 * with the ones the router suggested ticked already. The list comes from the
 * server and holds only tags the vault has, so no new tag is made here. A
 * server that does not send it has no such action yet, and no button is drawn.
 * `describedBy` is the id of the capture's words, so a screen reader says which
 * capture each button is for.
 */
import React, { useId, useState } from 'react';
import { Button } from '@/components/ui/button';

export default function MakeNote({ item, describedBy, noteTags, mostNoteTags, busy, onMakeNote }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState(() => item.tags.filter((tag) => noteTags?.includes(tag)));
  if (!noteTags?.length) return null;
  const full = picked.length >= mostNoteTags;
  const toggle = (tag) =>
    setPicked((old) => (old.includes(tag) ? old.filter((one) => one !== tag) : [...old, tag]));
  return (
    <div className="space-y-3">
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        aria-expanded={open}
        aria-controls={id}
        aria-describedby={describedBy}
        onClick={() => setOpen(!open)}
      >
        Make this a note
      </Button>
      <div id={id} hidden={!open} className="rounded-xl bg-low p-4 md:p-6">
        <fieldset className="space-y-3 text-sm" disabled={busy}>
          <legend>Tags for the note. Pick up to {mostNoteTags}, or none.</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            {noteTags.map((tag) => (
              <label key={tag} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={picked.includes(tag)}
                  disabled={full && !picked.includes(tag)}
                  onChange={() => toggle(tag)}
                />
                {tag}
              </label>
            ))}
          </div>
          <Button
            size="sm"
            aria-describedby={describedBy}
            disabled={busy}
            onClick={() => onMakeNote(item.receiptId, picked)}
          >
            Save the note
          </Button>
        </fieldset>
      </div>
    </div>
  );
}
