import React, { useEffect, useRef, useState } from 'react';
import { UploadCloud, Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { postJSON } from '@/lib/api';
import { toneClasses } from '@/lib/status';
import { publishSummary } from './publishSnapshotSummary';

/**
 * Triggers the publishSnapshot Azure Function, which snapshots both the
 * certifications and speakerevents content containers into _snapshots/
 * documents. The Certifications page and the Speaking page render the newer of
 * those documents and the JSON baked into the last deploy, so visitors see
 * new content without a full site redeploy (ADR 0033, Spotlight slice).
 *
 * `onPublished(result)` is called after a publish lands, so a page showing
 * the snapshot (the two Publishing tabs) can re-read it. `label` is the idle
 * text: the Certifications Hub calls it "Update Cert Catalog" in its header
 * (owner request 2026-10-05); the Speaking Events tab keeps the default.
 *
 * Race-safety: the in-flight guard is a ref checked before any await — the
 * disabled attribute only takes effect after the re-render the first click
 * causes, so a fast double click used to send two publishes. The "Published"
 * flash is a timer that is cleared on unmount, so it never sets state on a
 * component that has gone.
 *
 * `describedBy` is the id of a line on the page that says what a publish
 * does, so a screen reader reads it with the button.
 */
export default function PublishSnapshotButton({
  onPublished,
  label = 'Publish snapshot',
  describedBy,
} = {}) {
  const { toast } = useToast();
  const [state, setState] = useState('idle'); // idle | publishing | done
  const inFlight = useRef(false);
  const resetTimer = useRef(null);

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    []
  );

  const handlePublish = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setState('publishing');
    try {
      const result = await postJSON('publishSnapshot', {});
      setState('done');
      toast({ title: 'Snapshot published', description: publishSummary(result) });
      onPublished?.(result);
      if (resetTimer.current) clearTimeout(resetTimer.current);
      resetTimer.current = setTimeout(() => {
        resetTimer.current = null;
        setState('idle');
      }, 3000);
    } catch (err) {
      setState('idle');
      toast({ title: 'Publish failed', description: err.message, variant: 'destructive' });
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={handlePublish}
      disabled={state !== 'idle'}
      aria-describedby={describedBy}
      className={state === 'done' ? `${toneClasses('ok').border} ${toneClasses('ok').text}` : ''}
    >
      {state === 'publishing' && <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />}
      {state === 'done' && <Check className="h-4 w-4 mr-1.5" />}
      {state === 'idle' && <UploadCloud className="h-4 w-4 mr-1.5" />}
      {state === 'publishing' && 'Publishing…'}
      {state === 'done' && 'Published'}
      {state === 'idle' && label}
    </Button>
  );
}
