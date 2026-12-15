import React from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import CopyButton from '@/pages/admin/docVault/CopyButton';

/** The plugin's connection boxes, named as its Settings tab names them, in
 * the same order, so each value is copied into the box with its name. */
export function connectionValues(status) {
  return [
    ['Tenant ID', status.tenantId],
    ['Desktop client ID', status.syncClientId],
    ['API audience', status.audience],
  ];
}

export default function WorkspaceHome({
  notes,
  collections,
  status,
  busy,
  onRefresh,
  onReindex,
  children,
}) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        {[
          // Figure labels are three words at most (#1951); was "Ideas in your loaded inbox".
          ['Inbox ideas loaded', notes.filter((n) => n.inbox).length],
          ['Topics & projects loaded', collections.length],
          ['Index status', status.indexing?.status || 'Not started'],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border bg-card p-4">
            <p className="mb-0 text-xs text-muted-foreground">{label}</p>
            <p className="mb-0 mt-2 text-2xl font-semibold">{value}</p>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">Resume your work</h2>
        <Button variant="ghost" size="sm" onClick={onRefresh}>
          <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
          Refresh
        </Button>
      </div>
      {children}
      <section className="space-y-3 rounded-xl border p-4">
        <h2 className="font-semibold">Connected content & Obsidian</h2>
        <p className="text-sm text-muted-foreground">
          Search index: {status.indexing?.count || 0} records processed
          {status.indexing?.completedAt
            ? ` · Last completed ${new Date(status.indexing.completedAt).toLocaleString()}`
            : ''}
          . Notes are indexed when saved. Site content is picked up once a day; press the button
          below to index it now.
        </p>
        <Button variant="outline" disabled={busy} onClick={onReindex}>
          Index creator content
        </Button>
        <p className="text-sm">
          Obsidian last completed:{' '}
          {status.sync?.lastSuccessfulSync
            ? new Date(status.sync.lastSuccessfulSync).toLocaleString()
            : 'Not yet connected'}
        </p>
        {status.sync && (
          <p className="text-sm text-muted-foreground">
            Last reported: {status.sync.pending} pending · {status.sync.conflicts} conflicts ·{' '}
            {status.sync.error === 'none' ? 'Connected' : 'Sync needs attention'}. Offline devices
            cannot report fresh status.
          </p>
        )}
        <details open={!status.sync?.lastSuccessfulSync}>
          <summary className="cursor-pointer text-sm underline">
            Connect the Obsidian plugin
          </summary>
          <p className="my-2 text-sm">
            Install the HCW Second Brain desktop plugin, preview and choose notes to enroll, and
            sign in with your owner account. Sync runs while the vault is open. Conflict copies are
            retained for review.
          </p>
          <p className="my-2 text-sm">
            In Obsidian, open Settings → HCW Second Brain and copy each value below into the box
            with the same name. HCW API address is already filled in. These are identifiers, not
            secrets.
          </p>
          <dl className="space-y-2 break-all text-xs">
            {connectionValues(status).map(([name, value]) => (
              <div key={name} className="flex flex-wrap items-center gap-2">
                <dt className="font-medium">{name}</dt>
                <dd className="m-0 flex flex-wrap items-center gap-2">
                  <code>{value || 'Not configured'}</code>
                  {value && (
                    <CopyButton getText={() => value} label={`Copy ${name}`}>
                      Copy
                    </CopyButton>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      </section>
    </>
  );
}
