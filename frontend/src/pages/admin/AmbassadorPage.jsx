/**
 * Ambassador Hub (route `/admin/ambassador`) — Spotlight (ADR 0033 §4).
 * Everything here exists to culminate in a credible application: the
 * programs worth pursuing, one application per program, the evidence that
 * backs it (imported from Speaking, Certifications and Published content, or
 * added by hand), the deadlines and renewals around it, and a readiness
 * score that explains itself and never promises acceptance.
 *
 * Five tabs by duty, Settings last (components/admin/ambassador):
 *
 *   Dashboard     where every pursuit stands, what is due, what to do next
 *   Programs      the catalogue, with details, requirements and readiness
 *   Applications  the list, and the workspace for the one selected
 *   Evidence      the library, with filters and the three imports
 *   Settings      programs, requirements, evidence types, reminders, fields
 *
 * The three reads are the page's (useAmbassadorData), so switching tabs
 * never refetches and an edit on one tab is on every other. Until the
 * `ambassador` container exists the API answers NOT_PROVISIONED and the hub
 * shows that one state with the owner's plan command (§6 item 4).
 */
import React, { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { BadgeCheck } from 'lucide-react';
import { useAuthReady } from '@/hooks/useAuthReady';
import { useToast } from '@/components/ui/use-toast';
import ConfirmModal from '@/components/admin/ConfirmModal';
import HubTabs from '@/components/admin/HubTabs';
import { navItemById } from '@/config/adminNav';
import { LINK_PARAMS } from '@/lib/itemLinks';
import PageHeader from '@/components/admin/shared/PageHeader';
import DashboardTab from '@/components/admin/ambassador/DashboardTab';
import ProgramsTab from '@/components/admin/ambassador/ProgramsTab';
import ApplicationsTab from '@/components/admin/ambassador/ApplicationsTab';
import EvidenceTab from '@/components/admin/ambassador/EvidenceTab';
import SettingsTab from '@/components/admin/ambassador/SettingsTab';
import NotProvisioned from '@/components/admin/ambassador/NotProvisioned';
import useAmbassadorData from '@/components/admin/ambassador/useAmbassadorData';
import useUnsavedApplications from '@/components/admin/ambassador/useUnsavedApplications';
import { useUnsavedGuard } from './drafts/useUnsavedGuard';
import { TABS, resolveTab } from '@/components/admin/ambassador/tabs';

const PANELS = {
  dashboard: DashboardTab,
  programs: ProgramsTab,
  applications: ApplicationsTab,
  evidence: EvidenceTab,
  settings: SettingsTab,
};

/**
 * The "How this works" lines. Kept short enough to fit a small phone without
 * scrolling (#1951); each tab says the rest behind its own question mark.
 */
const HELP = [
  'Everything here leads to a credible application: a program, the evidence that meets its requirements, and the written responses, sent inside its window.',
  'Match each program’s requirements to its current published rules on Settings. A program with official questions turns Responses into a guided form.',
  'A program has one application, which carries on through every renewal. Its agreements, certificates and invoices are kept in the Doc Vault and opened from the application.',
  'Evidence is imported from Speaking, Certifications and Published content, or added by hand, and attached to an application from its checklist.',
  'Readiness is worked out from your own evidence; acceptance is the program’s decision, and this Page never promises it.',
  'Applications are private: nothing here is published. The packet prints, and the export downloads a JSON file you keep.',
];

/**
 * The Ambassador Hub page (see the header): its tabs, chosen by `?tab=`, over
 * one load of the hub's data, with the selected application and program kept in
 * the address.
 */
export default function AmbassadorPage() {
  const { authReady } = useAuthReady();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = resolveTab(searchParams.get('tab'));
  // Text typed in an application window and not saved outlives the window, so
  // only leaving the page itself is asked about.
  const drafts = useUnsavedApplications();
  const leave = useUnsavedGuard(drafts.unsaved, { keptOnPath: true });
  const hub = { ...useAmbassadorData(authReady, { toast }), drafts };
  const [selection, setSelection] = useState({
    applicationId: searchParams.get('application') || null,
  });

  const setTab = useCallback(
    (id, extra = {}) => {
      const next = { tab: id, ...extra };
      if (selection.applicationId && !('application' in extra))
        next.application = selection.applicationId;
      setSearchParams(next);
    },
    [setSearchParams, selection.applicationId]
  );

  const openApplication = useCallback(
    (applicationId) => {
      setSelection({ applicationId });
      setSearchParams(
        applicationId
          ? { tab: 'applications', application: applicationId }
          : { tab: 'applications' }
      );
    },
    [setSearchParams]
  );

  // One program's details on the Programs tab, which follows the address (ProgramsTab.jsx).
  const openProgram = useCallback(
    (programId) => setSearchParams({ tab: 'programs', [LINK_PARAMS.program]: programId }),
    [setSearchParams]
  );

  // One evidence row, marked on the Evidence tab.
  const openEvidence = useCallback(
    (evidenceId) => setSearchParams({ tab: 'evidence', [LINK_PARAMS.evidence]: evidenceId }),
    [setSearchParams]
  );

  const nav = {
    setTab: (id) => id !== activeTab && setTab(id),
    openApplication,
    openProgram,
    openEvidence,
  };
  const ActivePanel = PANELS[activeTab];

  return (
    <div className="space-y-6">
      <PageHeader icon={BadgeCheck} help={HELP} />
      <HubTabs
        tabs={TABS}
        active={activeTab}
        onSelect={nav.setTab}
        idPrefix="ambassador"
        label={navItemById('ambassador').label}
      >
        {hub.notProvisioned ? (
          <div className="pt-4">
            <NotProvisioned onRetry={hub.refreshAll} />
          </div>
        ) : (
          <ActivePanel hub={hub} nav={nav} selection={selection} />
        )}
      </HubTabs>
      <ConfirmModal
        open={leave.leaving}
        title="Leave this page?"
        description="An application has changes that are not saved. Leave without saving them?"
        confirmLabel="Leave without saving"
        onConfirm={leave.confirmLeave}
        onCancel={leave.cancelLeave}
      />
    </div>
  );
}
