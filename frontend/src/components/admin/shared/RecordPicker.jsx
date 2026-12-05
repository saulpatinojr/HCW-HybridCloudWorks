/**
 * RecordPicker: the one way an admin Page offers another Page's records
 * (#1951).
 *
 *   Search titles  [ example         ]   Technology [ All technologies v ]
 *   2 available · 1 already used
 *   [x] Example Talk · 2026-08-14
 *   [ ] Another Example Talk · 2026-09-01 · Example Cloud
 *   [ ] A Third Example Talk · 2026-09-20 · Example Cloud, Another Vendor
 *
 * `source` names a record source (lib/recordSources.js): talks,
 * certifications, the pieces visitors can open. The picker lists that
 * source's records, searches their titles and filters them by technology.
 * Both the search and the filter run on the server. A talk may name several
 * technologies: its row shows them all, and the filter finds it under each.
 *
 * ONE LIMIT TO KNOW ABOUT. The server reads at most 500 records of a source,
 * in no promised order, and searches those. A source with more than 500
 * records is searched only in those 500, so a record outside them cannot be
 * found here. No source is that large today.
 *
 * WHAT A FORM KEEPS FROM A PICK. There are four kinds of form:
 *
 *   - A form whose field NAMES a record (which talk, which certification)
 *     keeps a reference, the source and the row's id, and reads the record
 *     when it shows it. It does not copy the record into its own data.
 *   - A field that is a link by nature (a talk's slides link, a post's
 *     address) is filled with the row's link. That link is the field's own
 *     value, the address that would otherwise be pasted by hand.
 *   - A form whose boxes are text the owner would otherwise type from the
 *     record (#1984) is filled with that text: a newsletter block takes a
 *     live piece's link, title and summary; the study guide form takes a
 *     certification's exam code, study guide link and title. Those are
 *     ordinary boxes that stay the owner's to edit, and a pick never
 *     replaces what the owner has typed in one (lib/pickedText.js has that
 *     rule).
 *   - A form that needs something no row ever carries reads the one record
 *     picked, by id, from the route of the Page that owns it, after the pick
 *     (`usePickedRead`, beside this file). The interview form does this for
 *     a stored recording's transcript, which is private and can be long: a
 *     recording's row is its title and day, with no link and no technology,
 *     so its list has no Technology pull-down. What is read fills an
 *     ordinary box, by the same rule as above.
 *
 * `PickRecordButton`, beside this file, is the button for the last three.
 *
 * TWO WAYS TO CHOOSE, by the `multiple` prop:
 *
 *   one   (default) each row is a button; pressing it calls `onSelect(row)`
 *         with the whole row `{ id, title, date, url, technology }` (a
 *         talk's row has `technologies` as well). Give `selectedId` to mark
 *         the row chosen so far.
 *   many  each row is a checkbox; `selected` is the ids chosen so far and
 *         `onChange(ids)` gets the new list. A choice is kept when a later
 *         search hides its row. `maxSelected` stops the choosing at a count.
 *
 * `disabledIds` are rows shown but not selectable (already used, already
 * imported), each marked in words with `disabledReason`, never by colour
 * alone. An id that is both chosen and disabled is left out of every list
 * `onChange` hands back, and does not count toward `maxSelected`.
 *
 * `blockedReason` is for a rule of the form's own that the ids cannot say,
 * such as "this field needs a link". It is a function given each row; it
 * answers why that row cannot be chosen, in a few words that read well after
 * a count ("without a link"), or '' when it can. Such a row is shown with
 * those words and cannot be chosen, and "Select all available" skips it. The
 * status line counts each reason on its own ("3 available · 1 already used ·
 * 2 without a link"). With many choices, an id already chosen whose row the
 * rule now refuses is treated as an id in `disabledIds` is: not counted, not
 * handed back. The rule should not throw; if it does, that row cannot be
 * chosen and says "could not be checked" (ruleWords, below, says why).
 *
 * `preferredTechnology` starts the Technology filter on one technology, for a
 * form that knows what it is about (an application to a program, say). It is
 * one name, or a list of names in order of preference (a program can name
 * several technologies). The picker first reads the list unfiltered, which
 * also tells it which technologies this source names. It then starts the
 * filter on the first preferred name that is among them, and reads again.
 * So a preference the source does not know never leaves the list empty with
 * a filter the owner did not choose; it is simply not applied, and the
 * filter starts on "All technologies". It is looked at once for each source:
 * after that the filter is the owner's, and "All technologies" is one choice
 * away. Choosing another source (RecordSourceSwitch) starts the picker
 * again, so the start is worked out again from what the new source names.
 *
 * HOW A TECHNOLOGY NAME IS SPELLED (#1985). Every name the server gives, in
 * a row or in the list for the pull-down, is read in the portal's provider
 * list's spelling when that list has the name, whatever its capitals. A
 * certification stores its vendor in lower case ('azure') where a talk, a
 * live piece and a program store 'Azure'; read this way they are one name,
 * so the filter and a form's preference work across all three. A name the
 * provider list does not have is left as it is, and must match a preference
 * letter for letter: 'Example Cloud' and 'example cloud' are different
 * names. The value sent to the server is the name as shown here; its filter
 * ignores capitals, so it finds the same rows. lib/recordTechnology.js has
 * both rules.
 *
 * `fields` asks the server for more about each row than its title, date,
 * link and technology (#1984): a live piece's `summary`, a certification's
 * `examCode`. Each source lists the extra fields it has (lib/recordSources.js),
 * and only the names the chosen source has are sent, so a form that offers
 * several sources can name every field it wants. The form reads a field with
 * `recordField(row, name)`, which answers '' for a row that lacks it. Without
 * `fields` the request is the one it always was.
 *
 * THE SEARCH BOX SAYS WHAT IT SEARCHES. The server looks for the search text
 * in the titles, and also in the extra fields that were asked for. So the
 * box is labelled "Search titles" on its own, and "Search titles and
 * summaries" when the summary was asked for (lib/recordPickerFields.js has
 * the words for each field, and the rules for what is asked).
 *
 * `detailField` names one extra field to show on each row, as one grey line
 * under the title, cut at the row's width with the whole text in its
 * tooltip. It is drawn as text, never as HTML. A row that has nothing in
 * that field has no such line. Naming it also asks the server for it, so a
 * form need not list it in `fields` as well. A screen reader says the line
 * as the row's description, after its name: the name stays the title, the
 * date and the technology, however long the line is.
 *
 * `title` names the group for a screen reader; it is not drawn, because the
 * dialog or section around the picker already has a heading.
 *
 * ONE LINE SAYS WHERE THINGS STAND, and it is always there: how many rows
 * are available, that nothing matches, or that the list is being read. It is
 * a status region (`role="status"`), so a screen reader is told when it
 * changes. A failed read is an alert instead, with a Try again button.
 *
 * "Select all available" acts only on the list that was asked for (#2035).
 * While a newer answer is on its way, or typing has not been sent yet, the
 * rows on screen are the last answer's, which may hold rows the new search
 * or filter will hide. Above all just after a list opens with a starting
 * technology: the whole list is drawn first, then the filtered one is asked
 * for. So until the answer to what is asked has landed, the button is held
 * back (`aria-disabled`, so the keyboard still reaches it) and a press does
 * nothing.
 *
 * Typing waits a quarter of a second before asking the server, so a word is
 * one request and not one per letter. Rows on screen stay there while the
 * next answer is on its way, and an older answer never replaces a newer one
 * (useRecordRead, below).
 *
 * A new `source` starts again from an empty search: the inner component is
 * keyed on it.
 */
