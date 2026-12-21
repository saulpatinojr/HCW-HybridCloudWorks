/**
 * useAgenticWrite — one guarded write on the Agentic AI card: a second press
 * while the first request is out is ignored (useWriteGuard), a refusal is a
 * toast in plain words (refusalSentence), an older server says so, and the
 * card is read again afterwards.
 */
import { useCallback } from 'react';
import { useToast } from '@/components/ui/use-toast';
import useWriteGuard from '@/components/admin/shared/useWriteGuard';
import { refusalSentence } from '@/lib/agenticApi';

export default function useAgenticWrite(refresh) {
  const { toast } = useToast();
  const { busyIds, claim, release } = useWriteGuard();

  /** Runs `work` under `id`; resolves to its answer, or undefined when it did not run or failed. */
  const run = useCallback(
    async (id, work, { done, failedTitle = 'Nothing was changed' } = {}) => {
      if (!claim(id)) return undefined;
      try {
        const answer = await work();
        done?.(answer);
        return answer;
      } catch (err) {
        toast({
          title: failedTitle,
          description: refusalSentence(err),
          variant: 'destructive',
        });
        return undefined;
      } finally {
        release(id);
        refresh?.();
      }
    },
    [claim, release, refresh, toast]
  );

  return { busyIds, run, toast };
}
