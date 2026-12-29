/**
 * Agent vault: Admin Page (/admin/agent-vault, ADR 0057)
 *
 * The notes the owner's two agents, Muse Koda and Claude Duet, share on the
 * lab host. The owner reads them, writes in From Owner, and can pause an
 * agent or stop its writing.
 *
 * Tabs (components/admin/agent-vault/tabs.js), selected by `?tab=`:
 *
 *   Now        what each agent says it is working on
 *   Activity   the notes, newest first, and what was changed or refused
 *   Direction  the owner's own notes
 *   Controls   the two switches each agent has
 *
 * Every call is the owner's alone (super_admin) on the server too, and no
 * agent key reaches it. Nothing of a note is kept on the site.
 *
 * The vault is read when the page opens, on "Read again" and after a save. A
 * read that fails later leaves the page as it was, with a line that says so.
 */
import React, { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Loader2, RefreshCw, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import PageHeader from '@/components/admin/shared/PageHeader';
import HubTabs from '@/components/admin/HubTabs';
import AdminLink from '@/components/admin/shared/AdminLink';
import EmptyState from '@/components/admin/shared/EmptyState';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import { tabHref as integrationsTabHref } from '@/components/admin/integrations/tabs';
import { TABS, resolveTab } from '@/components/admin/agent-vault/tabs';
import VaultNow from '@/components/admin/agent-vault/VaultNow';
import VaultActivity from '@/components/admin/agent-vault/VaultActivity';
import VaultDirection from '@/components/admin/agent-vault/VaultDirection';
import VaultControls from '@/components/admin/agent-vault/VaultControls';
import { navItemById } from '@/config/adminNav';
import { useAuthReady } from '@/hooks/useAuthReady';
import { NOT_CONFIGURED, NOT_DEPLOYED, readVault } from '@/lib/agentVault';

const HELP = [
  'Now shows what each agent says it is working on.',
  'Activity lists the notes, newest first, and what the lab host accepted or refused.',
  'Direction is where you write to both agents. Only you can change those notes.',
  'Controls pauses an agent or stops its writing. It takes effect at once.',
  'The notes are read from the lab host each time. The site keeps no copy.',
];

const describeError = (error) => error?.message || 'The server did not answer.';

/** Why there is nothing to show: no server for it, no key yet, or the read failed. */
function NoVault({ read }) {
  if (read.errorCode === NOT_DEPLOYED) {
    return (
      <EmptyState
        icon={Settings2}
        title="This page works after the next server deploy"
        description="The website has it already and the server does not. The agents work as usual."
      />
    );
  }
  if (read.errorCode === NOT_CONFIGURED) {
    return (
      <EmptyState
        icon={Settings2}
        title="This page needs its key first"
        description="Put the same key on the lab host and on Integrations → Keys. The agents work as usual until then."
        action={
          <AdminLink to={integrationsTabHref('keys')} className="font-medium underline">
            Open Integrations → Keys
          </AdminLink>
        }
      />
    );
  }
  return (
    <EmptyState
      variant="error"
      title="The vault could not be read"
      description={read.error}
      onRetry={read.refresh}
    />
  );
}

/** In place of the notes when only they failed; the switches still work. */
const NoNotes = ({ reason, onRetry }) => (
  <EmptyState
    variant="error"
    title="The notes could not be read"
    description={reason}
    onRetry={onRetry}
  />
);

/**
 * The open tab. Direction stays mounted behind the others, so a note half
 * written there is still there when the owner comes back to it.
 */
function Tabs({ tab, vault, onControl, onRefresh }) {
  const notesTab = tab !== 'controls';
  return (
    <>
      {notesTab && vault.notesError && <NoNotes reason={vault.notesError} onRetry={onRefresh} />}
      {tab === 'controls' && (
        <VaultControls vault={vault} onControl={onControl} onRefresh={onRefresh} />
      )}
      {tab === 'now' && !vault.notesError && <VaultNow vault={vault} />}
      {tab === 'activity' && !vault.notesError && <VaultActivity vault={vault} />}
      <div hidden={tab !== 'direction'}>
        <VaultDirection vault={vault} onSaved={onRefresh} />
      </div>
    </>
  );
}

/** Above the page when a later read failed: what is below is from the one before. */
const OldAnswer = ({ reason, onRetry }) => (
  <EmptyState
    compact
    variant="error"
    title="This is what was read before"
    description={reason}
    onRetry={onRetry}
  />
);

/**
 * The vault as last read, kept when a later read fails, with the switches as
 * last answered on top until the next read.
 */
function useVault() {
  const { authReady } = useAuthReady();
  const read = useGuardedLoad(readVault, { enabled: authReady, empty: null, describeError });
  const [kept, setKept] = useState({ from: null, vault: null });
  // Adjusted during render, as React documents for state that follows another value.
  if (read.data && read.data !== kept.from) setKept({ from: read.data, vault: read.data });
  const setControl = (control) =>
    setKept(({ from, vault }) => ({ from, vault: { ...vault, control } }));
  return { read, vault: kept.vault, setControl };
}

export default function AgentVaultPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = resolveTab(searchParams.get('tab'));
  const { read, vault, setControl } = useVault();

  const setTab = (id) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', id);
    setSearchParams(next);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        help={HELP}
        actions={
          <Button variant="secondary" size="sm" disabled={read.loading} onClick={read.refresh}>
            <RefreshCw className="mr-1 h-4 w-4" aria-hidden="true" />
            Read again
          </Button>
        }
      />
      <HubTabs
        tabs={TABS}
        active={activeTab}
        onSelect={setTab}
        idPrefix="agent-vault"
        label={navItemById('agent-vault').label}
      >
        {read.error && !vault && <NoVault read={read} />}
        {!read.error && !vault && (
          <div className="flex justify-center py-12" role="status" aria-label="Reading the vault">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )}
        {vault && (
          <div className="space-y-6">
            {read.error && <OldAnswer reason={read.error} onRetry={read.refresh} />}
            <Tabs tab={activeTab} vault={vault} onControl={setControl} onRefresh={read.refresh} />
          </div>
        )}
      </HubTabs>
    </div>
  );
}
