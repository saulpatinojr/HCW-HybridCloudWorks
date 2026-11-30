/**
 * RecordPicker: the one way an admin Page offers another Page's records
 * (#1951).
 *
 *   Search titles  [ example         ]   Technology [ All technologies v ]
 *   2 available · 1 already used
 *   [x] Example Talk · 2026-08-14
 *   [ ] Another Example Talk · 2026-09-01 · Example Cloud
 *
 * `source` names a record source (lib/recordSources.js): talks,
 * certifications, the pieces visitors can open. The picker lists that
 * source's records, searches their titles and filters them by technology.
 * Both the search and the filter run on the server, so the picker shows the
 * same answer whatever the size of the list.
 *
 * The form that uses the picker keeps a REFERENCE to what was picked (the
 * source and the row's id) and reads the record when it shows it. It does
 * not copy the record into its own data.
 *
 * TWO WAYS TO CHOOSE, by the `multiple` prop:
 *
 *   one   (default) each row is a button; pressing it calls `onSelect(row)`
 *         with the whole row `{ id, title, date, url, technology }`.
 *   many  each row is a checkbox; `selected` is the ids chosen so far and
 *         `onChange(ids)` gets the new list. A choice is kept when a later
 *         search hides its row.
 *
 * `disabledIds` are rows shown but not selectable (already used, already
 * imported), each marked in words with `disabledReason`, never by colour
 * alone.
 *
 * `title` names the group for a screen reader; it is not drawn, because the
 * dialog or section around the picker already has a heading.
 *
 * Typing waits a quarter of a second before asking the server, so a word is
 * one request and not one per letter. Rows on screen stay there while the
 * next answer is on its way, and an older answer never replaces a newer one
 * (useGuardedLoad).
 *
 * A new `source` starts again from an empty search: the inner component is
 * keyed on it.
 */
import React, { useEffect, useId, useMemo, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TabError, TabLoading } from '@/components/admin/integrations/TabNotice';
import EmptyState from '@/components/admin/shared/EmptyState';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import {
  RECORD_LIMIT_DEFAULT,
  RECORD_QUERY_MAX_CHARS,
  loadRecords,
  recordSourceById,
} from '@/lib/recordSources';
import { cn } from '@/lib/utils';

/** How long typing must pause before the search is sent, in milliseconds. */
export const SEARCH_DELAY_MS = 250;

const NO_IDS = Object.freeze([]);
const NOTHING = Object.freeze({ rows: NO_IDS, total: 0, technologies: NO_IDS });
// Module-level: useGuardedLoad starts a new read whenever this changes identity.
const describeError = (err) => `Could not read the list: ${err?.message}`;

const SELECT =
  'h-8 min-w-0 w-full rounded-md border border-border bg-background px-2 text-xs sm:w-48';
const FOCUS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

/** The words after a row's title: its date, its technology, and why it cannot be chosen. */
function rowFacts(row, reason) {
  return [row.date || 'undated', row.technology, reason].filter(Boolean).join(' · ');
}

/** "2 available · 1 already used · 40 more not shown": the figures above the list. */
function countsLine({ rows, used, total, reason }) {
  const parts = [`${rows.length - used} available`];
  if (used > 0) parts.push(`${used} ${reason}`);
  if (total > rows.length) parts.push(`${total - rows.length} more not shown`);
  return parts.join(' · ');
}

/** One row as a checkbox with its label. A row that cannot be chosen is shown ticked and switched off. */
function CheckRow({ id, row, used, reason, checked, onToggle }) {
  return (
    <li className="flex items-start gap-2 text-sm">
      <input
        id={id}
        type="checkbox"
        className="mt-1 shrink-0"
        checked={used || checked}
        disabled={used}
        onChange={onToggle}
      />
      <label htmlFor={id} className={cn('min-w-0 break-words', used && 'text-muted-foreground')}>
        {row.title}{' '}
        <span className="text-xs text-muted-foreground">· {rowFacts(row, used ? reason : '')}</span>
      </label>
    </li>
  );
}

/** One row as a button that picks it. */
function ChoiceRow({ row, used, reason, onSelect }) {
  return (
    <li>
      <button
        type="button"
        disabled={used}
        onClick={() => onSelect?.(row)}
        className={cn(
          'flex w-full min-w-0 flex-col items-start rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted disabled:cursor-not-allowed disabled:text-muted-foreground disabled:hover:bg-transparent',
          FOCUS
        )}
      >
        <span className="min-w-0 break-words">{row.title}</span>
        <span className="text-xs text-muted-foreground">{rowFacts(row, used ? reason : '')}</span>
      </button>
    </li>
  );
}

