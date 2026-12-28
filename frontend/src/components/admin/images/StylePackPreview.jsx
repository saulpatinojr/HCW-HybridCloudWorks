/**
 * The sample pictures of one version of a style pack, drawn by the server from
 * the pack's own made-up samples. Nothing is saved, and no image model is used.
 */
import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

/** What a picture is, from the slot it would be stored under. */
const nameOf = (slot) =>
  ({ hero: 'Cover', square: 'Square' })[slot] || `Small picture ${slot.replace('mini', '')}`;

/**
 * @param {{
 *   pack: { id: string, name: string, version: string },
 *   load: (id: string, version: string) => Promise<{ pictures: object[] }>,
 *   onClose: () => void,
 * }} props
 */
export default function StylePackPreview({ pack, load, onClose }) {
  const [answer, setAnswer] = useState(null);
  const [error, setError] = useState('');
  const { id, version } = pack;

  useEffect(() => {
    let live = true;
    load(id, version)
      .then((result) => live && setAnswer(result))
      .catch((err) => live && setError(err.message));
    return () => {
      live = false;
    };
    // `load` is made anew on every render of the panel; the pack and version decide what is shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, version]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {pack.name} {version}
          </DialogTitle>
          <DialogDescription>Samples from the pack. Nothing here is saved.</DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="mb-0 text-sm text-destructive">
            {error}
          </p>
        )}
        {!answer && !error && <p className="mb-0 text-sm text-muted-foreground">Drawing…</p>}
        {answer?.pictures.length === 0 && (
          <p className="mb-0 text-sm text-muted-foreground">This pack has no samples.</p>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {answer?.pictures.map(({ slot, width, height, dataBase64 }, index) => (
            <img
              key={`${slot}-${index}`}
              src={`data:image/png;base64,${dataBase64}`}
              alt={`${nameOf(slot)} in ${pack.name}`}
              width={width}
              height={height}
              className="h-auto w-full rounded-lg border border-border"
            />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
