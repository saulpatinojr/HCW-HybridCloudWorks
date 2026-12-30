/**
 * AI engine — Admin Page  (/admin/ai-engine)
 *
 * Six tabs (components/admin/ai-engine/tabs.js), selected by `?tab=`:
 *   1. AI services   — the Priority list (ADR 0034 §4), feature switches,
 *                      provider cards with status, enable toggle, the
 *                      catalogue's model list, Test
 *   2. Tasks         — one row per AI task: its mode (Recommended / Global /
 *                      Custom), the effective model the router will use,
 *                      and a per-task Test (ADR 0034 §4)
 *   3. MCP servers   — server cards with tool browser, Sync, Add Server form,
 *                      and Connect for servers that sign in with OAuth
 *                      (components/admin/ai-engine/McpOAuth.jsx)
 *   4. Playground    — one provider or MCP tool, a prompt, the answer and cost
 *   5. Usage         — every recorded call, by provider and by feature
 *   6. Developer API — event organizers' keys for the Developer API: make,
 *                      re-scope, rotate, revoke, and what a key can reach
 *                      (ADR 0042; components/admin/ai-engine/DeveloperApiTab.jsx)
 *
 * The agent key tabs (Koda's, Claude Publisher's and the rest) moved to the
 * Agents page in #1905. An old address such as `?tab=koda` is sent there,
 * to the matching tab, before anything here loads (agentsPageRedirect).
 *
 * The model catalogue drawer (CatalogDrawer) opens from the first two tabs.
 * The "Site Services" tab that sat between them until ADR 0033 was a
 * placeholder: local state over a stale provider list that saved nothing.
 * Its address lands on Tasks, which answers the question it posed. The
 * per-feature placement selects and the cards' model pin left with ADR 0034
 * slice 4 (#859): the Priority list's per-row model and the Tasks tab
 * replaced them, and the selection document is what the router reads.
 */

