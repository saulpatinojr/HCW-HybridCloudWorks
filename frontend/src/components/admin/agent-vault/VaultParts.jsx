/**
 * What the Agent vault page's tabs share (ADR 0057): a note's text on
 * screen, a note opened over the page, and the page's one write runner.
 */
import React, { useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import EmptyState from '@/components/admin/shared/EmptyState';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import useWriteGuard from '@/components/admin/shared/useWriteGuard';
import { useToast } from '@/components/ui/use-toast';
import { readVaultNote } from '@/lib/agentVault';
import { noteParts } from './vaultView';

/** A note as words. An agent wrote it, so no HTML and no pictures from elsewhere. */
export function NoteText({ children }) {
  return (
    <div className="prose prose-sm max-w-prose break-words dark:prose-invert">
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={['img']}>
        {children || '*This note is empty.*'}
      </ReactMarkdown>
    </div>
  );
}

const describeNoteError = (error) => error?.message || 'The note could not be read.';

/** One note, read each time it is opened. */
export function useVaultNote(path) {
  const load = useCallback(() => readVaultNote(path), [path]);
  return useGuardedLoad(load, { empty: null, describeError: describeNoteError });
}

/** The note's body once it is read; a spinner or the reason until then. */
export function NoteGate({ read, children }) {
  if (read.error) {
    return (
      <EmptyState
        compact
        variant="error"
        title="This note could not be read"
        description={read.error}
        onRetry={read.refresh}
      />
    );
  }
  if (!read.loaded) {
    return (
      <div className="flex justify-center py-12" role="status" aria-label="Reading the note">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  return children(read.data);
}

function OpenNote({ path }) {
  const read = useVaultNote(path);
  return <NoteGate read={read}>{(note) => <NoteText>{note.body}</NoteText>}</NoteGate>;
}

/** One note over the page. Closed when `path` is null. */
export function NoteDialog({ path, onClose }) {
  const { name, folder } = noteParts(path ?? '');
  return (
    <Dialog open={path !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="break-words">{name}</DialogTitle>
          <DialogDescription>{folder}</DialogDescription>
        </DialogHeader>
        {path && <OpenNote key={path} path={path} />}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The page's writes. `run(id, work, success)` ignores a second press while the
 * first is out, says what happened, and answers the result or null.
 */
export function useVaultWrite() {
  const { toast } = useToast();
  const { busyIds, claim, release } = useWriteGuard();
  const run = useCallback(
    async (id, work, success) => {
      if (!claim(id)) return null;
      try {
        const answer = await work();
        toast({ title: 'Saved', description: success });
        return answer;
      } catch (error) {
        toast({
          title: 'This was not saved',
          description: error?.message || 'The server did not answer. Try again.',
          variant: 'destructive',
        });
        return null;
      } finally {
        release(id);
      }
    },
    [claim, release, toast]
  );
  return { busyIds, run };
}
