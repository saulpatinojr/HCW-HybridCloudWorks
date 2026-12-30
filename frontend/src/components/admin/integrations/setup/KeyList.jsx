/** The keys that are pasted once: a line each, with where it stands and one button. */
import React from 'react';
import { Button } from '@/components/ui/button';
import AdminLink from '@/components/admin/shared/AdminLink';
import StatusBadge from '@/components/admin/shared/StatusBadge';
import { Row, Rows } from '@/components/admin/shared/Rows';
import { TabError, TabLoading } from '../TabNotice';
import { tabHref } from '../tabs';

const PLAUD_RECORDER = '/admin/recording-hub?tab=settings';

export default function KeyList({ keys, rows, busy, onOpen }) {
  const { data, loading, error, reload } = keys;
  return (
    <section aria-labelledby="setup-keys">
      <h2 id="setup-keys" className="type-section-title m-0">
        Keys
      </h2>
      <p className="m-0 mt-1 max-w-3xl text-muted-foreground">
        These companies work with a key. Paste it once and the page does the rest. Every other key
        is on the <AdminLink to={tabHref('keys')}>Keys tab</AdminLink>.
      </p>
      <div className="mt-4">
        {loading && !data ? <TabLoading>Reading your keys…</TabLoading> : null}
        <TabError message={error} onRetry={reload} />
        {data ? (
          <Rows label="Keys">
            {rows.map((row) => (
              <Row
                key={row.id}
                // On a phone the status and the button share the second line.
                className="max-lg:grid max-lg:grid-cols-[minmax(0,1fr)_auto] max-lg:items-center max-lg:[&>:first-child]:col-span-2"
                title={row.name}
                facts={<StatusBadge status={row.status} />}
                actions={
                  <Button
                    size="sm"
                    variant={row.empty ? 'default' : 'outline'}
                    disabled={busy || row.items.length === 0}
                    onClick={() => onOpen(row.id)}
                    aria-label={`${row.empty ? 'Add' : 'Replace'} the ${row.name} key`}
                  >
                    {row.empty ? 'Add key' : 'Replace'}
                  </Button>
                }
              >
                {row.about}
                {row.id === 'plaud' && (
                  <>
                    . Your recorder signs in on the{' '}
                    <AdminLink to={PLAUD_RECORDER}>Recording hub</AdminLink>
                  </>
                )}
              </Row>
            ))}
          </Rows>
        ) : null}
      </div>
    </section>
  );
}
