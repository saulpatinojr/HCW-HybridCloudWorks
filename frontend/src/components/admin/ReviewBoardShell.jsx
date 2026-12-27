/**
 * ReviewBoardShell — the chrome the Architecture and Framework review boards
 * share (ADR 0033 §2): a left column of cards, a right column with the
 * editable title and summary, the Save / Publish (/ Delete) buttons, and a
 * tab strip over the board's own fields.
 *
 * The two boards were near clones of each other — the same two-column
 * layout, the same action row, the same tab machinery — differing only in
 * their fields. The fields stay with the boards; the layout lives here once.
 *
 * `saving` disables every action and shows which one is running, so a save
 * cannot be fired twice and a failed one does not read as a success.
 */
import React, { useId, useState } from 'react';
import { CheckCircle, Loader2, Save, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

// Two tabs a row on a phone, all in one row from `sm` up.
const GRID_COLS = {
  2: 'sm:grid-cols-2',
  3: 'sm:grid-cols-3',
  4: 'sm:grid-cols-4',
  5: 'sm:grid-cols-5',
};

/** The scrolling box under the tabs; exported for its test. */
export const TAB_PANEL = 'flex-1 -ml-1 mt-3 p-1 pr-2 md:min-h-0 md:overflow-y-auto';

/**
 * The first field of `record` that holds a truthy value, else `fallback`.
 *
 * Both boards read every legacy spelling of a field (`title` or `Title`,
 * `cloudProvider` or `'Cloud Provider'`); this is that `a || b || default`
 * chain written once (PR #841).
 */
export function firstFilled(record, keys, fallback) {
  const hit = keys.find((key) => Boolean(record?.[key]));
  return hit === undefined ? fallback : record[hit];
}

/**
 * Build a board's initial form from a record and a field table.
 *
 * `spec` maps each form field to `[keys, fallback]`: the record keys to read
 * in order of preference, and the value when none of them is set. Fallbacks
 * that are objects or arrays are used as given, so the caller builds the
 * table inside its initializer when a fresh one per form matters.
 */
export function initialFormFrom(record, spec) {
  const form = {};
  for (const [field, [keys, fallback]] of Object.entries(spec)) {
    form[field] = firstFilled(record, keys, fallback);
  }
  return form;
}

/** A labelled `<select>` for one metadata field; `options` are the values. */
export function MetadataSelect({ id, label, value, onChange, options }) {
  return (
    <div>
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full mt-1 rounded-md border border-input bg-background px-3 py-1 text-sm"
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * A card holding one textarea: a list typed one item per line, or a block of
 * code or prose. `help` is the one-line note under the field, when there is
 * one.
 */
export function TextareaCard({
  title,
  value,
  onChange,
  ariaLabel,
  className,
  placeholder,
  help,
  spellCheck,
}) {
  // The box names the note as its description, so a screen reader reads it with the box.
  const helpId = useId();
  return (
    <Card>
      <CardHeading title={title} titleClassName="text-sm" />
      <CardContent>
        <Textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-label={ariaLabel}
          aria-describedby={help ? helpId : undefined}
          className={className}
          placeholder={placeholder}
          spellCheck={spellCheck}
        />
        {help && (
          <p id={helpId} className="mt-2 mb-0 text-xs text-muted-foreground">
            {help}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * @param {{
 *   title: string, summary: string,
 *   onTitleChange: (value: string) => void, onSummaryChange: (value: string) => void,
 *   titlePlaceholder?: string, summaryPlaceholder?: string,
 *   saving?: false | 'save' | 'publish' | 'delete' | boolean,
 *   onSave: () => void, onPublish: () => void, onDelete?: () => void,
 *   publishLabel?: string,
 *   error?: string | null,
 *   aside: React.ReactNode,
 *   tabs: Array<{ value: string, label: string, icon?: React.ComponentType, content: React.ReactNode }>,
 *   defaultTab?: string,
 * }} props
 */
export default function ReviewBoardShell({
  title,
  summary,
  onTitleChange,
  onSummaryChange,
  titlePlaceholder = 'Title',
  summaryPlaceholder = 'Summary…',
  saving = false,
  onSave,
  onPublish,
  onDelete,
  publishLabel = 'Publish',
  error = null,
  aside,
  tabs,
  defaultTab,
}) {
  const [activeTab, setActiveTab] = useState(defaultTab || tabs[0]?.value);
  const busy = Boolean(saving);
  const spinner = <Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />;

  // On a phone the two columns stack and the page scrolls as one; from `md`
  // up they sit side by side at a fixed height and each scrolls on its own.
  // At 360 wide the right column was about 170px, and the action row ran
  // past it, so Save Draft and Publish could not be reached (#2054, item 17).
  return (
    <div className="flex flex-col gap-4 md:h-[calc(100vh-10rem)] md:flex-row">
      <div className="flex flex-col gap-4 md:w-1/3 md:overflow-y-auto md:pr-2">{aside}</div>

      <div className="flex min-w-0 flex-1 flex-col gap-4 md:overflow-hidden">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1 basis-60">
            <label htmlFor="review-board-title" className="sr-only">
              Title
            </label>
            <Input
              id="review-board-title"
              value={title}
              onChange={(event) => onTitleChange(event.target.value)}
              className="text-xl font-semibold border-none px-0 h-auto focus-visible:ring-0"
              placeholder={titlePlaceholder}
            />
            <label htmlFor="review-board-summary" className="sr-only">
              Summary
            </label>
            <Input
              id="review-board-summary"
              value={summary}
              onChange={(event) => onSummaryChange(event.target.value)}
              className="text-sm text-muted-foreground border-none px-0 h-auto focus-visible:ring-0 mt-1"
              placeholder={summaryPlaceholder}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {onDelete && (
              <Button variant="destructive" size="sm" onClick={onDelete} disabled={busy}>
                {saving === 'delete' ? spinner : <Trash2 className="h-4 w-4 mr-2" />}
                Delete
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={onSave} disabled={busy}>
              {saving === 'save' ? spinner : <Save className="h-4 w-4 mr-2" />}
              Save Draft
            </Button>
            <Button size="sm" onClick={onPublish} disabled={busy}>
              {saving === 'publish' ? spinner : <CheckCircle className="h-4 w-4 mr-2" />}
              {publishLabel}
            </Button>
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <Separator />

        <Tabs
          value={activeTab}
          onValueChange={setActiveTab}
          className="flex flex-1 flex-col md:min-h-0 md:overflow-hidden"
        >
          <TabsList
            className={`grid h-auto w-full grid-cols-2 ${GRID_COLS[tabs.length] || 'sm:grid-cols-4'}`}
          >
            {tabs.map(({ value, label, icon: Icon }) => (
              <TabsTrigger key={value} value={value}>
                {Icon && <Icon className="h-3 w-3 mr-2" aria-hidden="true" />}
                {label}
              </TabsTrigger>
            ))}
          </TabsList>

          {/* The 4px of padding is room for a field's focus ring: the three
              text boxes that fill their card edge to edge had it cut off by
              this scrolling box on the left, top and bottom. -ml-1 and mt-3
              keep the cards where they were. */}
          <div className={TAB_PANEL}>
            {tabs.map(({ value, content, className }) => (
              <TabsContent key={value} value={value} className={className || 'mt-0 space-y-4'}>
                {content}
              </TabsContent>
            ))}
          </div>
        </Tabs>
      </div>
    </div>
  );
}
