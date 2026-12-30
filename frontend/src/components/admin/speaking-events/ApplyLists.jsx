/**
 * The left column of the Events to apply to tab: the filters, the rows in their
 * sections, and the line that says how many events were taken off. ApplyTab
 * owns the state and draws each row; this file decides which rows each
 * section shows.
 */
import React from 'react';
import { Link } from 'react-router';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import EmptyState from '@/components/admin/shared/EmptyState';
import ClosedSection from './ClosedSection';
import { savedAsRow, splitClosed } from './closedEvents';
import { SettingsNote } from './FutureEventsCard';
import { tabHref } from './tabs';
import { FUTURE_EVENTS_CHOICES } from '@/lib/futureEventsSettings';
import { ESTIMATE_LABEL, filterEvents, isDropped, viewLabel } from './applyModel';
import { sortEvents, sortLabel } from './sortEvents';
import ModelIndicator from '@/components/admin/shared/ModelIndicator';

/** One pull-down over the list: its label, and a choice per value. */
function ListChoice({ id, label, value, choices, words, onPick, width }) {
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        className={`site-field mt-1 ${width}`}
        value={value}
        onChange={(e) => onPick(e.target.value)}
      >
        {choices.map((choice) => (
          <option key={choice || 'none'} value={choice}>
            {words(choice)}
          </option>
        ))}
      </select>
    </div>
  );
}

/** The search box, and Show and Sort by, whose choices are remembered (useFutureEventsSettings.js). */
function Filters({ search, setSearch, status, setStatus, sort, setSort }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-48 flex-1">
        <Label htmlFor="apply-search">Search events</Label>
        <Input
          id="apply-search"
          className="mt-1"
          placeholder="Name, city, country, kind…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <ListChoice
        id="apply-status"
        label="Show"
        value={status}
        choices={FUTURE_EVENTS_CHOICES.view}
        words={viewLabel}
        onPick={setStatus}
        width="w-36"
      />
      <ListChoice
        id="apply-sort"
        label="Sort by"
        value={sort}
        choices={FUTURE_EVENTS_CHOICES.sort}
        words={sortLabel}
        onPick={setSort}
        width="w-40"
      />
    </div>
  );
}

/** What an estimate is compared with, or why the button is off. */
function TopicsLine({ topics, canEstimate }) {
  const count = `${topics.count} talk topic${topics.count === 1 ? '' : 's'}`;
  return (
    <>
      <p className="text-sm text-muted-foreground" data-testid="topics-line">
        {canEstimate
          ? `An estimate compares an event’s page with your ${count}${topics.hasBio ? ' and your bio' : ''} (from: ${topics.from.join('; ')}). ${ESTIMATE_LABEL}; it is made only when you press Estimate.`
          : 'No talk topics were found, so Estimate is off. Add a topic or session titles to an event on the Upcoming tab (Enrich), or a bio on the Settings tab.'}
      </p>
      {canEstimate && <ModelIndicator task="speakingEstimate" />}
    </>
  );
}

/** The rows, or what to do when there are none. */
function EventList({ list, shown, elsewhere, filtered, children }) {
  // `list.events` here is every row the tab could show: the directory's and
  // the owner's own (ApplyTab passes the merged list).
  if (shown.length > 0) {
    return (
      <ul className="space-y-3" aria-label="Events to apply to">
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
export function sectionsFor({ events, saved, today, search, status, sort, daysKept }) {
  const { current, closed, left } = splitClosed(
    [...events, ...saved.map(savedAsRow)],
    today,
    daysKept
  );
  const byName = isDropped(status);
  const pick = (rows) => sortEvents(filterEvents(rows, { search, status }), sort, today);
  const matching = pick(current);
  return {
    shown: matching.filter((row) => !row.saved),
    saved: matching.filter((row) => row.saved),
    closed: pick(byName ? [...closed, ...left] : closed),
    // The ones taken off that no part of the tab is showing.
    hidden: byName ? 0 : left.length,
  };
}

/** How many events were taken off, with the way to them; nothing when none was. */
function LeftNote({ count, daysKept }) {
  if (count === 0) return null;
  return (
    <p className="mb-0 text-sm text-muted-foreground">
      {count} declined or not going {count === 1 ? 'event was' : 'events were'} taken off this list
      after {daysKept} days.{' '}
      <Link to={tabHref('settings')} className="underline">
        See {count === 1 ? 'it' : 'them'} on Settings
      </Link>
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
  settings,
  renderRow,
  renderClosed,
  savedList,
}) {
  const { shown, closed: closedShown } = parts;
  const { daysKept } = settings.values;
  const filtered = filters.status !== 'all' || filters.search.trim() !== '';
  const hasOwn = events.some((row) => row.manual);
  return (
    <>
      {(list.keySet || hasOwn || list.saved.length > 0) && <Filters {...filters} />}
      <SettingsNote settings={settings} />
      {(list.keySet || hasOwn) && (
        <>
          {/* About the estimate, which only directory events have. */}
          {list.keySet && <TopicsLine topics={list.topics} canEstimate={canEstimate} />}
          {/* A changed row may move to another section, so the change is said here too. */}
          <p role="status" className={doneText ? 'mb-0 text-sm text-muted-foreground' : 'sr-only'}>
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
      <ClosedSection count={closedShown.length} daysKept={daysKept}>
        {closedShown.map((row) => renderClosed(row))}
      </ClosedSection>
      <LeftNote count={parts.hidden} daysKept={daysKept} />
    </>
  );
}
