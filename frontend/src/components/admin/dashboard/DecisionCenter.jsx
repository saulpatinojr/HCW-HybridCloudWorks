/**
 * Waiting for you: everything across the platform that waits on a decision,
 * newest first, at the top of Home (#1013, #1014). One read, POST
 * getDecisionCenter (functions/src/lib/decision-center.js), which Home makes
 * and hands down, because its own title counts the same items.
 *
 * Each row opens that item at its stage (lib/itemLinks.js decisionHref). When
 * the items are of more than one kind, chips above the rows show one kind
 * alone; the choice is in the address as `?decisions=`, so Back from an item
 * returns to the same rows:
 *
 *   Everything        all of it, newest first
 *   Frameworks        framework items awaiting review
 *   Queues            the Review queue (in_review included) and Editor work
 *   Pipelines         forge-ready and staged content, transcripts, chapters,
 *                     newsletter issues, social posts, Forge Studio failures
 *   Governance        open workflow alerts, unresolved Key Vault references,
 *                     cost warnings, server changes waiting for a deploy
 *   Other actions     Coder Corner reviews, due reminders, Ambassador deadlines
 *
 * A source that could not be read is named above the rows, with its own page
 * to open instead; the rest still show.
 */
import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AlertTriangle, CheckCircle, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Row, Rows } from '@/components/admin/shared/Rows';
import FilterChips from '@/components/shared/FilterChips';
import EmptyState from '@/components/admin/shared/EmptyState';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import { postJSON } from '@/lib/api';
import { decisionHref, isAllowedOutsideLink } from '@/lib/itemLinks';
import {
  DECISIONS_PARAM,
  DECISION_TABS,
  DEFAULT_DECISION_TAB,
  EMPTY_TEXT,
  SOURCE_PAGES,
  VISIBLE_ROWS,
  itemsForTab,
  kindLabel,
  resolveDecisionTab,
  sourcesForTab,
  stageLabel,
  stageVerb,
  waitingLabel,
} from './decisionCenterModel';

const EMPTY = Object.freeze({ items: [], counts: {}, sources: [], errors: [] });
const loadDecisions = () => postJSON('getDecisionCenter', {});
const describeError = (err) => err?.message || 'The decisions waiting could not be read.';

/** The priority cue: words and an icon, never colour alone. Normal says nothing. */
function PriorityCue({ priority }) {
  if (priority === 'high') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-destructive/40 bg-destructive/5 px-2 py-0.5 text-xs font-medium text-destructive">
        <AlertTriangle className="h-4 w-4" aria-hidden="true" /> High
      </span>
    );
  }
  if (priority === 'low') {
    return (
      <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
        Low
      </span>
    );
  }
  return null;
}

/**
 * A row's button: inside the admin, a router link; the one outside page an
 * item may open (the server deploy workflow on GitHub, #1971), a plain link
 * in a new tab, so Home stays open behind it.
 */
