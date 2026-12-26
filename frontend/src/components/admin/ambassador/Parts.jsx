/**
 * Small pieces more than one Ambassador tab renders (ADR 0033 §4): labelled
 * inputs with inline errors, a label+URL list editor, the readiness panel,
 * the reads' loading and error lines, and a date in words.
 */
import React, { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Check, Copy, Plus, Trash2 } from 'lucide-react';
import { toneClasses } from '@/lib/status';
import { cn } from '@/lib/utils';
import { TabError, TabLoading } from '@/components/admin/integrations/TabNotice';
import PickRecordButton from '@/components/admin/shared/PickRecordButton';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { daysUntil, MEMBERSHIP_STATUS, sourceLabel, todayIso } from './ambassadorModel';
import { pickedLinkBlocker, rowsWithPickedLink } from './linkRows';
import { UnfiledList, UnverifiedNote, VerifiedScore } from './ReadinessExtras';

export const INPUT =
  'min-w-0 w-full text-sm border border-border rounded-md px-3 py-1.5 bg-background';

export function FieldError({ id, message }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="mt-1 text-xs text-bad">
      {message}
    </p>
  );
}

/**
 * How a box looks when a document was read for the form and this box is
 * still empty (`needed`): a light yellow fill, with the words "Still needed"
 * under it, so it is not told by colour alone. An error takes its place.
 */
const WARN = toneClasses('warn');
export const NEEDED_BOX = `${WARN.border} ${WARN.bg}`;
export const NEEDED_WORDS = 'Still needed';
const neededId = (id) => `${id}-needed`;

export function NeededNote({ id }) {
  return (
    <p id={neededId(id)} className={`mt-1 text-xs ${WARN.text}`}>
      {NEEDED_WORDS}
    </p>
  );
}

/** The id of a group field's label, for the group's `aria-labelledby`. */
export const groupLabelId = (id) => `${id}-label`;

const hintId = (id) => `${id}-hint`;

/**
 * A label, the control, and the lines under it. `hint` is text only: the
 * control is described by it (`describedBy` below), so a screen reader reads
 * it with the box. A button that goes with the hint is passed as `action`
 * and drawn under the hint, outside it, so its label is not read out as part
 * of the description. The action stays when an error takes the hint's place.
 *
 * With `group`, the children are a group of controls (tick boxes) and no one
 * control has `id`. The label then points at nothing (`htmlFor` is left off)
 * and carries the id `groupLabelId(id)`, which the group names with
 * `aria-labelledby`, so a screen reader reads the label with the group. A
 * group is not described by `hint`, `needed` or `error`: do not pass them
 * with `group` until the group names those lines too.
 */