/** The search box and, when the source names any technology, the technology pull-down. */
function PickerFilters({ id, search, onSearch, technology, onTechnology, technologies }) {
  // The chosen technology stays in the pull-down even when a failed read has emptied the list.
  const options =
    technology && !technologies.includes(technology) ? [technology, ...technologies] : technologies;
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-0 flex-1">
        <Label className="text-xs" htmlFor={`${id}-search`}>
          Search titles
        </Label>
        <Input
          id={`${id}-search`}
          type="search"
          className="h-8 text-xs"
          value={search}
          maxLength={RECORD_QUERY_MAX_CHARS}
          onChange={(e) => onSearch(e.target.value)}
        />
      </div>
      {options.length > 0 && (
        <div className="min-w-0">
          <Label className="text-xs" htmlFor={`${id}-technology`}>
            Technology
          </Label>
          <select
            id={`${id}-technology`}
            className={SELECT}
            value={technology}
            onChange={(e) => onTechnology(e.target.value)}
          >
            <option value="">All technologies</option>
            {options.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

/** The figures, the "Select all" button for many choices, and the rows. */
function PickerRows({
  id,
  rows,
  total,
  multiple,
  isUsed,
  isChosen,
  reason,
  onToggle,
  onSelect,
  onSelectAll,
}) {
  const used = rows.filter(isUsed).length;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span role="status">{countsLine({ rows, used, total, reason })}</span>
        {multiple && (
          <button type="button" className={cn('rounded underline', FOCUS)} onClick={onSelectAll}>
            Select all available
          </button>
        )}
      </div>
      <ul className="max-h-72 space-y-1 overflow-y-auto rounded-md border border-border p-2">
        {rows.map((row, index) =>
          multiple ? (
            <CheckRow
              key={row.id}
              id={`${id}-row-${index}`}
              row={row}
              used={isUsed(row)}
              reason={reason}
              checked={isChosen(row)}
              onToggle={() => onToggle(row.id)}
            />
          ) : (
            <ChoiceRow
              key={row.id}
              row={row}
              used={isUsed(row)}
              reason={reason}
              onSelect={onSelect}
            />
          )
        )}
      </ul>
    </>
  );
}

function PickerBody({
  source,
  title,
  onSelect,
  multiple = false,
  selected = NO_IDS,
  onChange,
  disabledIds = NO_IDS,
  disabledReason = 'already used',
  limit = RECORD_LIMIT_DEFAULT,
  className,
}) {
  const id = useId();
  const label = recordSourceById(source)?.label || 'Records';
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [technology, setTechnology] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useMemo(
    () => () => loadRecords(source, { q: query, technology, limit }),
    [source, query, technology, limit]
  );
  const records = useGuardedLoad(load, { empty: NOTHING, describeError });
  const { rows, total, technologies } = records.data;

  const disabled = useMemo(() => new Set(disabledIds.map(String)), [disabledIds]);
  const chosen = useMemo(() => new Set(selected.map(String)), [selected]);
  const isUsed = (row) => disabled.has(String(row.id));
  const isChosen = (row) => chosen.has(String(row.id));
  const narrowed = Boolean(query || technology);

  const toggle = (rowId) => {
    const key = String(rowId);
    onChange?.(chosen.has(key) ? selected.filter((x) => String(x) !== key) : [...selected, rowId]);
  };
  // Adds the rows on screen that can be chosen; a choice made under an earlier search is kept.
  const selectAll = () =>
    onChange?.([
      ...selected,
      ...rows.filter((row) => !isUsed(row) && !isChosen(row)).map((row) => row.id),
    ]);

  return (
    <div role="group" aria-label={title || label} className={cn('space-y-3', className)}>
      <PickerFilters
        id={id}
        search={search}
        onSearch={setSearch}
        technology={technology}
        onTechnology={setTechnology}
        technologies={technologies}
      />
      {records.loading && <TabLoading>Reading {label.toLowerCase()}…</TabLoading>}
      <TabError message={records.error} onRetry={records.refresh} />
      {records.loaded && rows.length === 0 && (
        <EmptyState
          compact
          variant={narrowed ? 'filtered' : 'empty'}
          title={narrowed ? 'Nothing matches.' : `No ${label.toLowerCase()} yet.`}
        />
      )}
      {records.loaded && rows.length > 0 && (
        <PickerRows
          id={id}
          rows={rows}
          total={total}
          multiple={multiple}
          isUsed={isUsed}
          isChosen={isChosen}
          reason={disabledReason}
          onToggle={toggle}
          onSelect={onSelect}
          onSelectAll={selectAll}
        />
      )}
    </div>
  );
}

/**
 * @param {object} props
 * @param {string} props.source a record source id (lib/recordSources.js RECORD_SOURCES)
 * @param {string} [props.title] the group's name for a screen reader; the source's label when not given
 * @param {(row: object) => void} [props.onSelect] one choice: called with the row that was pressed
 * @param {boolean} [props.multiple] many choices, through `selected` and `onChange`
 * @param {string[]} [props.selected] the ids chosen so far (many choices)
 * @param {(ids: string[]) => void} [props.onChange] gets the new list of ids (many choices)
 * @param {string[]} [props.disabledIds] ids shown but not selectable
 * @param {string} [props.disabledReason] the words that mark such a row, "already used" when not given
 * @param {number} [props.limit] how many rows to ask for (50 when not given, 200 at most)
 * @param {string} [props.className]
 */
export default function RecordPicker(props) {
  return <PickerBody key={props.source} {...props} />;
}
