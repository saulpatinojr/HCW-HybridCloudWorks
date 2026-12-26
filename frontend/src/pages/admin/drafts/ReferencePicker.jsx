/**
 * The pages the article could name. Nothing is ticked to begin with, and a
 * page reaches the article only when the owner ticks it and presses the
 * button; it is then text in the body like any other, saved with Save.
 */
import React, { useId, useState } from 'react';
import { ExternalLink, Link2, Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import LinkedSentence from '@/components/admin/shared/LinkedSentence';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  ORIGIN_WORDS,
  addFurtherReading,
  isIn,
  linksIn,
  pastedLinks,
  webLink,
} from './writerModel';

function Reference({ reference, ticked, present, disabled, onToggle }) {
  const { url, title, origin, works, problem } = reference;
  return (
    <li className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-1 shrink-0"
        aria-label={title || url}
        checked={ticked}
        disabled={disabled || present}
        onChange={onToggle}
      />
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <a href={url} target="_blank" rel="noopener noreferrer" className="underline">
          {title || url}
          <ExternalLink className="ml-1 inline h-3 w-3" />
        </a>
        <p className="mb-0 text-xs text-muted-foreground">
          {present ? 'Already in the article' : ORIGIN_WORDS[origin] || ''}
          {!works && (
            <span className="text-warn"> · {problem} Open it yourself before you use it.</span>
          )}
        </p>
      </div>
    </li>
  );
}

/**
 * @param {{
 *   references: object[], note: string|null, body: string,
 *   working: boolean,   a search is running now
 *   blocked: string,    why a search cannot start, or ''
 *   locked: boolean,    the article cannot be changed now
 *   pasted: string, onPasted: (text: string) => void,   kept by the page
 *   onFind: (links: string[]) => void,
 *   onBody: (body: string) => void,
 * }} props
 */
export default function ReferencePicker({
  references: listed,
  note,
  body,
  working,
  blocked,
  locked,
  pasted,
  onPasted,
  onFind,
  onBody,
}) {
  const pasteId = useId();
  // The list and its button name the line above them, and the Find button
  // names the reason it is switched off, each only while its line is drawn.
  const tickHintId = `${pasteId}-tick-hint`;
  const blockedId = `${pasteId}-blocked-hint`;
  const problemId = `${pasteId}-error`;
  const [ticked, setTicked] = useState([]);
  const [message, setMessage] = useState('');
  const { links, problem } = pastedLinks(pasted);
  const present = linksIn(body);
  const references = listed.filter(({ url }) => webLink(url));
  const chosen = references.filter(({ url }) => ticked.includes(url) && !isIn(present, url));

  const toggle = (url) =>
    setTicked((prev) =>
      prev.includes(url) ? prev.filter((other) => other !== url) : [...prev, url]
    );
  const add = () => {
    const result = addFurtherReading(body, chosen);
    if (result.problem) {
      setMessage(result.problem);
      return;
    }
    onBody(result.body);
    setTicked([]);
    setMessage('Added under "Further reading" at the end of the article. Press Save to keep it.');
  };

  return (
    <section aria-label="References" className="space-y-3 border-t pt-4">
      <h3 className="mb-0 text-sm font-semibold">References</h3>
      {references.length > 0 && (
        <>
          <p id={tickHintId} className="mb-0 text-sm text-muted-foreground">
            Tick the pages readers should see. Nothing is added until you press the button.
          </p>
          <ul className="space-y-2" aria-label="Pages to choose from" aria-describedby={tickHintId}>
            {references.map((reference) => (
              <Reference
                key={reference.url}
                reference={reference}
                ticked={ticked.includes(reference.url)}
                present={isIn(present, reference.url)}
                disabled={locked}
                onToggle={() => toggle(reference.url)}
              />
            ))}
          </ul>
          <Button
            type="button"
            size="sm"
            onClick={add}
            disabled={locked || !chosen.length}
            aria-describedby={tickHintId}
          >
            <Link2 className="mr-1 h-4 w-4" />
            Add {chosen.length || ''} to article
          </Button>
        </>
      )}
      {note && (
        <p className="mb-0 text-sm text-warn">
          <LinkedSentence>{note}</LinkedSentence>
        </p>
      )}
      <p aria-live="polite" className="mb-0 text-sm text-muted-foreground">
        {message}
      </p>
      <div className="space-y-1">
        <Label htmlFor={pasteId}>Your own links (optional, one on each line)</Label>
        <Textarea
          id={pasteId}
          rows={2}
          value={pasted}
          onChange={(event) => onPasted(event.target.value)}
          aria-describedby={problem ? problemId : undefined}
        />
        {problem && (
          <p id={problemId} className="mb-0 text-xs text-destructive">
            {problem}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={Boolean(blocked || problem || locked)}
          aria-describedby={blocked ? blockedId : undefined}
          onClick={() => {
            setMessage('');
            onFind(links);
          }}
        >
          {working ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : (
            <Search className="mr-1 h-4 w-4" />
          )}
          Find references
        </Button>
        {blocked && (
          <span id={blockedId} className="text-xs text-muted-foreground">
            {blocked}
          </span>
        )}
      </div>
    </section>
  );
}
