/**
 * The Claude card: credit bought ahead of use. Anthropic gives the site no way
 * to read the balance, so the owner types what the billing page shows and the
 * server takes off what this site's own calls have cost since
 * (functions/src/lib/cost/claude-credit.js). Every figure of it is called an
 * estimate, and calls with no known price are said beside it.
 */
import React from 'react';
import { ExternalLink } from 'lucide-react';
import ClaudeBalanceForm from './ClaudeBalanceForm';
import { BudgetBar, DateText, Figure, Figures, Money, fmtCount } from './costShared';

const STATE_TEXT = {
  'not-typed': 'No balance typed yet, so the site cannot say how much is left.',
  'not-read-yet':
    'The balance is saved. What was spent since is worked out at the next reading of the cost figures.',
};

function Estimated({ credit, label }) {
  const used = Number.isFinite(credit.percentLeft) ? 100 - credit.percentLeft : null;
  return (
    <>
      <BudgetBar percent={used} label={`${label} credit used`} />
      <Figures>
        <Figure
          label="Left (estimate)"
          value={<Money value={credit.estimatedLeftUsd} />}
          note={Number.isFinite(credit.percentLeft) ? `${credit.percentLeft}% left` : null}
        />
        <Figure
          label="Balance typed"
          value={<Money value={credit.balanceUsd} />}
          note={<DateText value={credit.balanceDate} />}
        />
        <Figure
          label="Spent since"
          value={<Money value={credit.estimatedSpentSinceUsd} />}
          note={`${fmtCount(credit.callsSince)} calls`}
        />
      </Figures>
      {credit.unpricedCallsSince > 0 ? (
        <p className="text-xs text-warn">
          {credit.unpricedCallsSince} of those calls have no known price, so the true figure left is
          lower.
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">
        It cannot see use of the account outside this site, or credit added since. Type the balance
        again after you add credit.
      </p>
    </>
  );
}

export default function ClaudeCreditCard({ provider, today, onSaved }) {
  const { credit, label } = provider;
  return (
    <>
      {credit?.state === 'estimated' ? (
        <Estimated credit={credit} label={label} />
      ) : (
        <p className="text-xs text-muted-foreground">
          {STATE_TEXT[credit?.state] ?? STATE_TEXT['not-typed']}
        </p>
      )}
      {credit?.lastReadFailed ? (
        <p className="text-xs text-warn">
          The last reading of the spend since then failed. Press Refresh on the Overview tab to try
          again.
        </p>
      ) : null}
      <Figures>
        <Figure label="This month" value={<Money value={provider.monthToDate} />} />
        <Figure label="Calls" value={fmtCount(provider.calls)} />
      </Figures>
      <ClaudeBalanceForm credit={credit} today={today} onSaved={onSaved} />
      {credit?.billingUrl ? (
        <p className="text-xs">
          <a
            href={credit.billingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 underline"
          >
            Open the Claude billing page <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </p>
      ) : null}
    </>
  );
}
