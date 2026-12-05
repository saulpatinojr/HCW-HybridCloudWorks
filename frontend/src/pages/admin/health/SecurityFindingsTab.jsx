/**
 * The Health Hub's Security findings tab: Aikido's open issues for this
 * workspace, condensed.
 *
 * Every number comes from `GET cms/security-findings` (useSecurityFindings).
 * The route returns counts, rule names, issue types, severities and the names
 * of the places findings were seen — no finding text or code — so a row links
 * to Aikido's issue list for the detail rather than inventing any here.
 * Everything is rendered as text; nothing the route sends is read as HTML.
 */

import React from 'react';
import { Link } from 'react-router';
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TabError, TabLoading } from '@/components/admin/integrations/TabNotice';
import { AlertTriangle, ExternalLink, KeyRound, RefreshCw, ShieldAlert } from 'lucide-react';

import { toneClasses } from '@/lib/status';
import { SectionHeading } from '@/components/admin/shared/CardHeading';
import { ExternalAnchor, TableCard } from './CodeQualityTab';
import {
  SEVERITIES,
  locationKindLabel,
  safeHref,
  truncatedNote,
  typeLabel,
  typeRows,
} from './securityFindings';

// A severity, as a tone. Critical and high are bad, medium needs attention,
// low is grey; the word on the badge says which it is.
export const SEVERITY_TONE = {
  critical: `${toneClasses('bad').border} ${toneClasses('bad').text}`,
  high: `${toneClasses('bad').border} ${toneClasses('bad').text}`,
  medium: `${toneClasses('warn').border} ${toneClasses('warn').text}`,
  low: 'border-border text-muted-foreground',
};

// The colour of a severity's count on its tile, when that count is not zero.
export const SEVERITY_COUNT_TONE = {
  critical: toneClasses('bad').text,
  high: toneClasses('bad').text,
  medium: toneClasses('warn').text,
  low: '',
};

const SEVERITY_WORDS = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };

function SeverityBadge({ severity }) {
  return (
    <Badge variant="outline" className={SEVERITY_TONE[severity] ?? SEVERITY_TONE.low}>
      {severity || 'unknown'}
    </Badge>
  );
}

