/**
 * The framework board's scores editor.
 *
 * A score here is a statement about a vendor's framework, so three rules
 * hold: nothing is filled in by default, a score can only be given against a
 * pillar the vendor itself defines (config/wellArchitectedPillars.js), and
 * the site shows a score only when it has a source link and the date that
 * source was checked. A row that is not complete is still saved, whatever it
 * holds so far, and is marked as not shown.
 */
import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import CardHeading from '@/components/admin/shared/CardHeading';
import { SCORE_MAX, SCORE_MIN, scoreRowGaps, vendorPillarsOf } from '@/lib/frameworkShape';
import { emptyScoreRow } from './frameworkBoardModel';
import { useRowEditor } from './useRowEditor';

const LABEL = 'font-semibold text-muted-foreground text-base';
const SCORES = Array.from({ length: SCORE_MAX - SCORE_MIN + 1 }, (_, i) => SCORE_MIN + i);

/** The line under a row: what it still needs, or that the site shows it. */
function rowNote(row, pillars) {
  const gaps = scoreRowGaps(row, pillars);
  return gaps.length === 0
    ? 'Shown on the site with its source and date.'
    : `Not shown on the site yet. It still needs ${gaps.join(', ')}.`;
}

/** The id of one of a row's boxes; it follows the row, not its position. */
const fieldId = (row, name) => `fw-score-${row.rowKey}-${name}`;

function ScoreRow({ row, index, pillars, onChange, onRemove }) {
  const id = (name) => fieldId(row, name);
  const noteId = id('note');
  const n = index + 1;
  const set = (field, value) => onChange({ ...row, [field]: value });
  return (
    <li className="space-y-2 rounded-lg border border-border p-3">
      <div>
        <label htmlFor={id('pillar')} className={LABEL}>
          Score {n} pillar
        </label>
        <select
          id={id('pillar')}
          aria-describedby={noteId}
          value={row.pillar}
          onChange={(event) => set('pillar', event.target.value)}
          className="site-field mt-1"
        >
          <option value="">Choose a pillar</option>
          {pillars.map((pillar) => (
            <option key={pillar.id} value={pillar.id}>
              {pillar.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={id('score')} className={LABEL}>
          Score {n} value
        </label>
        <select
          id={id('score')}
          aria-describedby={noteId}
          value={row.score ?? ''}
          onChange={(event) =>
            set('score', event.target.value === '' ? null : Number(event.target.value))
          }
          className="site-field mt-1"
        >
          <option value="">No score</option>
          {SCORES.map((score) => (
            <option key={score} value={score}>
              {score} of {SCORE_MAX}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={id('source')} className={LABEL}>
          Score {n} source link
        </label>
        <Input
          id={id('source')}
          aria-describedby={noteId}
          value={row.source}
          onChange={(event) => set('source', event.target.value)}
          className="mt-1 font-mono"
          placeholder="https://"
        />
      </div>
      <div>
        <label htmlFor={id('checked')} className={LABEL}>
          Score {n} checked on
        </label>
        <Input
          id={id('checked')}
          aria-describedby={noteId}
          type="date"
          value={row.checkedOn}
          onChange={(event) => set('checkedOn', event.target.value)}
          className="mt-1"
        />
      </div>
      <p id={noteId} className="m-0 text-sm text-muted-foreground">
        {rowNote(row, pillars)}
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onRemove}
        className="gap-1"
        aria-label={`Remove score ${index + 1}`}
      >
        <Trash2 className="h-4 w-4" /> Remove
      </Button>
    </li>
  );
}

/** The note about scores saved before a source was asked for. */
function LegacyNote({ count }) {
  if (count === 0) return null;
  return (
    <p className="m-0 text-sm text-muted-foreground">
      This framework holds {count} older {count === 1 ? 'score' : 'scores'} with no source. The site
      does not show {count === 1 ? 'it' : 'them'}. Saving a change to the scores here replaces{' '}
      {count === 1 ? 'it' : 'them'}.
    </p>
  );
}

export default function FrameworkScoresEditor({ provider, rows, legacyCount, onChange }) {
  const pillars = vendorPillarsOf(String(provider || '').toLowerCase());
  const { replace, remove, addButtonRef } = useRowEditor(rows, onChange, (row) =>
    fieldId(row, 'pillar')
  );
  return (
    <Card className="bg-card/50">
      <CardHeading title="Scores" titleClassName="text-sm font-semibold" />
      <CardContent className="space-y-3">
        <p className="m-0 text-sm text-muted-foreground">
          Optional. A score is shown on the site only with a source link and the date it was
          checked. No score is filled in for you. A row you have started is saved as it is.
        </p>
        <LegacyNote count={legacyCount} />
        {pillars.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">
            No vendor pillar set is on file for this provider, so no score can be entered.
          </p>
        ) : (
          <>
            {rows.length > 0 && (
              <ol className="m-0 list-none space-y-3 p-0">
                {rows.map((row, index) => (
                  <ScoreRow
                    key={row.rowKey}
                    row={row}
                    index={index}
                    pillars={pillars}
                    onChange={(next) => replace(index, next)}
                    onRemove={() => remove(index)}
                  />
                ))}
              </ol>
            )}
            <Button
              ref={addButtonRef}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onChange([...rows, emptyScoreRow()])}
              className="gap-1"
            >
              <Plus className="h-4 w-4" /> Add a score
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