import React, { useEffect, useId, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TabError } from '@/components/admin/integrations/TabNotice';
import { storedProviderLabel } from '@/config/admin';
import { askedFields, readOptions, searchLabel } from '@/lib/recordPickerFields';
import { hasPreference, inListSpelling, startTechnology } from '@/lib/recordTechnology';
import {
  RECORD_LIMIT_DEFAULT,
  RECORD_QUERY_MAX_CHARS,
  loadRecords,
  recordField,
  recordSourceById,
} from '@/lib/recordSources';
import { cn } from '@/lib/utils';

/** How long typing must pause before the search is sent, in milliseconds. */
export const SEARCH_DELAY_MS = 250;

const NO_IDS = Object.freeze([]);
const NOTHING = Object.freeze({ rows: NO_IDS, total: 0, technologies: NO_IDS });

/**
 * What the picker says when the list could not be read (#2035). Never the
 * error's own text, which can be the server's sentence or a timeout message
 * with the request's address in it: only the status code is looked at, the
 * way the read of one recording does it (interviews/recordingPick.js).
 */
export const LIST_WORDS = Object.freeze({
  notFound: 'Could not read the list: the server did not find it.',
  notAllowed: 'Could not read the list: this sign-in is not allowed to see it.',
  unreachable: 'Could not read the list: could not reach the server.',
  failed: 'Could not read the list: the server could not answer just now.',
});

