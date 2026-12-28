/**
 * /admin/interviews — every interview made from the admin (ADR 0040, D5;
 * issue #1565): its guest, where it is in its making, its review status and
 * whether it is on the site. A row opens the interview's own page; "New
 * interview" opens the form.
 *
 * Reads GET cms/interviews (editor), which returns list rows only, never a
 * transcript or a consent record.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { toneClasses } from '@/lib/status';
import { Link } from 'react-router';
import { Plus, RefreshCw, XCircle } from 'lucide-react';
import EmptyState from '@/components/admin/shared/EmptyState';
import SharedPageHeader from '@/components/admin/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useAuthReady } from '@/hooks/useAuthReady';
import { getJSON } from '@/lib/api';
import { STAGE_LABELS, STATUS_LABELS } from '@/components/admin/interviews/interviewModel';

const HELP = [
  'An interview is made here in three steps: fill in the guest and their agreement, give the site the recording (a file, a link) or a transcript you already have, then read and correct the questions and answers the site drafts.',
  'Nothing is published by itself. You send the interview to review, approve it, and publish it from its page, as with any other content.',
  'The recording is kept privately and is never shown on the site. The runbook “Add an interview” in the documentation explains each stage.',
];

export function Row({ item }) {
  const updated = item.updatedAt || item.createdAt;
  const failed = item.stage === 'failed';
  return (
    <li>
      {/* One interview is one card, the same card every admin list draws. */}
      <Card className="space-y-1 p-4 md:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <Link
            to={`/admin/interviews/${encodeURIComponent(item.id)}`}
            className="font-medium underline"
          >
            {item.title || 'Untitled interview'}
          </Link>
          <span className="text-sm text-muted-foreground">
            {STATUS_LABELS[item.contentStatus] || item.contentStatus}
            {item.live ? ' · on the site' : ''}
          </span>
        </div>
        <p className="last:mb-0 text-sm text-muted-foreground">
          {item.guest?.name || 'No guest named'}
          {item.guest?.role ? `, ${item.guest.role}` : ''}
        </p>
        <p
          className={`last:mb-0 flex items-start gap-1 text-sm ${failed ? toneClasses('bad').text : ''}`}
        >
          {failed && <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
          <span>
            {STAGE_LABELS[item.stage] || item.stage}
            {failed && item.stageError ? `: ${item.stageError}` : ''}
            {updated ? ` · updated ${String(updated).slice(0, 10)}` : ''}
          </span>
        </p>
      </Card>
    </li>
  );
}

export default function InterviewsPage() {
  const { authReady } = useAuthReady();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const answer = await getJSON('cms/interviews');
      setRows(Array.isArray(answer?.interviews) ? answer.interviews : []);
      setError('');
    } catch (failure) {
      setError(failure?.message || 'The interviews could not be read.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    // Started from an async function, as the other admin lists do: the read's own
    // setState calls come after the request, not in the effect's body.
    (async () => {
      await load();
    })();
  }, [authReady, load]);

  return (
    <div className="space-y-6">
      <SharedPageHeader
        help={HELP}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" className="gap-1">
              <Link to="/admin/interviews/new">
                <Plus className="h-4 w-4" aria-hidden="true" /> New interview
              </Link>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setLoading(true);
                load();
              }}
              disabled={loading}
              className="gap-1"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" /> Refresh
            </Button>
          </div>
        }
      />
      {error && (
        <p
          role="alert"
          className={`last:mb-0 rounded-md border p-3 text-sm ${toneClasses('bad').box}`}
        >
          {error}
        </p>
      )}
      {loading && rows.length === 0 && (
        <p role="status" className="last:mb-0 text-sm text-muted-foreground">
          Loading interviews…
        </p>
      )}
      {!loading && rows.length === 0 && !error && (
        <EmptyState
          title="No interviews yet."
          description="Start one with New interview: the guest’s details, their agreement to publish, and a recording or a transcript."
        />
      )}
      {rows.length > 0 && (
        <ul className="space-y-4" aria-label="Interviews">
          {rows.map((item) => (
            <Row key={item.id} item={item} />
          ))}
        </ul>
      )}
    </div>
  );
}
