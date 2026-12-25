/**
 * One evidence item on the Evidence tab (ADR 0033 §4): what it is, when,
 * from which hub, which programs it counts for, and the actions on it.
 */
import React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import AdminLink from '@/components/admin/shared/AdminLink';
import { LINK_PARAMS, evidenceSourceHref, programHref } from '@/lib/itemLinks';
import { CheckCircle2, ExternalLink, Pencil, Trash2 } from 'lucide-react';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import useLinkedItem from '@/hooks/useLinkedItem';
import { safeUrl } from '@/lib/safeUrl';
import { VERIFICATION_STATUS, sourceLabel } from './ambassadorModel';
import { RecordEvidence, RecordNotice } from './FromRecord';
import { linkedRecord } from './linkedRecord';

/** One program an item counts for: a link to its details, or plain text when it is deleted or unknown. */
function CountedProgram({ program, id }) {
  if (!program) return id;
  if (program.softDeletedAt) return program.name;
  return <AdminLink to={programHref(id)}>{program.name}</AdminLink>;
}

/** "every program", or the programs the item counts for, each a link to its details. */
function CountsFor({ item, byId }) {
  const ids = item.programIds || [];
  if (ids.length === 0) return 'every program';
  return ids.map((id, index) => (
    <React.Fragment key={id}>
      {index > 0 && ', '}
      <CountedProgram program={byId.get(id)} id={id} />
    </React.Fragment>
  ));
}

/** " · 120 attendees · 3,000 views · 3 credits", for the metrics an item carries. */
function metricsText(metrics) {
  const parts = [];
  if (metrics?.attendees) parts.push(`${metrics.attendees} attendees`);
  if (metrics?.views) parts.push(`${metrics.views} views`);
  if (metrics?.credits) parts.push(`${metrics.credits} credit${metrics.credits === 1 ? '' : 's'}`);
  return parts.map((part) => ` · ${part}`).join('');
}

export default function EvidenceCard({ item, byId, busy, onEdit, onVerify, onDelete }) {
  const url = safeUrl(item.url);
  const verified = item.verificationStatus === 'verified';
  // The record this row is a link to, read live by the server; null for a row typed by hand.
  const record = linkedRecord(item);
  const technology = item.technology?.length ? ` · ${item.technology.join(', ')}` : '';
  // `?evidence=<id>` marks this card and scrolls to it (the readiness panel links here).
  const { ref, linkedProps, linkedClassName } = useLinkedItem(LINK_PARAMS.evidence, item.id);
  return (
    <Card
      ref={ref}
      className={`min-w-0 ${linkedClassName}`}
      data-testid="evidence-card"
      {...linkedProps}
    >
      <CardContent className="space-y-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="mb-0 truncate font-medium" title={item.title}>
              {item.title}
            </p>
            <p className="mb-0 text-xs text-muted-foreground">
              {item.date || 'undated'} ·{' '}
              {/* The record this row was recorded from, when it is one: the talk, the certification or the live piece. */}
              {evidenceSourceHref(item) ? (
                <AdminLink
                  to={evidenceSourceHref(item)}
                  title="Open the record this was recorded from"
                >
                  {sourceLabel(item.sourceModule)}
                </AdminLink>
              ) : (
                sourceLabel(item.sourceModule)
              )}
              {technology}
            </p>
          </div>
          <StatusBadge
            size="xs"
            status={VERIFICATION_STATUS[verified ? 'verified' : 'unverified']}
          />
        </div>
        {item.description && (
          <p className="line-clamp-2 text-sm text-muted-foreground">{item.description}</p>
        )}
        <RecordNotice record={record} />
        <RecordEvidence record={record} />
        <p className="break-words text-xs text-muted-foreground">
          Counts for <CountsFor item={item} byId={byId} />
          {metricsText(item.metrics)}
          {item.files?.length > 0 &&
            ` · ${item.files.length} ${item.files.length === 1 ? 'file' : 'files'}`}
        </p>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="outline" className="h-7 px-2" onClick={onEdit}>
            <Pencil className="mr-1 h-3 w-3" /> Edit
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 px-2"
            disabled={busy}
            title={verified ? 'Mark unverified' : 'Mark verified'}
            onClick={() => onVerify(verified ? 'unverified' : 'verified')}
          >
            <CheckCircle2 className="mr-1 h-3 w-3" /> {verified ? 'Unverify' : 'Verify'}
          </Button>
          {url && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 items-center rounded-md border border-input px-2 text-xs hover:bg-accent"
            >
              <ExternalLink className="mr-1 h-3 w-3" /> Open
            </a>
          )}
          <Button
            size="sm"
            variant="outline"
            className="h-7 px-2 text-destructive"
            disabled={busy}
            onClick={onDelete}
          >
            <Trash2 className="h-3 w-3" />
            <span className="sr-only">Delete {item.title}</span>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