/**
 * The fixed words for a failed list read, chosen from the status code alone.
 * No status at all means the request never got an answer (no network, or it
 * timed out).
 *
 * @param {{ status?: number }|null|undefined} err what the read threw
 * @returns {string}
 */
export function describeError(err) {
  const status = err?.status;
  if (status === 404) return LIST_WORDS.notFound;
  if (status === 401 || status === 403) return LIST_WORDS.notAllowed;
  if (!Number.isInteger(status) || status <= 0) return LIST_WORDS.unreachable;
  return LIST_WORDS.failed;
}

// `block`, so the pull-down starts a line of its own under its label at every
// width, the way the search box sits under "Search titles".
const SELECT =
  'block h-8 min-w-0 w-full rounded-md border border-border bg-background px-2 text-xs sm:w-48';
const FOCUS =
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary';

/**
 * One read of the list per request, where a request is a new search, a new
 * filter, or a press of Try again.
 *
 * It answers what is on screen and whether a read is under way:
 *
 *   rows, total   the last answer that landed (emptied by a failed read, so
 *                 no old rows sit beside an error that says they could not
 *                 be read)
 *   technologies  the last technologies the server named. They are kept
 *                 through a failed read, so the pull-down does not vanish
 *                 from under the person using it.
 *   loaded        the last read landed
 *   reading       a read is under way
 *   error         why the last read failed; held back while a new read is
 *                 under way, so an old failure is not shown beside a search
 *                 that has not answered yet
 *   retry         read again
 *
 * An answer is kept together with the request it answers. Only the newest
 * request may set what is shown: a slow, older answer that lands late is
 * dropped, and so is one that lands after the picker has gone.
 *
 * Why not the shared useGuardedLoad: it does not say that a read started by
 * a changed search is under way (only the first read and a refresh), and it
 * forgets everything on a failure. The status line and the pull-down need
 * both.
 */
function useRecordRead(load) {
  const [attempt, setAttempt] = useState(0);
  const request = useMemo(() => ({ load, attempt }), [load, attempt]);
  const [settled, setSettled] = useState({
    request: null,
    answer: NOTHING,
    loaded: false,
    error: '',
    technologies: NO_IDS,
  });

  useEffect(() => {
    let newest = true;
    request.load().then(
      (answer) => {
        if (!newest) return;
        setSettled({
          request,
          answer,
          loaded: true,
          error: '',
          technologies: answer.technologies,
        });
      },
      (err) => {
        if (!newest) return;
        setSettled((was) => ({
          request,
          answer: NOTHING,
          loaded: false,
          error: describeError(err),
          technologies: was.technologies,
        }));
      }
    );
    return () => {
      newest = false;
    };
  }, [request]);

  const reading = settled.request !== request;
  return {
    rows: settled.answer.rows,
    total: settled.answer.total,
    technologies: settled.technologies,
    loaded: settled.loaded,
    reading,
    error: reading ? '' : settled.error,
    retry: () => setAttempt((n) => n + 1),
  };
}

/**
 * A row's technology in words. A row of a kind that may name several (a
 * talk) carries them all as `technologies`; any other row has the one in
 * `technology`, or none.
 *
 * A name from the portal's provider list is shown by its label, the way the
 * rest of the admin shows it ('Aws' as 'AWS'); any other text, such as a
 * certification's issuer typed by hand, is shown as it is stored.
 */
