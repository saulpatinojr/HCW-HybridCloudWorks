/**
 * "Bring back old pictures" on the Image Gallery (owner-approved 2026-12-24).
 *
 * The move to Azure put some of the older pictures in private storage, where no page can show
 * them. The server copies the ones the gallery and the public pages still name, a batch at a
 * time (POST cms/images/recover). A copy is public, so the box says so before it starts.
 */
import React, { useState } from 'react';
import { ImageUp } from 'lucide-react';
import RoleGate from '@/components/admin/RoleGate';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { recoverOldPictures } from '@/lib/recoverOldPictures';
import { reason } from './galleryPageModel';

const NOT_ON_THE_SERVER_YET =
  'This needs a server update that is not live yet. Nothing was changed. Try again after the next server deploy.';

const failureText = (err) =>
  [404, 405].includes(err?.status)
    ? NOT_ON_THE_SERVER_YET
    : `Stopped: ${reason(err)} Press Start to carry on.`;

/** The pictures of one outcome, by title, with what to do about them. */
function TitleList({ heading, advice, titles }) {
  if (titles.length === 0) return null;
  return (
    <div className="space-y-1">
      <p className="font-medium">
        {heading}: {titles.length}
      </p>
      <p className="text-muted-foreground">{advice}</p>
      <ul className="max-h-40 list-disc space-y-0.5 overflow-y-auto pl-5">
        {titles.map((title, index) => (
          <li key={`${title}-${index}`} className="[overflow-wrap:anywhere]">
            {title}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Outcome({ result, running }) {
  if (!result) return null;
  return (
    <div className="space-y-3 text-sm">
      <p role="status">
        {running && `Looked at ${result.looked} of ${result.total}. `}
        {result.copied} brought back, {result.alreadyThere} already there, {result.notFound.length}{' '}
        not found.
        {!running && result.next && ' There are more: press Start to carry on.'}
      </p>
      <TitleList
        heading="Not found"
        advice="No copy exists. Open the picture and press Replace file, or move it to trash."
        titles={result.notFound}
      />
      <TitleList
        heading="Not copied"
        advice="The file is there but was not copied. It may not be a picture, be over 15 MB, or share its name with another."
        titles={result.notCopied}
      />
    </div>
  );
}

/** @param {{ onRecovered: () => void }} props called when a run ends, to reload the listing */
export default function RecoverPictures({ onRecovered }) {
  const [open, setOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const start = async () => {
    setRunning(true);
    setError('');
    try {
      setResult(await recoverOldPictures(setResult, result?.next || ''));
    } catch (err) {
      setError(failureText(err));
    } finally {
      setRunning(false);
      onRecovered();
    }
  };

  return (
    <>
      <RoleGate minRole="publisher" reason="Bringing back pictures needs the publisher role.">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() => setOpen(true)}
        >
          <ImageUp className="h-3.5 w-3.5" aria-hidden="true" /> Bring back old pictures
        </Button>
      </RoleGate>
      <Dialog open={open} onOpenChange={(next) => !running && setOpen(next)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Bring back old pictures</DialogTitle>
            <DialogDescription>
              Some older pictures are in private storage, so they show &quot;Missing file&quot;.
              This copies the ones the gallery or a published page uses to where the site can show
              them. A copied picture is public: anyone with its address can open it. Pictures in
              Trash are left out, and nothing is deleted or overwritten.
            </DialogDescription>
          </DialogHeader>
          <Outcome result={result} running={running} />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={running}
              onClick={() => setOpen(false)}
            >
              Close
            </Button>
            <Button type="button" disabled={running} onClick={start}>
              {running ? 'Working…' : 'Start'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
