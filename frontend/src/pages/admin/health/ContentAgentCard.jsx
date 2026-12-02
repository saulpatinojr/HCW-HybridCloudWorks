/**
 * The content agent's card on the Health page's Overview: its key, the sections switched off, and the refusals. Moved out of signals.jsx, which re-exports it, when that file grew
 * too long; the card rules at the top of signals.jsx apply here too.
 */
import React from 'react';
import { Link } from 'react-router';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Bot } from 'lucide-react';
import { contentAgentVerdict } from './probeEvaluators';
import { AGENT_KEY_TAB, KODA } from './probeKit';

import {
  CardRow,
  CheckedFooter,
  formatTimestamp,
  getBadgeVariantByCount,
  SignalCardHeader,
} from './signalParts';

/** The key's one word and the badge colour that goes with it. */
function keyBadge(key) {
  if (key.unavailable) return { word: 'could not be read', variant: 'outline' };
  if (!key.present) return { word: 'none', variant: 'outline' };
  if (key.active) return { word: 'active', variant: 'secondary' };
  return { word: 'revoked', variant: 'destructive' };
}

/**
 * The word in the card's top corner (#2053). It is the verdict's own word,
 * with one exception: Healthy is kept for a key that can be used. A key that
 * was never made, or one the owner has revoked (switched off for good), has
 * nothing to be healthy about, so its card says Unknown: the grey word this
 * page already uses when there is nothing to judge, such as a scheduler that
 * has written no run. Not Degraded, because revoking a key is the owner's own
 * act and not a fault. The Key badge and the sentence underneath say which of
 * the two it is. A revoked key that is still being called keeps the verdict's
 * Degraded, because that is a real thing to look at.
 *
 * The rule is the card's and not the verdict's, because the verdict has a
 * twin on the server (the health pulse's checkContentAgent) and
 * statusParity.test.js holds the two to the same word. The Checks tab's
 * Content agent probe therefore still reads Healthy for these two keys, until
 * the server's copy is changed with the verdict.
 */
export function agentCardStatus(key, verdict) {
  const canBeUsed = Boolean(key.present && key.active);
  return verdict.status === 'healthy' && !canBeUsed ? 'unknown' : verdict.status;
}

/**
 * The rows that describe a key the snapshot has: when it was last used, when
 * it was rotated (or, for a key never rotated, when it was created, said as
 * such) and which switches are off. Nothing here is shown for a key that is
 * absent or unread, because none of it would be a fact.
 */
function KeyRows({ keyState, sectionsOff }) {
  return (
    <>
      <CardRow label="Last used">
        <Badge variant="outline">{formatTimestamp(keyState.lastUsedAt)}</Badge>
      </CardRow>
      {keyState.rotatedAt ? (
        <CardRow label="Rotated">
          <Badge variant="outline">{formatTimestamp(keyState.rotatedAt)}</Badge>
        </CardRow>
      ) : (
        <CardRow label="Created, never rotated">
          <Badge variant="outline">{formatTimestamp(keyState.createdAt)}</Badge>
        </CardRow>
      )}
      <CardRow label="Switches off">
        <span className="text-right text-xs text-muted-foreground" data-testid="agent-switches-off">
          {sectionsOff.length
            ? sectionsOff.map((section) => section.label).join(', ')
            : 'none, every switch is on'}
        </span>
      </CardRow>
    </>
  );
}

/** The refusal count, or the fact that it could not be made. */
function RefusalsBadge({ denials }) {
  if (denials.unavailable) return <Badge variant="outline">could not be counted</Badge>;
  const total = denials.total || 0;
  return (
    <Badge variant={getBadgeVariantByCount(total, 'destructive')}>
      {total}
      {denials.bounded ? '+' : ''}
    </Badge>
  );
}

/**
 * The reasons, most frequent first, when the read made it and found any. At
 * the read's bound each count is a floor, like the total, so it carries the
 * same "+".
 */
function RefusalReasons({ denials }) {
  if (denials.unavailable || !denials.byReason?.length) return null;
  const floor = denials.bounded ? '+' : '';
  return (
    <ul className="space-y-1 text-xs" data-testid="agent-denials-by-reason">
      {denials.byReason.slice(0, 6).map((row) => (
        <li key={row.reason} className="flex items-center justify-between font-mono">
          <span>{row.reason}</span>
          <span className="text-muted-foreground">
            {row.count}
            {floor}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * The key's own tab on the Agents page: Koda's for a block that names no
 * key, and the same shape for any other agent key the snapshot names.
 */
function keyTab(agent) {
  if (!agent?.id || agent.id === 'koda') return KODA;
  return AGENT_KEY_TAB(agent);
}

/**
 * One agent key's card (Koda's, and one more per key the snapshot's
 * `agents` carries): its key, the switches that are off and the day's
 * refusals by reason, from its block in the snapshot (#1491). The same
 * verdict as the Content agent probe on Checks, except that the corner never
 * says Healthy for a key that cannot be used (agentCardStatus). Never the
 * key or its hint:
 * that is the key's own tab's, behind super_admin. A snapshot without the block
 * (one written before this card existed) gets the verdict sentence and the
 * link only: rows of "none" and "0" would read as findings.
 */
export function ContentAgentCard({ agent }) {
  const verdict = contentAgentVerdict(agent);
  const key = agent?.key || {};
  const denials = agent?.denials || {};
  const badge = keyBadge(key);
  const sectionsOff = agent?.sectionsOff || [];
  const tab = keyTab(agent);
  const kodaLink = (
    <p className="text-xs">
      <Link to={tab.to} className="font-medium text-primary underline-offset-2 hover:underline">
        {tab.label}: the key, its switches and the route list
      </Link>
    </p>
  );
  return (
    <Card className="flex h-full flex-col" data-testid="content-agent-card">
      <SignalCardHeader
        icon={<Bot className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
        title={`Content agent (${agent?.label || 'Koda'})`}
        status={agentCardStatus(key, verdict)}
      />
      <CardContent className="flex flex-1 flex-col gap-2 text-sm">
        <p className="text-xs text-muted-foreground">{verdict.summary}</p>
        {agent ? (
          <>
            <CardRow label="Key">
              <Badge variant={badge.variant}>{badge.word}</Badge>
            </CardRow>
            {key.present ? <KeyRows keyState={key} sectionsOff={sectionsOff} /> : null}
            <CardRow label="Refusals, last 24 h">
              <RefusalsBadge denials={denials} />
            </CardRow>
            <RefusalReasons denials={denials} />
            {denials.lastAt ? (
              <p className="text-xs text-muted-foreground">
                Last refusal {formatTimestamp(denials.lastAt)}.
              </p>
            ) : null}
          </>
        ) : null}
        {kodaLink}
        <CheckedFooter at={agent?.lastCheckedAt} />
      </CardContent>
    </Card>
  );
}
