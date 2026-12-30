/**
 * Home: what waits for you, where everything is, and how the site is doing
 * (ADR 0033 §1 Home; the owner approved this order 2026-12-28).
 *
 * The title counts the things that wait, so the first line answers the
 * question Home is opened with. "What each page is for", which introduces the
 * menu for someone who has not seen it, opens from a button
 * (dashboard/DashboardExplore.jsx).
 */
import React from 'react';
import { useNavigate } from 'react-router';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useAuthReady } from '@/hooks/useAuthReady';
import useDashboardCounts from '@/hooks/useDashboardCounts';
import { useAdminRole } from '@/hooks/useAdminRole';
import { Button } from '@/components/ui/button';
import RoleGate from '@/components/admin/RoleGate';
import EmptyState from '@/components/admin/shared/EmptyState';
import CertTrackerBox from '@/components/admin/dashboard/CertTrackerBox';
import DashboardExplore from '@/components/admin/dashboard/DashboardExplore';
import DecisionCenter, { useDecisions } from '@/components/admin/dashboard/DecisionCenter';
import SiteToday from '@/components/admin/dashboard/SiteToday';
import WhereEverythingIs from '@/components/admin/dashboard/WhereEverythingIs';
import { oldestLine, waitingTitle } from '@/components/admin/dashboard/decisionCenterModel';

/**
 * The title and the line under it. Until the read lands, and when it fails,
 * the title is the page's name: a count nobody read is never shown, and an
 * outage never reads as "all caught up" (AP-F5, #929).
 */
export function homeWords({ loaded, data }) {
  if (!loaded) return { title: 'Home', lead: '' };
  const items = data.items || [];
  const count = data.counts?.all ?? items.length;
  const unread = (data.sources || []).some((row) => row.error);
  if (count === 0 && unread) {
    return { title: 'Home', lead: 'Not everything could be read, so something may be waiting.' };
  }
  return {
    title: waitingTitle(count),
    lead: count === 0 ? 'Nothing is waiting for you right now.' : oldestLine(items),
  };
}

/** The counts could not be read again: say so, and that what shows is from before. */
function CountsProblem({ message, stale, onRetry }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-low p-4">
      <AlertCircle className="h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
      <p className="m-0 min-w-0 flex-1">
        {message}
        {stale && ' These counts are from before.'}
      </p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

function Places({ counts, role }) {
  const { snapshot, loading, error, refresh, recalculate } = counts;
  const [recounting, setRecounting] = React.useState(false);
  const [recountError, setRecountError] = React.useState('');

  const recount = async () => {
    setRecounting(true);
    setRecountError('');
    try {
      await recalculate();
    } catch (err) {
      setRecountError(err?.message || 'The count did not finish.');
    } finally {
      setRecounting(false);
    }
  };

  if (loading && !snapshot) {
    return (
      <p className="flex items-center gap-2 text-ink-2" role="status">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Counting your articles…
      </p>
    );
  }
  // A first read that failed is an outage, not an empty site (AP-F5, #929).
  if (error && !snapshot) {
    return (
      <EmptyState
        variant="error"
        title="Your articles could not be counted"
        description={error}
        onRetry={refresh}
      />
    );
  }
  const problem = error || recountError;
  return (
    <div className="space-y-4">
      {problem && (
        <CountsProblem message={problem} stale={Boolean(error)} onRetry={error ? refresh : null} />
      )}
      <WhereEverythingIs
        counts={counts.counts}
        role={role}
        recounting={recounting}
        onRecount={recount}
      />
    </div>
  );
}

export default function DashboardPage() {
  const { authReady } = useAuthReady();
  const role = useAdminRole();
  const navigate = useNavigate();
  const counts = useDashboardCounts({ enabled: authReady, refetchOnNavigate: false });
  const decisions = useDecisions(authReady);
  const { title, lead } = homeWords(decisions);

  React.useEffect(() => {
    document.title = 'Home · Admin';
  }, []);

  return (
    <div className="space-y-12">
      <div className="flex flex-wrap items-end justify-between gap-x-12 gap-y-6">
        <div className="min-w-0">
          <h1 className="type-page-title m-0 text-ink">{title}</h1>
          {lead && <p className="type-lead m-0 mt-3 text-ink-2">{lead}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DashboardExplore role={role} />
          <RoleGate minRole="editor" reason="Adding content needs the editor role.">
            <Button onClick={() => navigate('/admin/new-content')}>Add new content</Button>
          </RoleGate>
        </div>
      </div>
      <DecisionCenter load={decisions} />
      <CertTrackerBox role={role} enabled={authReady} />
      <Places counts={counts} role={role} />
      <SiteToday decisions={decisions} role={role} enabled={authReady} />
    </div>
  );
}
