/** One short list of the captures window (#2476), and one capture in it. */
import React, { useId } from 'react';
import { Button } from '@/components/ui/button';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { authorshipWords, kindWords, reasonWords, tagWords } from './captureWords';
import { beeTime } from './beeParts';
import MakeNote from './MakeNote';

/** Why it stands where it does: the reason, then each tag with its words, or the area it might be. */
function Decision({ item }) {
  const { status, reason, tags, why, proposedTerms } = item;
  if (status === 'received') {
    return <p className="text-sm text-muted-foreground">The router has not decided this one.</p>;
  }
  return (
    <div className="space-y-2 text-sm">
      <p>{reasonWords(reason)}</p>
      {tags.length > 0 && (
        <p className="break-words text-muted-foreground">
          Tags: {tags.map((tag) => tagWords(tag, why)).join('; ')}
        </p>
      )}
      {proposedTerms.length > 0 && (
        <p className="break-words text-muted-foreground">
          It may be about: {proposedTerms.join(', ')}
        </p>
      )}
    </div>
  );
}

/** The buttons a capture has: its note, or the one thing that can be done with it here. `describedBy` is the id of its words. */
function Actions({ item, describedBy, busy, asked, onOpen, onRescue, onRouteAgain }) {
  const { receiptId, status, noteId, relatedNoteId } = item;
  return (
    <div className="flex flex-wrap gap-2">
      {noteId && (
        <Button
          size="sm"
          variant="outline"
          aria-describedby={describedBy}
          onClick={() => onOpen(noteId)}
        >
          Open the note
        </Button>
      )}
      {relatedNoteId && (
        <Button
          size="sm"
          variant="outline"
          aria-describedby={describedBy}
          onClick={() => onOpen(relatedNoteId)}
        >
          Open the related note
        </Button>
      )}
      {status === 'dropped' && (
        <Button
          size="sm"
          variant="outline"
          aria-describedby={describedBy}
          disabled={busy}
          onClick={() => onRescue(receiptId)}
        >
          Rescue
        </Button>
      )}
      {status === 'received' && (
        <Button
          size="sm"
          variant="outline"
          aria-describedby={describedBy}
          disabled={busy || asked}
          onClick={() => onRouteAgain(receiptId)}
        >
          {asked ? 'Asked' : 'Route again'}
        </Button>
      )}
    </div>
  );
}

function Capture({ item, ...actions }) {
  const words = useId();
  return (
    <li className="space-y-3 rounded-xl border bg-card p-4 md:p-6">
      <p className="text-sm text-muted-foreground">
        {[
          beeTime(item.receivedAt),
          kindWords(item.kind),
          `Sent by ${item.sentBy}`,
          authorshipWords(item.authorship),
        ].join(' · ')}
      </p>
      <p id={words} className="whitespace-pre-wrap break-words">
        {item.text}
        {item.cut && '…'}
      </p>
      {item.url && (
        <a className="block break-all underline" href={item.url} target="_blank" rel="noreferrer">
          {item.url}
        </a>
      )}
      <Decision item={item} />
      <Actions item={item} describedBy={words} {...actions} />
      {item.status === 'proposed' && <MakeNote item={item} describedBy={words} {...actions} />}
    </li>
  );
}

/**
 * `list` is `{ items, more }`; `empty` is said when there is none; `children`
 * is what the question mark beside the title says. The rest are the panel's
 * state and actions.
 */
export default function CaptureList({ title, list, empty, asked, children, ...actions }) {
  return (
    <section className="space-y-3" aria-label={title}>
      <SectionHeading as="h3" title={title}>
        {children}
      </SectionHeading>
      <ul className="space-y-3">
        {list.items.map((item) => (
          <Capture
            key={item.receiptId}
            item={item}
            asked={asked.includes(item.receiptId)}
            {...actions}
          />
        ))}
        {!list.items.length && (
          <li className="rounded-xl bg-low p-4 text-muted-foreground md:p-6">{empty}</li>
        )}
      </ul>
      {list.more && (
        <p className="text-sm text-muted-foreground">
          The newest {list.items.length} are shown. There are more.
        </p>
      )}
    </section>
  );
}
