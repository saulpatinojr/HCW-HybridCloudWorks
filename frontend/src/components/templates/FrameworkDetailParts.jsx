/**
 * Two pieces of the framework detail page: the cards for its parts (pillars
 * or concepts), and its scores.
 *
 * Both read the record through lib/frameworkShape.js. A part is shown with
 * its name and its summary, whichever older field or shape it was stored in.
 * A score is shown only when the record gives its source and the date that
 * source was checked; with none, nothing is drawn, not an empty chart.
 */
import React from 'react';
import { ExternalLink, Layers } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SCORE_MAX } from '@/lib/frameworkShape';

/*
 * WORDS FOR THE OWNER TO REVIEW. What the tab that holds a framework's parts
 * is called, by how the record says it is organised (`structure`,
 * lib/frameworkShape.js). "Pillars" is the name the tab has always had, and
 * a record that does not say how it is organised keeps it.
 */
const PARTS_TAB_LABELS = Object.freeze({
  pillars: 'Pillars',
  lifecycle: 'Stages',
  domains: 'Domains',
  layers: 'Layers',
  perspectives: 'Perspectives',
  maturity: 'Levels',
});

/** The name of the tab that holds the parts, for a structure ('' when the record names none). */
export const partsTabLabel = (structure) => PARTS_TAB_LABELS[structure] ?? PARTS_TAB_LABELS.pillars;

/** The framework's parts, one card each; a line saying none are there yet when empty. */
export function PillarCards({ parts }) {
  if (parts.length === 0) {
    return (
      <Card className="bg-card">
        <CardContent className="pt-6">
          <p className="text-ink-2">Framework pillars are coming soon.</p>
        </CardContent>
      </Card>
    );
  }
  return (
    <div className="grid md:grid-cols-2 gap-4">
      {parts.map((part, index) => (
        <Card key={`${part.id}-${index}`} className="bg-card">
          <CardContent className="flex items-start gap-3 pt-6">
            <Layers aria-hidden="true" className="h-5 w-5 text-primary shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-semibold">{part.label}</p>
              {part.summary && <p className="mt-2 text-ink-2">{part.summary}</p>}
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/** The scores that have a source and a date. Draws nothing when there are none. */
export function SourcedScores({ scores }) {
  if (scores.length === 0) return null;
  return (
    <Card className="bg-card">
      <CardHeader>
        <CardTitle className="text-base">Scores</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="m-0 list-none space-y-4 p-0">
          {scores.map((entry) => (
            <li key={entry.pillar}>
              <p className="m-0 font-semibold">
                {entry.label}: {entry.score} of {SCORE_MAX}
              </p>
              <p className="m-0 mt-1 text-ink-2">
                <a
                  href={entry.source}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-link hover:underline"
                >
                  <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
                  Source
                </a>
                , checked on <time dateTime={entry.checkedOn}>{entry.checkedOn}</time>
              </p>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