function Header({ findings }) {
  const busy = findings.loading || findings.refreshing;
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <SectionHeading as="h2" className="text-lg" title="Security findings">
        Aikido’s open security issues for this workspace, read server-side and cached for ten
        minutes. Counts, rules and places only; the findings themselves live on Aikido.
      </SectionHeading>
      <Button variant="outline" size="sm" onClick={findings.refresh} disabled={busy}>
        <RefreshCw className={`mr-2 h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> Refresh
      </Button>
    </div>
  );
}

function NotConfigured({ body }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-start gap-3 rounded-xl border border-warn-border bg-warn-soft p-4 text-sm"
    >
      <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-medium">Aikido is not configured.</p>
        <p className="text-muted-foreground">
          Add the Aikido client ID and client secret on the{' '}
          <Link to="/admin/integrations?tab=keys" className="underline underline-offset-2">
            Integrations Keys tab
          </Link>
          , then press Refresh. Everything else on this page still works.
        </p>
        {safeHref(body.dashboardUrl) ? (
          <ExternalAnchor href={body.dashboardUrl} className="text-primary">
            Open Aikido <ExternalLink className="h-3 w-3" />
          </ExternalAnchor>
        ) : null}
      </div>
    </div>
  );
}

const count = (value) => (Number.isFinite(value) ? value : 0);

function Tile({ label, value, tone = '', children }) {
  return (
    <div role="listitem" className="h-full rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`mt-1 font-mono text-2xl font-bold tabular-nums ${tone}`}>{value}</p>
      {children}
    </div>
  );
}

function SeverityTiles({ data }) {
  const overdue = count(data.overdue);
  return (
    <div
      role="list"
      aria-label="Open findings by severity"
      className="grid auto-rows-fr grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-6"
    >
      <Tile label="Open findings" value={count(data.total)}>
        {count(data.unclassified) > 0 ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Without a severity: {data.unclassified}
          </p>
        ) : null}
      </Tile>
      {SEVERITIES.map((severity) => {
        const value = count(data.bySeverity?.[severity]);
        return (
          <Tile
            key={severity}
            label={SEVERITY_WORDS[severity]}
            value={value}
            tone={value > 0 ? SEVERITY_COUNT_TONE[severity] : ''}
          />
        );
      })}
      <Tile label="Past due" value={overdue} tone={overdue > 0 ? toneClasses('bad').text : ''}>
        <p className="mt-1 text-xs text-muted-foreground">Open past their fix-by date</p>
      </Tile>
    </div>
  );
}

function TypeCard({ byType }) {
  const rows = typeRows(byType);
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardDescription>By type</CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length ? (
          <ul aria-label="Open findings by type" className="space-y-1 text-sm">
            {rows.map(({ type, label, count: value }) => (
              <li key={type} className="flex justify-between gap-4">
                <span className="truncate">{label}</span>
                <span className="font-mono tabular-nums text-muted-foreground">{value}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No open findings.</p>
        )}
      </CardContent>
    </Card>
  );
}

const rowsOf = (list) => (Array.isArray(list) ? list : []);

function TopRules({ rows, href }) {
  return (
    <TableCard title="Top rules" label="Top rules" headings={['Rule', 'Type', 'Severity', 'Count']}>
      {rowsOf(rows).map((row) => (
        <tr key={`${row.type}:${row.rule}`}>
          <td className="py-1.5 pr-3">
            <ExternalAnchor href={href}>{row.rule}</ExternalAnchor>
          </td>
          <td className="py-1.5 pr-3 text-muted-foreground">{typeLabel(row.type)}</td>
          <td className="py-1.5 pr-3">
            <SeverityBadge severity={row.severity} />
          </td>
          <td className="py-1.5 font-mono tabular-nums">{row.count}</td>
        </tr>
      ))}
    </TableCard>
  );
}

function TopLocations({ rows, href }) {
  return (
    <TableCard
      title="Top locations"
      label="Top locations"
      headings={['Where', 'Kind', 'Worst severity', 'Count']}
    >
      {rowsOf(rows).map((row) => (
        <tr key={`${row.kind}:${row.name}`}>
          <td className="max-w-[28rem] break-all py-1.5 pr-3 font-mono text-xs">
            <ExternalAnchor href={href}>{row.name}</ExternalAnchor>
          </td>
          <td className="py-1.5 pr-3 text-muted-foreground">{locationKindLabel(row.kind)}</td>
          <td className="py-1.5 pr-3">
            <SeverityBadge severity={row.severity} />
          </td>
          <td className="py-1.5 font-mono tabular-nums">{row.count}</td>
        </tr>
      ))}
    </TableCard>
  );
}

function Provenance({ data }) {
  const note = truncatedNote(data.truncated);
  const asOf = data.fetchedAt || data.cachedAt;
  const workspace = typeof data.workspace?.name === 'string' ? data.workspace.name : '';
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {workspace ? <span>Workspace: {workspace}</span> : null}
      {asOf ? <span>As of {new Date(asOf).toLocaleString()}</span> : null}
      <ExternalAnchor href={data.dashboardUrl} className="text-primary">
        <ShieldAlert className="h-3 w-3" /> Open in Aikido <ExternalLink className="h-3 w-3" />
      </ExternalAnchor>
      {safeHref(data.issuesUrl) ? (
        <ExternalAnchor href={data.issuesUrl} className="text-primary">
          Open the issue list <ExternalLink className="h-3 w-3" />
        </ExternalAnchor>
      ) : null}
      {note ? (
        <span role="note" className="flex items-center gap-1 text-warn">
          <AlertTriangle className="h-3 w-3" /> {note}
        </span>
      ) : null}
    </div>
  );
}

function Summary({ data }) {
  const href = safeHref(data.issuesUrl) || safeHref(data.dashboardUrl);
  return (
    <div className="space-y-4">
      <Provenance data={data} />
      <SeverityTiles data={data} />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <TypeCard byType={data.byType} />
        <div className="space-y-4 xl:col-span-2">
          <TopRules rows={data.topRules} href={href} />
          <TopLocations rows={data.topLocations} href={href} />
        </div>
      </div>
    </div>
  );
}

function Body({ findings }) {
  if (findings.loading) return <TabLoading>Reading Aikido’s open security issues…</TabLoading>;
  if (findings.error) return <TabError message={findings.error} onRetry={findings.refresh} />;
  if (findings.notConfigured) return <NotConfigured body={findings.notConfigured} />;
  if (findings.data) return <Summary data={findings.data} />;
  return null;
}

export default function SecurityFindingsTab({ findings }) {
  return (
    <div className="space-y-4">
      <Header findings={findings} />
      <Body findings={findings} />
    </div>
  );
}