export function Field({
  id,
  label,
  hint,
  action,
  error,
  needed = false,
  group = false,
  className = '',
  children,
}) {
  return (
    <div className={`min-w-0 ${className}`}>
      {group ? (
        <Label className="text-xs" id={groupLabelId(id)}>
          {label}
        </Label>
      ) : (
        <Label className="text-xs" htmlFor={id}>
          {label}
        </Label>
      )}
      {children}
      {needed && !error && <NeededNote id={id} />}
      {hint && !error && (
        <p id={hintId(id)} className="mt-1 text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {action && <div className="mt-1">{action}</div>}
      <FieldError id={`${id}-error`} message={error} />
    </div>
  );
}

/**
 * The ids of the lines that describe a control, for `aria-describedby`. They
 * are the lines `Field` draws: the error alone when there is one (it takes
 * the place of the others), else the "Still needed" line and the hint, each
 * when it shows. Nothing when no line is drawn, so the attribute never names
 * a line that is not on the page.
 */
export function describedBy(id, { hint, error, needed = false }) {
  if (error) return `${id}-error`;
  return [needed && neededId(id), hint && hintId(id)].filter(Boolean).join(' ') || undefined;
}

export function TextField({
  id,
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  hint,
  action,
  error,
  className,
  min,
  max,
  needed = false,
  readOnly = false,
}) {
  // Marked only while the box is empty: typing in it takes the mark away.
  const mark = needed && !String(value ?? '').trim();
  return (
    <Field
      id={id}
      label={label}
      hint={hint}
      action={action}
      error={error}
      needed={mark}
      className={className}
    >
      <Input
        id={id}
        type={type}
        min={min}
        max={max}
        value={value ?? ''}
        placeholder={placeholder}
        readOnly={readOnly}
        onChange={(e) => onChange(e.target.value)}
        className={cn(mark && !error && NEEDED_BOX, readOnly && 'bg-muted')}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={describedBy(id, { hint, error, needed: mark })}
      />
    </Field>
  );
}

export function TextAreaField({
  id,
  label,
  value,
  onChange,
  rows = 3,
  placeholder,
  hint,
  error,
  className,
  maxLength,
  needed = false,
  readOnly = false,
}) {
  const { length } = String(value || '');
  const mark = needed && !String(value ?? '').trim();
  // The line under the box: the count against the limit, then the hint.
  const shownHint = maxLength
    ? `${length.toLocaleString()} / ${maxLength.toLocaleString()} characters${hint ? ` · ${hint}` : ''}`
    : hint;
  return (
    <Field needed={mark} id={id} label={label} hint={shownHint} error={error} className={className}>
      <Textarea
        id={id}
        rows={rows}
        value={value ?? ''}
        placeholder={placeholder}
        readOnly={readOnly}
        onChange={(e) => onChange(e.target.value)}
        className={cn(mark && !error && NEEDED_BOX, readOnly && 'bg-muted')}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={describedBy(id, { hint: shownHint, error, needed: mark })}
      />
    </Field>
  );
}

export function SelectField({ id, label, value, onChange, options, hint, error, className }) {
  return (
    <Field id={id} label={label} hint={hint} error={error} className={className}>
      <select
        id={id}
        className={INPUT}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={describedBy(id, { hint, error })}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/**
 * Rows of `{ label, url }`, with add and remove. `errors` is keyed `${idPrefix}.${index}`.
 *
 * With `pickSources` (record source ids, lib/recordSources.js) the list also
 * has a Pick button: a link can then be picked from what those Pages already
 * hold instead of pasted. A pick fills a row with the record's link, and its
 * title as the label when the label is empty, and keeps nothing else
 * (linkRows.js). A record whose link is already a row says "already added"
 * and cannot be picked twice. Every row can still be typed into, and the
 * list works the same when the picker cannot be read. `pickTechnology`
 * is one technology, or several in order of preference: the picker starts
 * on the first of them that the chosen source names.
 */
export function LinkList({
  idPrefix,
  title,
  hint,
  rows,
  onChange,
  errors = {},
  pickSources,
  pickTechnology,
}) {
  const update = (index, key, value) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  return (
    <fieldset
      className="space-y-2 rounded-md border border-border p-3"
      aria-describedby={hint ? hintId(idPrefix) : undefined}
    >
      <legend className="px-1 text-xs font-medium">{title}</legend>
      {/* The group names this line as its description, so it is read with the list. */}
      {hint && (
        <p id={hintId(idPrefix)} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {rows.length === 0 && <p className="text-xs text-muted-foreground">None yet.</p>}
      {rows.map((row, index) => (
        <div
          key={index}
          className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]"
        >
          <TextField
            id={`${idPrefix}-${index}-label`}
            className="col-span-2 sm:col-span-1"
            label="Label"
            value={row.label}
            onChange={(v) => update(index, 'label', v)}
          />
          <TextField
            id={`${idPrefix}-${index}-url`}
            label="URL"
            type="url"
            placeholder="https://..."
            value={row.url}
            onChange={(v) => update(index, 'url', v)}
            error={errors[`${idPrefix}.${index}`]}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="mt-5 h-8 px-2 text-destructive"
            aria-label={`Remove ${title.toLowerCase()} ${index + 1}`}
            onClick={() => onChange(rows.filter((_, i) => i !== index))}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onChange([...rows, { label: '', url: '' }])}
        >
          <Plus className="mr-1 h-3.5 w-3.5" /> Add {title.toLowerCase()}
        </Button>
        {pickSources?.length > 0 && (
          <PickRecordButton
            sources={pickSources}
            label="Pick a link"
            needsLink
            blockedReason={pickedLinkBlocker(rows)}
            preferredTechnology={pickTechnology}
            onPick={(record) => onChange(rowsWithPickedLink(rows, record))}
          />
        )}
      </div>
    </fieldset>
  );
}

/**
 * Puts `value` on the clipboard. Where the clipboard is unavailable (an
 * insecure origin, a refused permission) the button says so, so the text can
 * be selected by hand instead. `label` is the accessible name; the visible
 * text is `children`, "Copy" by default.
 */
export function CopyButton({ value, label, disabled = false, children = 'Copy', className = '' }) {
  const [state, setState] = useState('idle');
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('No clipboard');
      await navigator.clipboard.writeText(String(value ?? ''));
      setState('copied');
    } catch {
      setState('failed');
    }
  };
  const text = { idle: children, copied: 'Copied', failed: 'Copy failed' }[state];
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className={`h-7 gap-1 px-2 text-xs ${className}`}
      onClick={copy}
      disabled={disabled}
      aria-label={label}
      title={
        state === 'failed'
          ? 'The clipboard is not available here; select the text instead.'
          : undefined
      }
    >
      {state === 'copied' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      {text}
    </Button>
  );
}

/**
 * "Counts for": checkboxes over the programs an import's rows should name;
 * none ticked means the rows count for every program. Shared by the import
 * dialogs so the wording and the toggle are written once.
 */
export function ProgramsFieldset({ programs, value, onChange }) {
  // The group is described by the line under its name, so it is read with the tick boxes.
  const hint = useId();
  const toggle = (id) =>
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <fieldset className="space-y-1" aria-describedby={hint}>
      <legend className="text-xs font-medium">Counts for</legend>
      <p id={hint} className="text-xs text-muted-foreground">
        Leave clear to count for every program.
      </p>
      <div className="flex flex-wrap gap-2">
        {programs.map((p) => (
          <label key={p.id} className="flex items-center gap-1.5 text-xs">
            <input type="checkbox" checked={value.includes(p.id)} onChange={() => toggle(p.id)} />
            {p.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Checkboxes over the evidence sources. `labelledBy` is the id of the label
 * drawn above them (a `Field` with `group`): the boxes are then one group
 * that the label names.
 */
export function SourcePicker({ idPrefix, value, onChange, sources, labelledBy }) {
  const toggle = (source) =>
    onChange(value.includes(source) ? value.filter((s) => s !== source) : [...value, source]);
  return (
    <div
      className="flex flex-wrap gap-2"
      role={labelledBy ? 'group' : undefined}
      aria-labelledby={labelledBy}
    >
      {sources.map((source) => (
        <label key={source} className="flex items-center gap-1.5 text-xs">
          <input
            id={`${idPrefix}-${source}`}
            type="checkbox"
            checked={value.includes(source)}
            onChange={() => toggle(source)}
          />
          {sourceLabel(source)}
        </label>
      ))}
    </div>
  );
}

/** The loading line or the error panel for a set of reads, or null once all landed. */
export function ReadsStatus({ reads, label }) {
  const failed = reads.filter((read) => read.error);
  if (failed.length > 0) {
    return (
      <div className="space-y-2">
        {failed.map((read, index) => (
          <TabError key={`${index}-${read.error}`} message={read.error} onRetry={read.refresh} />
        ))}
      </div>
    );
  }
  if (reads.some((read) => read.loading)) return <TabLoading>Loading {label}…</TabLoading>;
  return null;
}

export const allLanded = (reads) => reads.every((read) => read.loaded && !read.error);

/** A calendar day in words with how far off it is: "15 Jan 2027 · in 104 days". */
export function whenText(day, today = todayIso()) {
  if (!day) return 'No date';
  const left = daysUntil(day, today);
  const [y, m, d] = day.split('-').map(Number);
  const label = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
  if (left === null) return label;
  if (left === 0) return `${label} · today`;
  if (left > 0) return `${label} · in ${left} day${left === 1 ? '' : 's'}`;
  return `${label} · ${-left} day${left === -1 ? '' : 's'} ago`;
}

/**
 * The readiness panel: the score, the sentence that explains it, each
 * requirement met or not with its count, and what is missing. Says in its
 * own words that acceptance is the program's decision. The explanation is
 * the server's sentence, and it names the dates that were scored, so the
 * panel does not say them a second time. The parts that depend on newer
 * fields of the answer are in ReadinessExtras.jsx and draw nothing when the
 * server does not send them.
 */
export function ReadinessPanel({ readiness, compact = false }) {
  if (!readiness) return null;
  return (
    <div className="space-y-3" aria-label="Readiness">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-3xl font-bold tabular-nums">{readiness.score}%</span>
        <StatusBadge
          status={{
            id: readiness.score >= 100 ? 'ready' : 'in-progress',
            label: readiness.score >= 100 ? 'All requirements met' : 'Requirements open',
            tone: readiness.score >= 100 ? 'ok' : 'warn',
            help: readiness.explanation,
          }}
        />
        <VerifiedScore readiness={readiness} />
      </div>
      <p className="text-xs text-muted-foreground">{readiness.explanation}</p>
      {readiness.gate?.gated && !readiness.gate.unlocked && (
        <p className="text-xs text-warn" data-testid="readiness-gate">
          Additional to {readiness.gate.parent?.name || 'another program'}: opens when that
          membership is held (now{' '}
          {MEMBERSHIP_STATUS[readiness.gate.parent?.membershipStatus]?.label || 'None'}).
        </p>
      )}
      <ul className="space-y-1.5">
        {readiness.requirements.map((req) => (
          <li key={req.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-2">
              <StatusBadge
                size="xs"
                status={{
                  id: req.met ? 'met' : 'open',
                  label: req.met ? 'Met' : 'Open',
                  tone: req.met ? 'ok' : 'warn',
                  help: `Evidence recorded for this requirement: ${req.count} of the ${req.minCount} it asks for (weight ${req.weight})`,
                }}
              />
              {req.label}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              Evidence {req.count} of {req.minCount}
            </span>
            <UnverifiedNote requirement={req} />
          </li>
        ))}
      </ul>
      <UnfiledList readiness={readiness} compact={compact} />
      {!compact && readiness.expiring?.length > 0 && (
        <p className="text-xs text-warn">
          Evidence leaving the twelve-month window within sixty days: {readiness.expiring.length}{' '}
          item{readiness.expiring.length === 1 ? '' : 's'}.
        </p>
      )}
    </div>
  );
}
