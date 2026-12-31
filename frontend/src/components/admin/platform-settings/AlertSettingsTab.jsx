/**
 * Alerts and reminders: the one place to find every alert setting, what is
 * sent to Telegram, when, and to where (audit finding ADM-02). Until
 * 2026-12-30 they were spread over Tabs of Cost, Calendar, Health and this
 * Page.
 *
 *   Cost alerts            admin_config/cost_ledger   PUT cms/cost/settings
 *   Set on other Pages     links only (alertPlaces.js)
 *   Reminders              admin_config/reminders     PUT cms/platform-settings/reminders
 *
 * Nothing here is a new form or a new store. The Cost form moved from Cost →
 * Cost alerts, which now links here, so it is drawn once; the reminders card
 * (with Test Telegram and the bot's QR code) is the one this Tab always held.
 * Every route asks for the same role as before, editor.
 *
 * The Tab keeps the id `reminders`, which the Dashboard, the server's
 * messages and the runbooks link to, some with `&reminder=<id>`.
 */
import React from 'react';
import { Link2 } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import AdminLink from '@/components/admin/shared/AdminLink';
import CardHeading from '@/components/admin/shared/CardHeading';
import useGuardedLoad from '@/components/admin/shared/useGuardedLoad';
import { SettingsForm } from '@/components/admin/cost/AlertsTab';
import { SectionCard } from '@/components/admin/cost/costShared';
import { TabError, TabLoading } from '@/components/admin/integrations/TabNotice';
import { useAuthReady } from '@/hooks/useAuthReady';
import { fetchCostSettings } from '@/lib/cost';
import { ALERT_PLACES, placeName } from './alertPlaces';
import RemindersTab from './RemindersTab';

const describeError = (error) => error?.message || 'The cost alert settings could not be read.';

/** The Cost form, or its loading line or error. A failed read draws no form, so nothing blank can be saved. */
function CostAlertsBody({ guarded }) {
  if (guarded.loading) return <TabLoading>Reading the cost alert settings…</TabLoading>;
  if (!guarded.data) return <TabError message={guarded.error} onRetry={guarded.refresh} />;
  return <SettingsForm settings={guarded.data} />;
}

function CostAlertsCard() {
  const { authReady } = useAuthReady();
  const guarded = useGuardedLoad(fetchCostSettings, {
    enabled: authReady,
    empty: null,
    describeError,
  });
  return (
    <SectionCard
      title="Cost alerts"
      info="The numbers the rules read, and where the messages go. The rules themselves are on the Cost page."
      // About the form's height while it loads, so a link to one reminder
      // below is not pushed off the screen when the form arrives.
      className={guarded.loading ? 'min-h-120 sm:min-h-80' : ''}
    >
      <CostAlertsBody guarded={guarded} />
    </SectionCard>
  );
}

function OtherPlacesCard() {
  return (
    <Card>
      <CardHeading icon={Link2} title="On other pages">
        Alert settings that belong to a record or a list on another page. Each is changed there, and
        only there.
      </CardHeading>
      <CardContent className="pt-0">
        <ul className="space-y-3" aria-label="Alert settings on other pages">
          {Object.entries(ALERT_PLACES).map(([href, says]) => (
            <li key={href} className="text-sm">
              <AdminLink to={href} className="font-medium underline underline-offset-4">
                {placeName(href)}
              </AdminLink>
              <span className="block text-muted-foreground">{says}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

export default function AlertSettingsTab() {
  return (
    <div className="space-y-4">
      <CostAlertsCard />
      <OtherPlacesCard />
      <RemindersTab />
    </div>
  );
}
