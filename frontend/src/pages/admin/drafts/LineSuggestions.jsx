/** What the AI button beside Title and Subtitle looks like, and the lines it brings back. */
import React from 'react';
import { Check, Loader2, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';

const buttonId = (field) => `suggest-${field}`;

export function SuggestButton({ field, suggestions }) {
  const { busy, ask } = suggestions;
  const label = `AI: suggest a new ${field}`;
  return (
    // `aria-disabled`, not switched off, so the keyboard's place is kept while it works.
    <Button
      id={buttonId(field)}
      type="button"
      size="sm"
      variant="ghost"
      className="h-7 gap-1 px-2 text-xs text-primary"
      aria-label={label}
      title={label}
      aria-disabled={busy || undefined}
      onClick={ask}
    >
      {busy ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : (
        <Sparkles className="h-4 w-4" aria-hidden="true" />
      )}
      AI
    </Button>
  );
}

function Line({ text, note, picked, onPick }) {
  return (
    <li>
      <button
        type="button"
        aria-pressed={picked}
        onClick={onPick}
        className="flex w-full items-start gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Check
          className={`mt-0.5 h-4 w-4 shrink-0 text-primary ${picked ? '' : 'invisible'}`}
          aria-hidden="true"
        />
        <span className="min-w-0 [overflow-wrap:anywhere]">
          {text}
          {note && <span className="text-xs text-muted-foreground"> ({note})</span>}
        </span>
      </button>
    </li>
  );
}

/** The owner's own line first, then the suggestions; a press puts one in the box. */
export function SuggestionList({ field, value, suggestions, onPick }) {
  const { busy, ask, offer, problem, close } = suggestions;
  const done = () => {
    close();
    // The pressed button goes away with the list, so the keyboard's place moves to the AI button.
    document.getElementById(buttonId(field))?.focus();
  };
  return (
    <>
      {/* Always on the page: a screen reader misses a region that appears with its words. */}
      <p aria-live="polite" className="sr-only">
        {busy && `Writing a new ${field}.`}
        {!busy && offer && `Suggestions for the ${field} are ready.`}
      </p>
      {problem && (
        <p role="alert" className="mb-0 mt-1 text-xs text-bad">
          {problem}
        </p>
      )}
      {offer && (
        <div
          role="group"
          aria-label={`Suggestions for the ${field}`}
          className="mt-2 space-y-1 rounded-md border bg-background p-2"
        >
          <ul className="mb-0 list-none space-y-0.5 pl-0">
            {offer.mine && (
              <Line
                text={offer.mine}
                note="yours"
                picked={value === offer.mine}
                onPick={() => onPick(offer.mine)}
              />
            )}
            {offer.options.map((line) => (
              <Line key={line} text={line} picked={value === line} onPick={() => onPick(line)} />
            ))}
          </ul>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-disabled={busy || undefined}
              onClick={ask}
            >
              {busy ? 'Writing…' : 'Try again'}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={done}>
              Done
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
