/**
 * One field of a Session catalog entry, read-only, with a Copy button beside
 * its name. Shared by the entry (EntryView) and its session profile
 * (ProfileView). A field with no text is not drawn.
 */
import React, { useState } from 'react';
import { AlertTriangle, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { copyToClipboard } from './copy';

function CopyButton({ label, text }) {
  const [state, setState] = useState('');
  const run = async () =>
    setState((await copyToClipboard(text)) ? 'Copied' : 'Select and copy by hand');
  return (
    <Button size="sm" variant="ghost" className="gap-1" onClick={run} aria-label={`Copy ${label}`}>
      <Copy className="h-4 w-4" aria-hidden="true" />
      <span aria-live="polite">{state || 'Copy'}</span>
    </Button>
  );
}

/**
 * @param {object} props
 * @param {string} props.label
 * @param {string} props.text what Copy copies, and what is shown unless `children` is given
 * @param {string} [props.note] a short grey note beside the name
 * @param {string} [props.warning] a sentence under the text; it refuses nothing
 * @param {React.ReactNode} [props.children] drawn in place of the plain text
 */
export default function CopyField({ label, text, note, warning, children }) {
  if (!text) return null;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <h3 className="type-card-title text-foreground">
          {label}
          {note && <span className="ml-2 text-sm font-normal text-muted-foreground">{note}</span>}
        </h3>
        <CopyButton label={label} text={text} />
      </div>
      {children ?? (
        <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{text}</p>
      )}
      {warning && (
        <p className="flex items-center gap-1 text-sm text-warn">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" /> {warning}
        </p>
      )}
    </div>
  );
}