function technologyWords(row) {
  const names = Array.isArray(row.technologies) ? row.technologies : [row.technology];
  return names.map(storedProviderLabel).filter(Boolean).join(', ');
}

/** The words after a row's title: its date, its technology, and anything else to say about it. */
function rowFacts(row, ...more) {
  return [row.date || 'undated', technologyWords(row), ...more].filter(Boolean).join(' · ');
}

/**
 * "2 available · 1 already used · 40 more not shown": the figures above the
 * list. `reasons` holds, for each row that cannot be chosen, the words that
 * say why; each different reason gets its own count.
 */
function countsLine({ rows, reasons, total, full, maxSelected }) {
  const parts = [`${rows.length - reasons.length} available`];
  for (const reason of new Set(reasons)) {
    parts.push(`${reasons.filter((words) => words === reason).length} ${reason}`);
  }
  if (total > rows.length) parts.push(`${total - rows.length} more not shown`);
  if (full) parts.push(`${maxSelected} chosen, the most at one time`);
  return parts.join(' · ');
}

/**
 * The one line that says where things stand. Rows on screen: the figures,
 * kept while a new answer is on its way. No rows: that the list is being
 * read, that nothing matches, or that the source is empty. A failed read:
 * nothing here, because the alert beside it says it.
 */
function statusLine({ read, label, narrowed, counts }) {
  if (read.rows.length > 0) return counts;
  if (read.reading) return `Reading ${label.toLowerCase()}…`;
  if (!read.loaded) return '';
  return narrowed ? 'Nothing matches.' : `No ${label.toLowerCase()} yet.`;
}

/** How a row with no detail line is named: by its own text, as it always was. */
const NAMED_BY_ITS_TEXT = Object.freeze({ control: Object.freeze({}) });

/**
 * How a row that shows a detail line is named for a screen reader. Its name
 * is its title and its facts (date, technology, why it cannot be chosen),
 * and the detail line is its description, said after the name. Without this
 * the whole line, up to 280 characters of summary, would be part of every
 * row's name.
 *
 * `base` is an id of the row's own. The answer holds the ids for the three
 * pieces of text, and `control`, the two attributes for the row's button or
 * checkbox. A row with no detail line gets no ids and no attributes.
 */
function rowNaming(base, detail) {
  if (!detail) return NAMED_BY_ITS_TEXT;
  const ids = { title: `${base}-title`, facts: `${base}-facts`, detail: `${base}-detail` };
  return {
    ...ids,
    control: { 'aria-labelledby': `${ids.title} ${ids.facts}`, 'aria-describedby': ids.detail },
  };
}

/**
 * The one line a row shows under its title when the form named a field to
 * show (`detailField`): that field's text, cut at the row's width, with the
 * whole of it in the tooltip. Nothing for a row with nothing in the field.
 * The text is the record's own words, drawn as text and never as HTML.
 */
function RowDetail({ id, words }) {
  if (!words) return null;
  return (
    <span
      id={id}
      className="line-clamp-1 min-w-0 break-words text-xs font-normal text-muted-foreground"
      title={words}
    >
      {words}
    </span>
  );
}

/**
 * One row as a checkbox with its label. A row that cannot be chosen (already
 * used, refused by the form's own rule, or the limit is reached) is switched
 * off. One already used is shown ticked. `reason` is why the row cannot be
 * chosen, in words, or '' when there is nothing to say. `detail` is the text
 * of the row's detail line, '' for none.
 */
function CheckRow({ id, row, used, reason, checked, blocked, detail, onToggle }) {
  const naming = rowNaming(id, detail);
  return (
    <li className="flex items-start gap-2 text-sm">
      <input
        id={id}
        type="checkbox"
        className="mt-1 shrink-0"
        checked={used || checked}
        disabled={blocked}
        onChange={onToggle}
        {...naming.control}
      />
      <label htmlFor={id} className={cn('min-w-0', reason && 'text-muted-foreground')}>
        <span id={naming.title} className="line-clamp-2 break-words" title={row.title}>
          {row.title}
        </span>{' '}
        <RowDetail id={naming.detail} words={detail} />
        <span id={naming.facts} className="text-xs text-muted-foreground">
          · {rowFacts(row, reason)}
        </span>
      </label>
    </li>
  );
}