import React, { useMemo, useState, lazy, Suspense } from 'react';
import { toneClasses } from '@/lib/status';
import { Navigate, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { Loader2, RefreshCw, AlertTriangle, X } from 'lucide-react';
import { withCatalogModels } from '@/lib/aiEngine/catalog';
import HubTabs from '@/components/admin/HubTabs';
import { navItemById } from '@/config/adminNav';
import PageHeader from '@/components/admin/shared/PageHeader';
import EmptyState from '@/components/admin/shared/EmptyState';
import TasksTab from '@/components/admin/ai-engine/TasksTab';
import PresetsTab from '@/components/admin/ai-engine/PresetsTab';
import CatalogDrawer from '@/components/admin/ai-engine/CatalogDrawer';
import { TABS, agentsPageRedirect, resolveTab } from '@/components/admin/ai-engine/tabs';

import ServicesTab, {
  describeLastTest,
  describeRefreshSummary,
  orderByPriority,
  ProviderCard,
  FeatureSwitches,
} from '@/components/admin/ai-engine/ServicesTab';
import McpTab, { McpServerCard } from '@/components/admin/ai-engine/McpTab';
import PlaygroundTab from '@/components/admin/ai-engine/PlaygroundTab';
import DeveloperApiTab from '@/components/admin/ai-engine/DeveloperApiTab';
import { useAiEngineSeed, useModelCatalog } from './aiEngine/useAiEngineData';

export {
  FeatureSwitches,
  McpServerCard,
  ProviderCard,
  describeLastTest,
  describeRefreshSummary,
  orderByPriority,
};

const UsageTab = lazy(() => import('@/pages/admin/AIEngineUsageTab'));

// ─── Main Page ────────────────────────────────────────────────────────────────

/**
 * The "How this works" lines. Kept short enough to fit a small phone without
 * scrolling (#1951): what each tab's cards hold is behind the question marks
 * on those cards, so these lines only say what each tab is for.
 */
const HELP = [
  'AI services holds the Priority list: a call goes to P1 first and falls to the next provider when one cannot answer. Its switches turn an AI task off entirely.',
  'Tasks shows the model each AI task uses right now, and lets a task follow the list, take the site’s choice or name its own chain.',
  'Presets switches every task at once: preview a preset, apply it, and put an earlier version back.',
  'MCP servers are tool servers the Playground and the bots can call. Their keys stay on the server and never reach the browser.',
  'Usage & Cost lists every recorded call. Developer API makes the keys event organizers use. The agent keys are on the Agents page.',
];

/**
 * The catalogue's failure, shown rather than logged (AP-F12, #936). It names
 * what still works — every tab, on the lists the stored documents carry —
 * and what needs the catalogue: the drawer, Hide and Refresh. Dismissible,
 * and back on the next failed read; the shape is McpOAuthResultBanner's.
 */
function CatalogNotice({ error, onRetry, onDismiss }) {
  return (
    <div
      role="alert"
      className={`p-4 md:p-6 border rounded-xl text-sm flex items-start gap-2 ${toneClasses('warn').box}`}
    >
      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="flex-1 min-w-0 space-y-2">
        <p className="font-medium">The model catalogue could not be loaded.</p>
        <p className="text-xs font-mono break-words">{error}</p>
        <p className="text-sm">
          The provider cards and the Tasks tab show the model lists their stored documents carry,
          and every tab still works. The Model catalogue drawer, hiding a model and refreshing the
          lists need the catalogue.
        </p>
        <Button size="sm" variant="outline" onClick={onRetry}>
          <RefreshCw className="h-4 w-4 mr-1" aria-hidden="true" /> Try again
        </Button>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
        className="shrink-0 opacity-70 hover:opacity-100"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

/**
 * The tab's body once the configuration is read; until then, the spinner or
 * the failure with a retry. `panel` builds the tab's element.
 */
function SeedGate({ seed, onRetry, panel }) {
  if (seed.status === 'error') {
    return (
      <EmptyState
        variant="error"
        title="The AI configuration could not be read"
        description={seed.error}
        onRetry={onRetry}
      />
    );
  }
  if (seed.status === 'seeding') {
    return (
      <div className="flex justify-center py-12" role="status" aria-label="Reading configuration">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  // Elements, not component types: a map of arrow components rebuilt each
  // render would remount the panel on every provider refresh and lose its
  // local state (a reorder in flight, a Playground draft).
  return panel();
}

/**
 * The AI engine page. An address naming an agent key tab, which moved to the
 * Agents page (#1905), is replaced there first, so the AI configuration is
 * not read for a page the owner is not going to see.
 */
export default function AIEnginePage() {
  const [searchParams] = useSearchParams();
  const moved = agentsPageRedirect(searchParams.get('tab'));
  if (moved) return <Navigate to={moved} replace />;
  return <AIEngineHub />;
}

/**
 * The AI engine's tabs: seeds the configuration, reads the catalogue, and
 * holds the writes its tabs and the drawer share, so no tab keeps a list of
 * its own.
 */
function AIEngineHub() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = resolveTab(searchParams.get('tab'));
  const { providers, servers, seed, retrySeed } = useAiEngineSeed();
  const { toast } = useToast();
  const {
    catalog,
    catalogError,
    dismissCatalogError,
    loadCatalog,
    refreshing,
    handleHideModel,
    handleRefreshCatalog,
  } = useModelCatalog(seed.status === 'ready', toast);

  // The one place the catalogue's lists reach the provider documents: every
  // tab below reads `provider.models` and none of them keeps a list.
  const providersWithModels = useMemo(
    () => withCatalogModels(providers, catalog),
    [providers, catalog]
  );
  const [catalogOpen, setCatalogOpen] = useState(false);

  const setTab = (id) => {
    if (id === activeTab) return;
    setSearchParams({ tab: id });
  };

  const enabledCount = providers.filter((p) => p.enabled && p.status !== 'unavailable').length;
  const mcpCount = servers.filter((s) => s.enabled).length;

  const PANELS = {
    services: () => (
      <ServicesTab
        providers={providersWithModels}
        catalog={catalog}
        onHideModel={handleHideModel}
        onRefreshCatalog={handleRefreshCatalog}
        refreshing={refreshing}
        onOpenCatalog={() => setCatalogOpen(true)}
      />
    ),
    routing: () => (
      <TasksTab
        providers={providersWithModels}
        catalog={catalog}
        onOpenCatalog={() => setCatalogOpen(true)}
      />
    ),
    presets: () => <PresetsTab providers={providersWithModels} />,
    mcp: () => <McpTab servers={servers} />,
    playground: () => <PlaygroundTab providers={providersWithModels} servers={servers} />,
    'developer-api': () => <DeveloperApiTab />,
    usage: () => (
      <Suspense
        fallback={
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        }
      >
        <UsageTab />
      </Suspense>
    ),
  };

  return (
    // No width of its own: the Page fills the admin's content column, as the
    // tidied Pages do (#1951, #2054).
    <div className="space-y-6">
      <PageHeader
        status={
          seed.status === 'ready' ? (
            <span className="text-muted-foreground">
              {enabledCount} AI provider{enabledCount !== 1 ? 's' : ''} enabled · {mcpCount} MCP
              server{mcpCount !== 1 ? 's' : ''} active
            </span>
          ) : null
        }
        help={HELP}
      />

      {seed.status === 'ready' && catalogError && (
        <CatalogNotice error={catalogError} onRetry={loadCatalog} onDismiss={dismissCatalogError} />
      )}

      <HubTabs
        tabs={TABS}
        active={activeTab}
        onSelect={setTab}
        idPrefix="ai-engine"
        label={navItemById('ai-engine').label}
      >
        <div className="pt-4">
          <SeedGate seed={seed} onRetry={retrySeed} panel={PANELS[activeTab]} />
        </div>
      </HubTabs>

      <CatalogDrawer
        open={catalogOpen}
        onOpenChange={setCatalogOpen}
        catalog={catalog}
        providers={providers}
        onHideModel={handleHideModel}
        onRefresh={handleRefreshCatalog}
        refreshing={refreshing}
      />
    </div>
  );
}