function RowButton({ item }) {
  const href = decisionHref(item);
  const verb = stageVerb(item.stage);
  const outside = isAllowedOutsideLink(href);
  return (
    <Button asChild variant="outline" size="sm">
      {outside ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${verb}: ${item.title} (opens GitHub in a new tab)`}
        >
          {verb}
        </a>
      ) : (
        <Link to={href} aria-label={`${verb}: ${item.title}`}>
          {verb}
        </Link>
      )}
    </Button>
  );
}

function DecisionRow({ item, nowMs }) {
  const line = [
    kindLabel(item.kind),
    stageLabel(item.stage),
    item.detail,
    waitingLabel(item.waitingSince, nowMs),
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <Row
      title={item.title}
      facts={item.priority === 'normal' ? null : <PriorityCue priority={item.priority} />}
      actions={<RowButton item={item} />}
    >
      {line}
    </Row>
  );
}

/** The sources this tab could not read, each with its own page to open instead. */
function SourceErrors({ rows, onRetry }) {
  if (rows.length === 0) return null;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
    >
      <ul className="min-w-0 space-y-1">
        {rows.map((row) => (
          <li key={row.id}>
            {row.error}{' '}
            {SOURCE_PAGES[row.id] && (
              <Link to={SOURCE_PAGES[row.id]} className="underline underline-offset-2">
                Open {row.label}
              </Link>
            )}
          </li>
        ))}
      </ul>
      <Button variant="outline" size="sm" onClick={onRetry}>
        <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" /> Try again
      </Button>
    </div>
  );
}

/** Sources whose read window was full: there may be more than shown. */
function MoreThanShown({ rows }) {
  if (rows.length === 0) return null;
  return (
    <p className="text-sm text-muted-foreground">
      Showing the newest items from{' '}
      {rows.map((row, index) => (
        <React.Fragment key={row.id}>
          {index > 0 && ', '}
          <Link to={SOURCE_PAGES[row.id] ?? '/admin'} className="underline underline-offset-2">
            {row.label}
          </Link>
        </React.Fragment>
      ))}
      ; open a list for all of it.
    </p>
  );
}

function RestrictedNote({ rows }) {
  if (rows.length === 0) return null;
  return (
    <p className="text-sm text-muted-foreground">
      Not shown for your role: {rows.map((row) => row.label).join(', ')}.
    </p>
  );
}

function DecisionList({ items, tab, nowMs }) {
  const [expanded, setExpanded] = useState(false);
  if (items.length === 0) {
    const empty = EMPTY_TEXT[tab] ?? EMPTY_TEXT[DEFAULT_DECISION_TAB];
    return (
      <EmptyState compact icon={CheckCircle} title={empty.title} description={empty.description} />
    );
  }
  const shown = expanded ? items : items.slice(0, VISIBLE_ROWS);
  return (
    <>
      <Rows label="Waiting for you">
        {shown.map((item) => (
          <DecisionRow key={item.id} item={item} nowMs={nowMs} />
        ))}
      </Rows>
      {items.length > shown.length && (
        <Button variant="outline" size="sm" onClick={() => setExpanded(true)}>
          Show all {items.length}
        </Button>
      )}
    </>
  );
}

function DecisionBody({ load, tab, nowMs }) {
  const data = load.data || EMPTY;
  if (load.loading) {
    return (
      <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground" role="status">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Reading what is waiting…
      </p>
    );
  }
  if (load.error) {
    return (
      <EmptyState
        compact
        variant="error"
        title="The decisions waiting could not be read"
        description={load.error}
        onRetry={load.refresh}
      />
    );
  }
  const rows = sourcesForTab(data.sources || [], tab);
  return (
    <div className="space-y-4">
      <SourceErrors rows={rows.filter((row) => row.error)} onRetry={load.refresh} />
      <DecisionList key={tab} items={itemsForTab(data.items || [], tab)} tab={tab} nowMs={nowMs} />
      <MoreThanShown rows={rows.filter((row) => row.truncated)} />
      <RestrictedNote rows={rows.filter((row) => row.restricted)} />
    </div>
  );
}

/** Home's read of the decisions waiting; Home passes the answer to DecisionCenter. */
export function useDecisions(enabled = true) {
  return useGuardedLoad(loadDecisions, { enabled, empty: EMPTY, describeError });
}

/** The kinds that hold something, and the one chosen, as chips; none when all are one kind. */
function KindChips({ tab, counts, onSelect }) {
  const kinds = DECISION_TABS.filter(
    ({ id }) => id === DEFAULT_DECISION_TAB || id === tab || counts[id] > 0
  );
  if (kinds.length < 3 && tab === DEFAULT_DECISION_TAB) return null;
  return (
    <FilterChips
      label="Show"
      value={tab}
      onChange={onSelect}
      options={kinds.map(({ id, label }) => ({ value: id, label: `${label} ${counts[id] ?? 0}` }))}
    />
  );
}

/**
 * @param {{ load: object, now?: () => number }} props `load` is `useDecisions()`; `now` is for tests
 */
export default function DecisionCenter({ load, now = Date.now }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = resolveDecisionTab(searchParams.get(DECISIONS_PARAM));
  const counts = (load.data || EMPTY).counts || {};

  // Replace, not push: Back from an item lands on Home with this choice
  // without first stepping back through every one made on the way.
  const selectTab = (id) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (id === DEFAULT_DECISION_TAB) next.delete(DECISIONS_PARAM);
        else next.set(DECISIONS_PARAM, id);
        return next;
      },
      { replace: true }
    );
  };

  return (
    <section aria-labelledby="home-waiting" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="home-waiting" className="type-section-title m-0 text-ink">
          Waiting for you
        </h2>
        <Button variant="ghost" size="sm" onClick={load.refresh} disabled={load.pending}>
          <RefreshCw
            className={`mr-2 h-4 w-4 ${load.pending ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          Look again
        </Button>
      </div>
      <KindChips tab={tab} counts={counts} onSelect={selectTab} />
      <DecisionBody load={load} tab={tab} nowMs={now()} />
    </section>
  );
}