/**
 * One row as a button that picks it. A row that cannot be chosen (`reason`
 * says why, in words) is marked `aria-disabled` and its press does nothing;
 * it is not switched off, so the keyboard still reaches it and a screen
 * reader reads why. The row chosen so far says so in words and through
 * `aria-pressed`. `detail` is the text of the row's detail line, '' for
 * none, and `id` an id of the row's own for naming it (rowNaming).
 */
function ChoiceRow({ id, row, reason, chosen, detail, onSelect }) {
  const naming = rowNaming(id, detail);
  return (
    <li>
      <button
        type="button"
        aria-disabled={Boolean(reason) || undefined}
        aria-pressed={chosen === null ? undefined : chosen}
        {...naming.control}
        onClick={() => {
          if (!reason) onSelect?.(row);
        }}
        className={cn(
          'flex w-full min-w-0 flex-col items-start rounded-md px-2 py-2 text-left text-sm hover:bg-muted aria-disabled:cursor-not-allowed aria-disabled:text-muted-foreground aria-disabled:hover:bg-transparent',
          chosen && 'font-medium',
          FOCUS
        )}
      >
        <span id={naming.title} className="line-clamp-2 min-w-0 break-words" title={row.title}>
          {row.title}
        </span>
        <RowDetail id={naming.detail} words={detail} />
        <span id={naming.facts} className="text-xs font-normal text-muted-foreground">
          {rowFacts(row, reason, chosen && 'chosen')}
        </span>
      </button>
    </li>
  );
}

/**
 * The search box and, when the source names any technology, the technology
 * pull-down. `searchWords` is the box's label, which says what is searched.
 */
