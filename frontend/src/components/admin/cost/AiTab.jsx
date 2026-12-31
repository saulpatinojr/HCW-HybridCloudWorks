/**
 * AI — what the AI services cost this month: the figures from the site's own
 * usage ledger, what the owner typed about the subscriptions, one card per
 * service in the server's order (AiProviderCard, drawn by what that vendor can
 * tell us), then the ledger by provider and by what spent it. The full ledger,
 * call by call, is the AI engine's Usage tab.
 */
import React from 'react';
import { Link } from 'react-router';
import { ExternalLink } from 'lucide-react';
import { ALERT_SETTINGS_HREF } from '@/components/admin/platform-settings/tabs';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { labelForSource } from '@/pages/admin/AIEngineUsageTab';
import { fmtUsd, percent } from '@/lib/cost';
import { tabHref } from './tabs';
import AiProviderCard from './AiProviderCard';
import { ClaudeBalanceUnavailable } from './ClaudeBalanceForm';
import {
  BudgetBar,
  Figure,
  Figures,
  Money,
  SectionCard,
  TABLE_CLASS,
  TD_CLASS,
  TH_CLASS,
  fmtCount,
} from './costShared';

export const USAGE_LEDGER_HREF = '/admin/ai-engine?tab=usage';

/** One plain line under a table or a set of figures. */
function Note({ children }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

function ProvidersTable({ rows }) {
  if (!rows?.length) return <Note>No priced call this month.</Note>;
  return (
    <table className={TABLE_CLASS} aria-label="This month by provider">
      <thead>
        <tr className="text-left">
          <th className={TH_CLASS}>Provider</th>
          <th className={`${TH_CLASS} text-right`}>Calls</th>
          <th className={`${TH_CLASS} text-right`}>Tokens</th>
          <th className={`${TH_CLASS} text-right`}>Estimated cost</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.provider}>
            <td className={`${TD_CLASS} font-medium`}>{row.provider}</td>
            <td className={`${TD_CLASS} text-right`}>{fmtCount(row.calls)}</td>
            <td className={`${TD_CLASS} text-right`}>{fmtCount(row.tokens)}</td>
            <td className={`${TD_CLASS} text-right`}>
              <Money value={row.costUsd} />
              {row.unpricedCalls > 0 ? (
                <span
                  className="ml-1 text-warn"
                  title={`${row.unpricedCalls} calls have no known price and are not in this figure`}
                >
                  + {row.unpricedCalls} unpriced
                </span>
              ) : null}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SourcesTable({ rows }) {
  if (!rows?.length) return <Note>No priced call this month.</Note>;
  return (
    <table className={TABLE_CLASS} aria-label="This month by what spent it">
      <thead>
        <tr className="text-left">
          <th className={TH_CLASS}>What spent it</th>
          <th className={`${TH_CLASS} text-right`}>Calls</th>
          <th className={`${TH_CLASS} text-right`}>Tokens</th>
          <th className={`${TH_CLASS} text-right`}>Estimated cost</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.source}>
            <td className={`${TD_CLASS} font-medium`}>{labelForSource(row.source)}</td>
            <td className={`${TD_CLASS} text-right`}>{fmtCount(row.calls)}</td>
            <td className={`${TD_CLASS} text-right`}>{fmtCount(row.tokens)}</td>
            <td className={`${TD_CLASS} text-right`}>
              <Money value={row.costUsd} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * What the Services sheet says the AI subscriptions cost, beside the usage
 * estimate and never added to it: an ElevenLabs plan pays for calls the usage
 * ledger also prices, so one total would count them twice.
 */
function SubscriptionFigures({ facts }) {
  const other = facts.subscriptionEntriesInOtherCurrency;
  const unpriced = facts.subscriptionEntriesWithoutPrice;
  return (
    <>
      <SectionHeading as="h2" title="Subscriptions" about="AI subscriptions">
        What you typed on the Services tab for the AI services. It is not added to the estimate
        above: a plan such as ElevenLabs pays for calls that the estimate also prices, so one total
        would count them twice.
      </SectionHeading>
      <Figures className="rounded-xl border border-border p-4 md:p-6 sm:grid-cols-3">
        <Figure
          label="Known, per month"
          value={<Money value={facts.monthlySubscriptionsKnownUsd} />}
          note={other > 0 ? `${other} in another currency not counted` : null}
        />
        <Figure label="Entries" value={fmtCount(facts.subscriptionEntries)} />
        <Figure
          label="Price missing"
          value={fmtCount(unpriced)}
          note={
            unpriced > 0 ? (
              <Link to={tabHref('services')} className="underline">
                Fill in on the Services tab
              </Link>
            ) : null
          }
        />
      </Figures>
    </>
  );
}

/** How much of the AI budget is used, or where to set one. */
function BudgetNote({ budgetUsd, pct }) {
  if (!budgetUsd) {
    return (
      <Link to={ALERT_SETTINGS_HREF} className="underline">
        Set one under Cost alerts
      </Link>
    );
  }
  return pct === null ? 'not read yet' : `${pct}% used`;
}

export default function AiTab({ summary, onRefresh }) {
  const { ai } = summary;
  const month = ai.monthToDate;
  // Null when the usage ledger was not read: a dash, never "nothing spent".
  // A server from before this summary sends none, and the month is used.
  const spent = ai.summary ? ai.summary.estimatedUsageThisMonthUsd : month.costUsd;
  const unpriced = ai.summary ? ai.summary.unpricedCallsThisMonth : month.unpricedCalls;
  const pct = percent(spent, ai.budgetUsd);
  const hasClaude = ai.providers.some((provider) => provider.kind === 'prepaid');
  return (
    <div className="space-y-4">
      {/* What an estimate is, is one press away, not a paragraph above the figures (#1951). */}
      <SectionHeading as="h2" title="This month" about="these estimates">
        Estimates from the site&apos;s own usage ledger, not a provider&apos;s invoice: each call is
        priced at the published rate when one is known. Calls with no known price are counted but
        not costed.
      </SectionHeading>
      <Figures className="rounded-xl border border-border p-4 md:p-6">
        <Figure
          label="Estimated spend"
          value={<Money value={spent} />}
          note={
            ai.previousMonth
              ? `last month ${fmtUsd(ai.previousMonth.costUsd)}`
              : 'last month unknown'
          }
        />
        <Figure
          label="Calls"
          value={fmtCount(month.calls)}
          note={`${fmtCount(month.tokens)} tokens`}
        />
        <Figure
          label="Unpriced calls"
          value={fmtCount(unpriced)}
          note={unpriced > 0 ? 'not in the spend figure' : null}
        />
        <Figure
          label="Monthly AI budget"
          value={ai.budgetUsd ? <Money value={ai.budgetUsd} /> : 'no budget set'}
          note={<BudgetNote budgetUsd={ai.budgetUsd} pct={pct} />}
        />
      </Figures>
      {ai.budgetUsd ? <BudgetBar percent={pct} label="Monthly AI budget" /> : null}

      {ai.summary ? <SubscriptionFigures facts={ai.summary} /> : null}

      <div className="grid gap-4 md:grid-cols-2">
        {hasClaude ? null : <ClaudeBalanceUnavailable />}
        {ai.providers.map((provider) => (
          <AiProviderCard
            key={provider.id}
            provider={provider}
            items={summary.services.items}
            today={summary.period.today}
            onSaved={() => onRefresh?.(false)}
          />
        ))}
      </div>

      <SectionCard title="By provider" info="Who was paid this month, from the ledger.">
        <ProvidersTable rows={month.byProvider} />
      </SectionCard>
      <SectionCard
        title="By task"
        info="By what spent it: which task spent the money, rather than which vendor was paid."
      >
        <SourcesTable rows={month.bySource} />
        <Note>
          <Link to={USAGE_LEDGER_HREF} className="inline-flex items-center gap-1 underline">
            Open the full ledger, call by call{' '}
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Note>
      </SectionCard>
    </div>
  );
}
