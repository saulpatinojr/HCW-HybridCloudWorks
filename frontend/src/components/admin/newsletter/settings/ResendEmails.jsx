/**
 * Recent emails — the Settings tab's view of what Resend has sent (#504).
 *
 *   GET cms/mailing-list/emails?limit&after
 *
 * Read-only. The server masks every recipient (`j***@example.com`) before the
 * page sees it, so no full address reaches the browser from this card.
 */
import React from 'react';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading from '@/components/admin/shared/CardHeading';
import { Button } from '@/components/ui/button';
import { RefreshCw } from 'lucide-react';
import { formatDateTime } from '../resendFormat';
import { Loading, LoadMore, Notice, StatusBadge, usePagedList } from './resendShared';

function EmailRow({ email }) {
  const recipients = Array.isArray(email.to) ? email.to.filter(Boolean) : [];
  return (
    <tr className="border-b border-border last:border-0">
      <td className="py-3 pl-3 pr-4">{recipients.join(', ') || '—'}</td>
      <td className="py-3 pr-4">{email.subject || '—'}</td>
      <td className="whitespace-nowrap py-3 pr-4">{formatDateTime(email.created_at) || '—'}</td>
      <td className="py-3 pr-4">
        <StatusBadge status={email.last_event} />
      </td>
    </tr>
  );
}

export default function ResendEmails() {
  const list = usePagedList('emails', 'emails');
  return (
    <Card>
      <CardHeading
        title="Recent emails"
        titleClassName="text-base"
        actions={
          <Button variant="outline" size="sm" className="gap-2" onClick={list.reload}>
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
        }
      >
        What Resend sent most recently, newest first. The server sends only the first letter and the
        domain of each address to this page.
      </CardHeading>
      <CardContent className="space-y-3">
        {list.error && <Notice>{list.error}</Notice>}
        {list.loading && <Loading>Loading emails…</Loading>}
        {!list.loading && !list.error && list.rows.length === 0 && (
          <p className="text-sm text-muted-foreground">No emails yet.</p>
        )}
        {!list.loading && list.rows.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-sm text-muted-foreground">
                  <th className="py-3 pl-3 pr-4 font-semibold">To</th>
                  <th className="py-3 pr-4 font-semibold">Subject</th>
                  <th className="py-3 pr-4 font-semibold">Created</th>
                  <th className="py-3 pr-4 font-semibold">Last event</th>
                </tr>
              </thead>
              <tbody>
                {list.rows.map((email, index) => (
                  <EmailRow key={email.id || `row-${index}`} email={email} />
                ))}
              </tbody>
            </table>
          </div>
        )}
        <LoadMore list={list} />
      </CardContent>
    </Card>
  );
}
