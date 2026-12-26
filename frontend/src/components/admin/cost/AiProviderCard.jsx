/**
 * One AI service on the Cost page's AI tab, drawn by its `kind`: what that
 * vendor can tell us about money, then what the owner typed about the plan on
 * the Services tab (AiLedgerFacts).
 *
 *   prepaid       credit bought ahead; what is left is the site's estimate
 *   credits       the vendor says how many credits are left
 *   azure-budget  billed by Azure, with the detail on the Cloud Spend tab
 *   subscription  only the owner's sheet knows what it costs
 *   budget        a monthly budget the site enforces itself
 *   ledger, free  only the site's own usage estimate
 *
 * A kind this page does not know (a newer server) is drawn as `ledger`. A
 * figure the server does not know is a dash, never a zero.
 */
import React from 'react';
import { Link } from 'react-router';
import { AlertTriangle } from 'lucide-react';
import { percent } from '@/lib/cost';
import { LogoMark } from '@/components/admin/shared/OrganisationLogo';
import AiLedgerFacts from './AiLedgerFacts';
import ClaudeCreditCard from './ClaudeCreditCard';
import { tabHref } from './tabs';
import { BudgetBar, DateText, Figure, Figures, Money, SectionCard, fmtCount } from './costShared';

/** The one line each provider card says under its figures. */
function Note({ children }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

function CreditsCard({ provider }) {
  if (provider.error) {
    return (
      <p className="flex items-start gap-1.5 text-xs text-warn">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Credits could not be read: {provider.error}</span>
      </p>
    );
  }
  const used = Number.isFinite(provider.percentLeft) ? 100 - provider.percentLeft : null;
  return (
    <>
      <BudgetBar percent={used} label={`${provider.label} credits used`} />
      <Figures>
        <Figure label="Credits left" value={fmtCount(provider.left)} />
        <Figure
          label="Of"
          value={fmtCount(provider.limit)}
          note={provider.plan ? `${provider.plan} plan` : null}
        />
        <Figure label="Resets" value={<DateText value={provider.resetAt} />} />
        <Figure label="Ledger spend" value={<Money value={provider.monthToDate} />} />
      </Figures>
    </>
  );
}

function BudgetCard({ provider }) {
  return (
    <>
      <BudgetBar
        percent={provider.percentUsed ?? percent(provider.monthToDate, provider.budget)}
        label={`${provider.label} budget`}
      />
      <Figures>
        <Figure label="This month" value={<Money value={provider.monthToDate} />} />
        <Figure label="Budget" value={<Money value={provider.budget} />} />
        <Figure label="Images" value={fmtCount(provider.images)} />
        <Figure label="Per image" value={<Money value={provider.unitCostUsd} />} />
      </Figures>
    </>
  );
}

function AzureBudgetCard({ provider }) {
  return (
    <>
      <BudgetBar
        percent={percent(provider.monthToDate, provider.budget)}
        forecastPercent={percent(provider.forecast, provider.budget)}
        label={`${provider.label} budget`}
      />
      <Figures>
        <Figure label="This month" value={<Money value={provider.monthToDate} />} />
        <Figure label="Forecast" value={<Money value={provider.forecast} />} />
        <Figure label="Budget" value={<Money value={provider.budget} />} />
      </Figures>
      <Note>
        {provider.note}{' '}
        {provider.scopeId ? (
          <Link to={tabHref('azure')} className="underline">
            Open the Cloud Spend tab
          </Link>
        ) : null}
      </Note>
    </>
  );
}

function LedgerCard({ provider }) {
  return (
    <>
      <Figures>
        <Figure label="This month" value={<Money value={provider.monthToDate} />} />
        <Figure label="Calls" value={fmtCount(provider.calls)} />
      </Figures>
      {provider.note ? <Note>{provider.note}</Note> : null}
    </>
  );
}

/** Nothing of its own to draw: the plan and price come from the sheet, below. */
function SubscriptionCard() {
  return null;
}

/** What a kind of card needs explaining, behind its question mark. */
const INFO_BY_KIND = {
  credits:
    'Credits are what the plan includes each period; the ledger spend is what the site’s own records say the calls would cost.',
  prepaid:
    'Anthropic gives the site no way to read the balance. What is left is an estimate: the balance you typed, less what this site’s own calls have cost since.',
  subscription:
    'This vendor tells the site nothing about cost. The plan, price and renewal date are the ones you typed on the Services tab.',
};

const CARD_BY_KIND = {
  prepaid: ClaudeCreditCard,
  subscription: SubscriptionCard,
  credits: CreditsCard,
  budget: BudgetCard,
  'azure-budget': AzureBudgetCard,
  ledger: LedgerCard,
  free: LedgerCard,
};

/** Whether the site holds the key, in words; nothing when it does. */
const KEY_STATE = new Map([
  [false, 'not configured'],
  [null, 'not read yet'],
]);

/**
 * @param {object} props
 * @param {object} props.provider the card as the server sends it
 * @param {object[]} [props.items] the rows of the Services sheet, to name them
 * @param {string} [props.today] the server's day, for the balance form
 * @param {() => void} [props.onSaved] called after the Claude balance is saved
 */
export default function AiProviderCard({ provider, items = [], today = '', onSaved }) {
  const Body = CARD_BY_KIND[provider.kind] ?? LedgerCard;
  const keyState = KEY_STATE.get(provider.configured ?? null) ?? null;
  return (
    <SectionCard
      title={
        <span className="flex flex-wrap items-baseline gap-2">
          <span className="inline-flex self-center">
            <LogoMark name={provider.id} className="h-4 w-4" />
          </span>
          {provider.label}
          {keyState ? (
            <span className="text-xs font-normal text-muted-foreground">{keyState}</span>
          ) : null}
        </span>
      }
      about={provider.label}
      info={INFO_BY_KIND[provider.kind] ?? null}
      className="h-full"
    >
      <Body provider={provider} today={today} onSaved={onSaved} />
      <AiLedgerFacts provider={provider} items={items} />
    </SectionCard>
  );
}
