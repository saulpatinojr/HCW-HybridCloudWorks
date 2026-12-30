/** What the two sign-ins on this tab share: a numbered step, a line to copy, and the card each account has. */
import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { copyText } from '@/lib/clipboard';

/** The card of one Microsoft account: what it is, what HCW does with it, and what stands below that. */
export function AccountCard({ id, title, about, actions = null, children }) {
  return (
    <section aria-labelledby={id} className="rounded-xl border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 basis-60">
          <h2 id={id} className="type-section-title m-0 scroll-mt-24">
            {title}
          </h2>
          <p className="m-0 mt-1 text-muted-foreground">{about}</p>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export function CopyButton({ text, children }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={async () => setCopied(await copyText(text))}
    >
      <span role="status">{copied ? 'Copied' : children}</span>
    </Button>
  );
}

export function Step({ number, title, children }) {
  return (
    <li className="flex gap-4">
      <span
        aria-hidden="true"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground"
      >
        {number}
      </span>
      <div className="min-w-0 flex-1 space-y-3">
        <h3 className="type-card-title m-0">{title}</h3>
        {children}
      </div>
    </li>
  );
}

/** A command to run elsewhere, with a button that copies it. */
export function CommandLine({ children }) {
  return (
    <>
      <pre className="m-0 whitespace-pre-wrap break-words rounded-lg bg-low p-4 text-sm">
        <code>{children}</code>
      </pre>
      <CopyButton text={children}>Copy the line</CopyButton>
    </>
  );
}
