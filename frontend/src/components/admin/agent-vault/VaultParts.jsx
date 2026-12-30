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
import { isUnconfirmed, readVaultNote } from '@/lib/agentVault';
import { noteParts } from './vaultView';

/** The web address a link in a note opens, or null when it is not one. */
function webAddress(href) {
  try {
    const url = new URL(href);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * A link in a note. An agent wrote it, so its words may name one site and open
 * another: the real address stands beside it, and it opens a tab of its own.
 */
function NoteLink({ href, children }) {
  const address = webAddress(href);
  if (!address) return <span>{children}</span>;
  return (
    <>
      <a href={address} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
      {children !== address && <span className="text-muted-foreground"> ({address})</span>}
    </>
  );
}

const NOTE_COMPONENTS = { a: NoteLink };

/** A note as words. An agent wrote it, so no HTML and no pictures from elsewhere. */
export function NoteText({ children }) {
  return (
    <div className="prose prose-sm max-w-prose break-words dark:prose-invert">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        disallowedElements={['img']}
        components={NOTE_COMPONENTS}
      >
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
 * first is out, says what happened, and answers the result or null. `onUnsure`
 * runs when nobody can say whether it was saved.
 */
export function useVaultWrite() {
  const { toast } = useToast();
  const { busyIds, claim, release } = useWriteGuard();
  const run = useCallback(
    async (id, work, success, onUnsure) => {
      if (!claim(id)) return null;
      try {
        const answer = await work();
        toast({ title: 'Saved', description: success });
        return answer;
      } catch (error) {
        const unsure = isUnconfirmed(error);
        toast({
          title: unsure ? 'The save is not confirmed' : 'This was not saved',
          description: error?.message || 'The server did not answer. Try again.',
          variant: 'destructive',
        });
        if (unsure) onUnsure?.();
        return null;
      } finally {
        release(id);
      }
    },
    [claim, release, toast]
  );
  return { busyIds, run };
}
