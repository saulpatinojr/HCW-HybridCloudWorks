/**
 * Upcoming and Past (#573): one list of sessions each, split by date from the
 * rows the one-scroll page showed together. Upcoming is today or later
 * (soonest first, undated last); Past is
 * what was delivered (newest first) with its slides and event links, still
 * editable so a recording or deck can be added afterwards.
 *
 * Both need Sessionize and the stored overrides, which the page holds. The
 * stored rows render as soon as the store has landed and Sessionize has
 * answered either way (ADR 0033, Spotlight slice): a Sessionize outage shows
 * its error above the list and every stored row below it as a manual entry,
 * where before the whole tab was the error and the manual entries vanished
 * with it. The list waits for Sessionize to SETTLE so a stored override is
 * never shown as a manual entry for the moment before its event arrives —
 * Enrich on that row would write a second record.
 *
 * Search and the status filter are the tab's own (ADR 0033 §4).
 *
 * An entry the owner added and marked Declined or Not going comes off these
 * lists on the same day as on Events to apply to (closedEvents.js), and the tab
 * says how many. Choosing a status shows every entry that has it.
 */

import React, { useState } from 'react';
import { Link } from 'react-router';
import FilterChips from '@/components/shared/FilterChips';
import { Search } from 'lucide-react';
import EmptyState from '@/components/admin/shared/EmptyState';
import { TalkRows } from './EventTables';
import { EditorNotices, ReadsStatus, RefreshButton, refreshAll } from './TabParts';
import { todayDay } from './applyModel';
import { hasLeft } from './closedEvents';
import { manualRow } from './manualOpportunities';
import { tabHref } from './tabs';
import { filterRows, speakingStatusInfo, splitByDate, statusesIn } from './eventModel';

const COPY = {
  upcoming: {
    label: 'your talks',
    list: 'Talks coming up',
    empty: 'No talks coming up.',
    emptyHint:
      'Press Add a talk for one you have in mind, or Update from Sessionize to bring in the ones listed there.',
  },
  past: {
    label: 'your talks',
    list: 'Past talks',
    empty: 'No past talks yet.',
    emptyHint: 'A talk moves here the day after its date.',
  },
};

/** True when both reads have said what they have to say, even if one failed. */
export const canListRows = (sessionize, stored) =>
  stored.loaded && !stored.error && (sessionize.loaded || Boolean(sessionize.error));

function Filters({ search, setSearch, status, setStatus, statuses }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative min-w-56 flex-1 basis-64 md:max-w-sm">
        <Search
          className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-2"
          aria-hidden="true"
        />
        <input
          type="search"
          className="site-field pl-12"
          aria-label="Search your talks"
          placeholder="Search your talks"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <FilterChips
        label="Status"
        value={status}
        onChange={setStatus}
        options={[
          { value: '', label: 'All' },
          ...statuses.map((id) => ({ value: id, label: speakingStatusInfo(id).label })),
        ]}
      />
    </div>
  );
}

function SessionLists({ when, rows, editor, filtered }) {
  // One list by date: where a talk came from is not how anyone looks for it.
  const talks = splitByDate([...rows.mergedEvents, ...rows.manualEntries])[when];
  if (talks.length === 0) {
    return filtered ? (
      <EmptyState
        variant="filtered"
        title="No talks match."
        description="Try another word, or press All to see every talk."
      />
    ) : (
      <EmptyState title={COPY[when].empty} description={COPY[when].emptyHint} />
    );
  }
  return (
    <TalkRows label={COPY[when].list} rows={talks} editor={editor} showLinks={when === 'past'} />
  );
}

function SessionsTab({ when, data, editor, settings }) {
  const { daysKept } = settings.values;
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const reads = [data.sessionize, data.stored];
  const busy = reads.some((read) => read.pending);
  const listable = canListRows(data.sessionize, data.stored);
  const filtered = Boolean(search.trim() || status);
  // The statuses the talks on this tab have, so no chip leads to an empty list.
  const here = splitByDate([...data.rows.mergedEvents, ...data.rows.manualEntries])[when];
  const statuses = statusesIn(here, status);
  const matched = listable ? filterRows(data.rows, { search, status }) : data.rows;
  const today = todayDay();
  const kept = status
    ? matched.manualEntries
    : matched.manualEntries.filter((entry) => !hasLeft(manualRow(entry), today, daysKept));
  const rows = { ...matched, manualEntries: kept };
  const leftCount =
    splitByDate(matched.manualEntries)[when].length - splitByDate(kept)[when].length;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Filters
          statuses={statuses}
          search={search}
          setSearch={setSearch}
          status={status}
          setStatus={setStatus}
        />
        <RefreshButton onClick={() => refreshAll(reads)} busy={busy} />
      </div>
      <EditorNotices editor={editor} />
      <ReadsStatus reads={reads} label={COPY[when].label} />
      {listable && <SessionLists when={when} rows={rows} editor={editor} filtered={filtered} />}
      {listable && leftCount > 0 && (
        <p className="m-0 text-sm text-ink-2">
          {leftCount === 1 ? 'One talk' : `${leftCount} talks`} you were declined for or are not
          going to {leftCount === 1 ? 'is' : 'are'} not listed here any more: {daysKept} days have
          passed.{' '}
          <Link
            to={tabHref('settings')}
            className="font-semibold text-link underline decoration-1 underline-offset-4"
          >
            See {leftCount === 1 ? 'it' : 'them'} on Settings
          </Link>
          .
        </p>
      )}
    </div>
  );
}

export function UpcomingTab(props) {
  return <SessionsTab when="upcoming" {...props} />;
}

export function PastTab(props) {
  return <SessionsTab when="past" {...props} />;
}
