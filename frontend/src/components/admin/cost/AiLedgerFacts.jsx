/**
 * What the owner typed about one AI service on the Services tab: the plan, the
 * price and the renewal. The server says which row of that sheet belongs to
 * the card (`provider.ledger`, functions/src/lib/cost/ai-services.js):
 *
 *   matched  exactly one row fits; its facts are shown
 *   none     no row fits; nothing is known
 *   unclear  more than one row could be it, so the owner is asked which
 *
 * A gap is said ("not filled in") with a link that opens the row to fill in.
 * A price the owner has not typed is never shown as zero. A server from
 * before this block sends none, and then nothing is drawn.
 */
import React from 'react';
import AdminLink from '@/components/admin/shared/AdminLink';
import { cycleLabel, renewalLabel } from '@/lib/cost';
import { subscriptionHref } from '@/lib/itemLinks';
import { tabHref } from './tabs';
import { DateText, Figure, Figures } from './costShared';

const NOT_FILLED_IN = 'not filled in';

/** The kinds that are paid as a plan, so a missing row is worth saying. */
const PAID_AS_A_PLAN = new Set(['subscription', 'credits']);

/** The amount in the row's own currency; a sheet row need not be in dollars. */
function priceText({ priceKnown, amount, currency, cycle }) {
  if (cycle === 'free') return 'Free';
  if (!priceKnown || !Number.isFinite(amount)) return NOT_FILLED_IN;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: /^[A-Z]{3}$/.test(currency ?? '') ? currency : 'USD',
  }).format(amount);
}

function Matched({ ledger, label }) {
  const cancelled = ledger.status === 'cancelled';
  const free = ledger.cycle === 'free';
  // A free or cancelled plan has no renewal to fill in.
  const renews = !free && !cancelled;
  let what = 'Edit the plan and price';
  if (!ledger.plan || (!free && !ledger.priceKnown)) what = 'Fill in the plan and price';
  else if (renews && !ledger.nextRenewal) what = 'Fill in the renewal date';
  return (
    <>
      <Figures className="sm:grid-cols-3">
        <Figure label="Plan" value={ledger.plan || NOT_FILLED_IN} />
        <Figure
          label="Price"
          value={priceText(ledger)}
          note={ledger.priceKnown && ledger.cycle !== 'free' ? cycleLabel(ledger.cycle) : null}
        />
        <Figure
          label="Renews"
          value={
            <DateText
              value={ledger.nextRenewal}
              fallback={renews ? NOT_FILLED_IN : 'does not renew'}
            />
          }
          note={
            Number.isFinite(ledger.daysUntilRenewal) ? renewalLabel(ledger.daysUntilRenewal) : null
          }
        />
      </Figures>
      <p className="text-xs text-muted-foreground">
        {cancelled ? 'Marked cancelled on the Services tab. ' : ''}
        <AdminLink to={subscriptionHref(ledger.itemId)} aria-label={`${what} of ${label}`}>
          {what}
        </AdminLink>
        {ledger.link ? (
          <>
            {' · '}
            <a
              href={ledger.link}
              target="_blank"
              rel="noopener noreferrer"
              className="underline"
              aria-label={`Billing page of ${label}`}
            >
              Billing page
            </a>
          </>
        ) : null}
      </p>
    </>
  );
}

/** More than one row could be this service: name them, each opening to be corrected. */
function Unclear({ ledger, items, label }) {
  const nameOf = (id) => items.find((item) => item.id === id)?.name;
  return (
    <div className="space-y-1 text-xs">
      <p className="text-warn">
        More than one row on the Services tab could be {label}, so none is used. Which one is it?
        Put the service’s full name in that row’s Vendor box, or remove the row you do not need.
      </p>
      <ul className="list-disc space-y-1 pl-5">
        {(ledger.possibleItemIds ?? []).map((id, index) => (
          <li key={id}>
            <AdminLink to={subscriptionHref(id)}>Open {nameOf(id) ?? `row ${index + 1}`}</AdminLink>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function AiLedgerFacts({ provider, items = [] }) {
  const { ledger, label, kind } = provider;
  if (!ledger) return null;
  let body = null;
  if (ledger.state === 'matched') body = <Matched ledger={ledger} label={label} />;
  else if (ledger.state === 'unclear') {
    body = <Unclear ledger={ledger} items={items} label={label} />;
  } else if (PAID_AS_A_PLAN.has(kind)) {
    body = (
      <p className="text-xs text-muted-foreground">
        Plan and price: {NOT_FILLED_IN}.{' '}
        <AdminLink to={tabHref('services')} aria-label={`Add ${label} on the Services tab`}>
          Add it on the Services tab
        </AdminLink>
      </p>
    );
  }
  if (!body) return null;
  return (
    <section
      aria-label={`${label}: plan and price`}
      className="space-y-2 border-t border-border pt-3"
    >
      {body}
    </section>
  );
}
