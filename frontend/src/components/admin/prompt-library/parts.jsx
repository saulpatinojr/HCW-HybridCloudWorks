/**
 * The pieces every part of the Prompt Library uses: the Copy button, a prompt
 * shown in full, and the line a part shows when it could not be read.
 */
import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { copyText } from '@/lib/clipboard';

/** What the button says after a press, by the text it was pressed for. */
const NOTES = { copied: 'Copied', failed: 'Select it and copy by hand' };

/** Copies `text`. A changed text asks for a new press, so "Copied" is never about older words. */
export function CopyButton({ text, name }) {
  const [last, setLast] = useState({ text: null, note: '' });
  const note = last.text === text ? last.note : '';
  const Icon = note === 'copied' ? Check : Copy;
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="gap-1"
      aria-label={`Copy ${name}`}
      onClick={async () => setLast({ text, note: (await copyText(text)) ? 'copied' : 'failed' })}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
      <span aria-live="polite">{NOTES[note] || 'Copy'}</span>
    </Button>
  );
}

/** A prompt as it is, in a box that scrolls and that the keyboard can reach. */
export function PromptText({ name, children }) {
  return (
    <pre
      role="region"
      tabIndex={0}
      aria-label={name}
      className="m-0 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-border bg-muted p-3 font-sans text-sm"
    >
      {children}
    </pre>
  );
}

/** Why a part is not here. The other parts are not affected. */
export function PartError({ children }) {
  return (
    <p role="alert" className="mb-0 text-sm text-destructive">
      {children}
    </p>
  );
}

export function PartNote({ children }) {
  return <p className="mb-0 text-sm text-muted-foreground">{children}</p>;
}