function PickerFilters({
  id,
  searchWords,
  search,
  onSearch,
  technology,
  onTechnology,
  technologies,
}) {
  // The chosen technology is always among the choices, so the control never
  // shows a value it does not list.
  const options =
    technology && !technologies.includes(technology) ? [technology, ...technologies] : technologies;
  return (
    <div className="flex flex-wrap items-end gap-4">
      <div className="min-w-0 flex-1">
        <Label className="text-xs" htmlFor={`${id}-search`}>
          {searchWords}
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
            {/* The label is what is shown; the value sent to the server is the name in the provider list's spelling, or as stored for a name that list does not have. */}
            {options.map((name) => (
              <option key={name} value={name}>
                {storedProviderLabel(name)}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

/** What a row says when the form's own rule could not be worked out for it. */
export const RULE_FAILED = 'could not be checked';

/**
 * What the form's own rule says about one row, as words: '' when the row can
 * be chosen. Whatever the rule answers is made into text, so a rule that
 * answers `true` or a number never puts something odd on the row.
 *
 * A rule that throws does not take the picker down, and its row CANNOT be
 * chosen (it says RULE_FAILED). That is the safe side: the rule is there to
 * keep something out (a row with no link, one already posted), so a row it
 * could not judge is not let through. The cost of being wrong that way is
 * small: the owner types the value by hand.
 */
function ruleWords(blockedReason, row) {
  if (!blockedReason) return '';
  try {
    const words = blockedReason(row);
    return words ? String(words) : '';
  } catch {
    return RULE_FAILED;
  }
}

/**
 * Which rows can be chosen and what is chosen: which ids count, whether the
 * limit is reached, and the two ways the list changes (many choices).
 *
 * `whyNot(row)` is the one answer to "can this row be chosen": the words
 * that say why not (`disabledReason` for an id in `disabledIds`, otherwise
 * whatever the form's own `blockedReason` answers), or '' when it can. The
 * rule is asked once for each row on screen each time the picker is drawn.
 *
 * A chosen id that cannot be chosen any more neither counts toward the limit
 * nor is handed back: one in `disabledIds`, or one whose row is on screen
 * and refused by the rule. The rule reads a row, so a chosen id whose row a
 * search has hidden cannot be judged and is kept.
 */
function useChoices({
  rows,
  selected,
  disabledIds,
  disabledReason,
  blockedReason,
  maxSelected,
  onChange,
}) {
  const disabled = useMemo(() => new Set(disabledIds.map(String)), [disabledIds]);
  const isUsed = (row) => disabled.has(String(row.id));
  const reasons = new Map(
    rows.map((row) => [
      String(row.id),
      isUsed(row) ? disabledReason || 'already used' : ruleWords(blockedReason, row),
    ])
  );
  const whyNot = (row) => reasons.get(String(row.id)) || '';
  const live = selected.filter((x) => !disabled.has(String(x)) && !reasons.get(String(x)));
  const chosen = new Set(live.map(String));
  const room = Number.isInteger(maxSelected) ? Math.max(0, maxSelected - live.length) : Infinity;
  const isChosen = (row) => chosen.has(String(row.id));
  return {
    isUsed,
    isChosen,
    whyNot,
    full: room === 0,
    toggle(row) {
      if (isChosen(row)) onChange?.(live.filter((x) => String(x) !== String(row.id)));
      else if (room > 0) onChange?.([...live, row.id]);
    },
    /** Adds the rows on screen that can still be chosen, up to the limit; earlier choices are kept. */
    selectAll() {
      const more = rows.filter((row) => !whyNot(row) && !isChosen(row)).map((row) => row.id);
      onChange?.([...live, ...more.slice(0, room)]);
    },
  };
}

/** The text of a row's detail line: the field the form named to show, or '' when it named none. */
const detailWords = (row, field) => (field ? recordField(row, field) : '');

/**
 * The rows on screen, in their box: a checkbox each when many may be chosen,
 * a button each when one is. Nothing is drawn while there are no rows; the
 * status line above says why.
 *
 * `whyNots` holds, in the rows' order, why each row cannot be chosen ('' for
 * one that can); `full` says the most that may be chosen has been reached.
 */
function PickerRows({
  id,
  rows,
  whyNots,
  multiple,
  full,
  choices,
  selectedId,
  detailField,
  onSelect,
}) {
  if (rows.length === 0) return null;
  return (
    <ul className="max-h-72 space-y-1 overflow-y-auto rounded-md border border-border p-2">
      {rows.map((row, index) =>
        multiple ? (
          <CheckRow
            key={row.id}
            id={`${id}-row-${index}`}
            row={row}
            used={choices.isUsed(row)}
            reason={whyNots[index]}
            checked={choices.isChosen(row)}
            blocked={Boolean(whyNots[index]) || (full && !choices.isChosen(row))}
            detail={detailWords(row, detailField)}
            onToggle={() => choices.toggle(row)}
          />
        ) : (
          <ChoiceRow
            key={row.id}
            id={`${id}-row-${index}`}
            row={row}
            reason={whyNots[index]}
            chosen={selectedId === undefined ? null : String(row.id) === String(selectedId)}
            detail={detailWords(row, detailField)}
            onSelect={onSelect}
          />
        )
      )}
    </ul>
  );
}

function PickerBody({
  source,
  title,
  onSelect,
  selectedId,
  multiple = false,
  selected = NO_IDS,
  onChange,
  maxSelected,
  disabledIds = NO_IDS,
  disabledReason = 'already used',
  blockedReason,
  preferredTechnology = '',
  fields,
  detailField,
  limit = RECORD_LIMIT_DEFAULT,
  className,
}) {
  const id = useId();
  const label = recordSourceById(source)?.label || 'Records';
  const asked = askedFields(source, fields, detailField);
  const searchWords = searchLabel(asked);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [technology, setTechnology] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useMemo(() => {
    const options = readOptions({ q: query, technology, limit }, asked);
    // Technology names are read in one spelling (the header says why).
    return () => loadRecords(source, options).then(inListSpelling);
  }, [source, query, technology, limit, asked]);
  const read = useRecordRead(load);
  const { rows } = read;

  // The form's preferred technology is looked at once, when the first answer
  // says which technologies this source names (the header says why it waits).
  // '' is "All technologies", for a preference this source does not name.
  const [preferenceSeen, setPreferenceSeen] = useState(!hasPreference(preferredTechnology));
  if (!preferenceSeen && read.loaded) {
    setPreferenceSeen(true);
    setTechnology(startTechnology(preferredTechnology, read.technologies));
  }

  // The rows on screen are not yet the answer to what is asked: a read is
  // under way, or typing has not been sent. "Select all available" waits.
  const settling = read.reading || search.trim() !== query;

  const choices = useChoices({
    rows,
    selected,
    disabledIds,
    disabledReason,
    blockedReason,
    maxSelected,
    onChange,
  });
  const full = multiple && choices.full;
  // Why each row on screen cannot be chosen, in the rows' order; '' for one that can.
  const whyNots = rows.map((row) => choices.whyNot(row));

  const status = statusLine({
    read,
    label,
    narrowed: Boolean(query || technology),
    counts: countsLine({
      rows,
      reasons: whyNots.filter(Boolean),
      total: read.total,
      full,
      maxSelected,
    }),
  });

  return (
    <div role="group" aria-label={title || label} className={cn('space-y-2', className)}>
      <PickerFilters
        id={id}
        searchWords={searchWords}
        search={search}
        onSearch={setSearch}
        technology={technology}
        onTechnology={setTechnology}
        technologies={read.technologies}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <p role="status" className="mb-0 flex min-h-4 items-center gap-2">
          {read.reading && rows.length === 0 && (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          )}
          {status}
        </p>
        {multiple && rows.length > 0 && (
          <button
            type="button"
            aria-disabled={settling || undefined}
            className={cn(
              'rounded underline aria-disabled:cursor-not-allowed aria-disabled:opacity-60',
              FOCUS
            )}
            onClick={() => {
              if (!settling) choices.selectAll();
            }}
          >
            Select all available
          </button>
        )}
      </div>
      <TabError message={read.error} onRetry={read.retry} />
      <PickerRows
        id={id}
        rows={rows}
        whyNots={whyNots}
        multiple={multiple}
        full={full}
        choices={choices}
        selectedId={selectedId}
        detailField={detailField}
        onSelect={onSelect}
      />
    </div>
  );
}

/**
 * @param {object} props
 * @param {string} props.source a record source id (lib/recordSources.js RECORD_SOURCES)
 * @param {string} [props.title] the group's name for a screen reader; the source's label when not given
 * @param {(row: object) => void} [props.onSelect] one choice: called with the row that was pressed
 * @param {string|null} [props.selectedId] one choice: the id chosen so far, marked on its row; leave it out when the form does not keep one
 * @param {boolean} [props.multiple] many choices, through `selected` and `onChange`
 * @param {string[]} [props.selected] the ids chosen so far (many choices)
 * @param {(ids: string[]) => void} [props.onChange] gets the new list of ids (many choices)
 * @param {number} [props.maxSelected] the most ids that may be chosen at one time (many choices)
 * @param {string[]} [props.disabledIds] ids shown but not selectable
 * @param {string} [props.disabledReason] the words that mark such a row, "already used" when not given
 * @param {(row: object) => string} [props.blockedReason] the form's own rule: why a row cannot be chosen, in a few words, or '' when it can. It is run for every row each time the picker is drawn, so it should be quick and should not throw; a row it throws on is shown as "could not be checked" and cannot be chosen
 * @param {string|string[]} [props.preferredTechnology] a technology to start the filter on, or several in order of preference: the filter starts on the first one this source names, and on "All technologies" when it names none of them. A name on the portal's provider list matches whatever its capitals; any other name must match letter for letter
 * @param {string[]} [props.fields] extra fields to ask the server for on each row, by name (a live piece's `summary`, a certification's `examCode`); none when not given. Only the names the source has are sent, the search then also looks in them, and the form reads one with `recordField`
 * @param {string} [props.detailField] one extra field to show on each row, as one grey line under the title; none when not given. Naming it asks the server for it too
 * @param {number} [props.limit] how many rows to ask for (50 when not given, 200 at most)
 * @param {string} [props.className]
 */
export default function RecordPicker(props) {
  return <PickerBody key={props.source} {...props} />;
}
