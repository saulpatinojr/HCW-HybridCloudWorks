/**
 * The framework board's parts editor: one row for each pillar or concept,
 * with its name, a summary and optional detail.
 *
 * It replaces two boxes of plain lines. A line could hold a name and nothing
 * else, and the publish check needs a summary on every part, so a framework
 * written on the board could not be published. Each row here has the summary
 * box the check asks for, and says so when it is still empty.
 */
import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import CardHeading from '@/components/admin/shared/CardHeading';
import { MIN_FRAMEWORK_PARTS, partHasBody } from '@/lib/frameworkShape';
import { emptyPartRow } from './frameworkBoardModel';
import { useRowEditor } from './useRowEditor';

const LABEL = 'font-semibold text-muted-foreground text-base';

/** What is still missing before the parts pass the publish check; '' when nothing is. */
export function partsGap(rows) {
  if (rows.length < MIN_FRAMEWORK_PARTS) {
    return `Publishing needs at least ${MIN_FRAMEWORK_PARTS} parts, each with a summary. There ${rows.length === 1 ? 'is 1' : `are ${rows.length}`} so far.`;
  }
  const missing = rows.filter((row) => !partHasBody(row)).length;
  if (missing === 0) return '';
  return `Publishing needs a summary on every part. ${missing === 1 ? '1 part has' : `${missing} parts have`} none yet.`;
}

/** The id of one of a row's boxes; it follows the row, not its position. */
const fieldId = (row, name) => `fw-part-${row.rowKey}-${name}`;

function PartRow({ row, index, onChange, onRemove }) {
  const id = (name) => fieldId(row, name);
  const set = (field) => (event) => onChange({ ...row, [field]: event.target.value });
  return (
    <li className="space-y-2 rounded-lg border border-border p-3">
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor={id('label')} className={LABEL}>
            Part {index + 1} name
          </label>
          <Input
            id={id('label')}
            value={row.label}
            onChange={set('label')}
            className="mt-1"
            placeholder="A pillar, domain or concept"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRemove}
          className="gap-1"
          aria-label={`Remove part ${index + 1}`}
        >
          <Trash2 className="h-4 w-4" /> Remove
        </Button>
      </div>
      <div>
        <label htmlFor={id('summary')} className={LABEL}>
          Part {index + 1} summary
        </label>
        <Textarea
          id={id('summary')}
          value={row.summary}
          onChange={set('summary')}
          className="mt-1 min-h-17.5"
          placeholder="What this part is, in a sentence or two. Needed to publish."
        />
      </div>
      <div>
        <label htmlFor={id('details')} className={LABEL}>
          Part {index + 1} detail (optional)
        </label>
        <Textarea
          id={id('details')}
          value={row.details}
          onChange={set('details')}
          className="mt-1 min-h-17.5"
          placeholder="How to apply it."
        />
      </div>
    </li>
  );
}

export default function FrameworkPartsEditor({ rows, onChange }) {
  const gap = partsGap(rows);
  const { replace, remove, addButtonRef } = useRowEditor(rows, onChange, (row) =>
    fieldId(row, 'label')
  );
  return (
    <Card>
      <CardHeading title="Pillars and concepts" titleClassName="text-sm" />
      <CardContent className="space-y-3">
        <p className="m-0 text-sm text-muted-foreground">
          One row for each part of the framework. The site shows the name and the summary.
        </p>
        {rows.length > 0 && (
          <ol className="m-0 list-none space-y-3 p-0">
            {rows.map((row, index) => (
              <PartRow
                key={row.rowKey}
                row={row}
                index={index}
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
          onClick={() => onChange([...rows, emptyPartRow()])}
          className="gap-1"
        >
          <Plus className="h-4 w-4" /> Add a part
        </Button>
        {gap && (
          <p role="status" className="m-0 text-sm text-muted-foreground">
            {gap}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
