/**
 * The left column of the Future Events tab: the filters, the rows in their
 * sections, and the line that says how many events were taken off. ApplyTab
 * owns the state and draws each row; this file decides which rows each
 * section shows.
 */
import React from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import EmptyState from '@/components/admin/shared/EmptyState';
import ClosedSection, { LeavesLine } from './ClosedSection';
import { DAYS_KEPT, savedAsRow, splitClosed } from './closedEvents';
import {
  APPLY_STATUSES,
  ESTIMATE_LABEL,
  applyStatusInfo,
  filterEvents,
  isDropped,
} from './applyModel';

/** The Show choice that lists what the 30-day rule took off. */
const LEFT_FILTER = 'left';
const FILTERS = [
  { id: 'all', label: 'All events' },
  { id: 'open', label: 'Hide Declined and Not going' },
  ...APPLY_STATUSES.map((status) => ({ id: status, label: applyStatusInfo(status).label })),
  { id: LEFT_FILTER, label: `Taken off after ${DAYS_KEPT} days` },
];

/** The search box and the Show filter. */
function Filters({ search, setSearch, status, setStatus }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-48 flex-1">
        <Label className="text-xs" htmlFor="apply-search">
          Search events
        </Label>
        <Input
          id="apply-search"
          className="mt-1 h-8 text-xs"
          placeholder="Name, city, country, kind…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <div>
        <Label className="text-xs" htmlFor="apply-status">
          Show
        </Label>
        <select
          id="apply-status"
          className="mt-1 block h-8 w-56 rounded-md border border-input bg-background px-2 text-xs"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          {FILTERS.map((filter) => (
            <option key={filter.id || 'none'} value={filter.id}>
              {filter.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/** What an estimate is compared with, or why the button is off. */
function TopicsLine({ topics, canEstimate }) {
  const count = `${topics.count} talk topic${topics.count === 1 ? '' : 's'}`;
  return (
    <p className="text-xs text-muted-foreground" data-testid="topics-line">
      {canEstimate
        ? `An estimate compares an event’s page with your ${count}${topics.hasBio ? ' and your bio' : ''} (from: ${topics.from.join('; ')}). ${ESTIMATE_LABEL}; it is made only when you press Estimate.`
        : 'No talk topics were found, so Estimate is off. Add a topic or session titles to an event on the Upcoming tab (Enrich), or a bio on the Settings tab.'}
    </p>
  );
}

/** The rows, or what to do when there are none. */
function EventList({ list, shown, elsewhere, filtered, children }) {
  // `list.events` here is every row the tab could show: the directory's and
  // the owner's own (ApplyTab passes the merged list).
  if (shown.length > 0) {
    return (
      <ul className="space-y-3" aria-label="Future Events">
        {children}
      </ul>
    );
  }
  // The rows that match are in a section below, so "none" would be wrong.
  if (list.status === 'error' || elsewhere) return null;
  return (
    <EmptyState
      compact
      variant={filtered ? 'filtered' : 'empty'}
      title={filtered ? 'No events match these filters.' : 'No open calls for speakers right now.'}
      description={
        filtered
          ? 'Clear the search or choose another option under Show.'
          : 'Events appear here while their call for speakers is open. Press Refresh to read the list again.'
      }
    />
  );
}

/**
 * Which rows each part of the tab shows, for the search and the Show filter.
 * Asking for Declined or Not going by name shows every one, taken off or not.
 */
export function sectionsFor({ events, saved, today, search, status }) {
  const { current, closed, left } = splitClosed([...events, ...saved.map(savedAsRow)], today);
  const showLeft = status === LEFT_FILTER;
  const byName = isDropped(status);
  const matching = filterEvents(current, { search, status });
  return {
    shown: matching.filter((row) => !row.saved),
    saved: matching.filter((row) => row.saved),
    closed: showLeft
      ? filterEvents(left, { search })
      : filterEvents(byName ? [...closed, ...left] : closed, { search, status }),
    showLeft,
    // The ones taken off that no part of the tab is showing.
    hidden: showLeft || byName ? 0 : left.length,
  };
}

/** How many events were taken off, with the way to them; nothing when none was. */
function LeftNote({ count, onShow }) {
  if (count === 0) return null;
  return (
    <p className="mb-0 text-xs text-muted-foreground">
      {count} declined or not going {count === 1 ? 'event was' : 'events were'} taken off this list
      after {DAYS_KEPT} days.{' '}
      <button type="button" className="underline" onClick={onShow}>
        Show {count === 1 ? 'it' : 'them'}
      </button>
    </p>
  );
}

/** The filters, the rows and the sections below them. */
export default function Lists({
  list,
  events,
  parts,
  filters,
  canEstimate,
  doneText,
  today,
  renderRow,
  savedList,
}) {
  const { shown, closed: closedShown, showLeft } = parts;
  const filtered = filters.status !== 'all' || filters.search.trim() !== '';
  const hasOwn = events.some((row) => row.manual);
  return (
    <>
      {(list.keySet || hasOwn || list.saved.length > 0) && <Filters {...filters} />}
      {(list.keySet || hasOwn) && (
        <>
          {/* About the estimate, which only directory events have. */}
          {list.keySet && <TopicsLine topics={list.topics} canEstimate={canEstimate} />}
          {/* A changed row may move to another section, so the change is said here too. */}
          <p role="status" className={doneText ? 'mb-0 text-xs text-muted-foreground' : 'sr-only'}>
            {doneText}
          </p>
          <EventList
            list={{ ...list, events }}
            shown={shown}
            elsewhere={closedShown.length > 0 || (filtered && parts.saved.length > 0)}
            filtered={filtered}
          >
            {shown.map((row) => renderRow(row))}
          </EventList>
        </>
      )}
      {savedList}
      <ClosedSection count={closedShown.length} left={showLeft}>
        {closedShown.map((row) => renderRow(row, <LeavesLine row={row} today={today} />))}
      </ClosedSection>
      <LeftNote count={parts.hidden} onShow={() => filters.setStatus(LEFT_FILTER)} />
    </>
  );
}
