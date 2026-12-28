import React, { useCallback, useEffect, useState } from 'react';
import { toneClasses } from '@/lib/status';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading, { SectionHeading } from '@/components/admin/shared/CardHeading';
import { Loader2, Activity, Zap, DollarSign } from 'lucide-react';
import EmptyState from '@/components/admin/shared/EmptyState';
import { aiEngine } from '@/lib/aiEngine';
import { describeExtras, hasKnownCost } from '@/lib/aiEngine/usage';
import {
  CHART_GREY,
  CHART_TICK,
  CHART_TOOLTIP,
  CHART_TOOLTIP_ITEM,
} from '@/components/admin/shared/chartTheme';

const WARN = toneClasses('warn');

// The chart's colours are the shared ones (components/admin/shared/
// chartTheme.js). Its axis labels are one size larger than the shared tick.
const AXIS_TICK = { ...CHART_TICK, fontSize: 12 };

function fmtCost(usd) {
  if (!usd) return '$0.00';
  if (usd < 0.000001) return usd < 0.00000001 ? '<$0.00000001' : `$${usd.toFixed(8)}`;
  if (usd < 0.01) return `$${usd.toFixed(6)}`;
  return `$${usd.toFixed(4)}`;
}

function fmtTokens(n) {
  if (!n) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

/**
 * What was used: tokens, then audio minutes and web searches under them. A
 * call billed by time has no tokens, so its minutes stand alone; "0" would
 * read as a call that did nothing.
 */
function UsedCell({ tokens, audioSeconds, webSearches, className = '' }) {
  const extras = describeExtras({ audioSeconds, webSearches });
  const showTokens = tokens > 0 || extras.length === 0;
  return (
    <td className={`py-3 text-right ${className}`}>
      {showTokens && fmtTokens(tokens)}
      {extras.map((extra) => (
        <span
          key={extra}
          className={showTokens ? 'block whitespace-nowrap text-muted-foreground' : 'block'}
        >
          {extra}
        </span>
      ))}
    </td>
  );
}

function timeAgo(ts) {
  if (!ts) return 'Never';
  const date = ts?.toDate ? ts.toDate() : new Date(ts);
  const secs = Math.floor((Date.now() - date) / 1000);
  if (secs < 60) return 'just now';
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  return date.toLocaleDateString();
}

/**
 * Readable names for the `source` values ai/usage.js stamps.
 *
 * Exported so a test can hold it against the backend's own USAGE_SOURCES: a
 * source added there without a label here shows the raw slug on screen, which
 * is the same class of silent drift DEFAULT_PROVIDERS had.
 */
export const SOURCE_LABELS = {
  admin: 'Admin playground',
  // What the Playground sends today (aiEngine.chat's default source); 'admin' is the
  // older spelling, kept so historical rows still read as words.
  admin_playground: 'Admin playground',
  'listen-and-learn:script': 'Listen & Learn — script',
  'listen-and-learn:source-script': 'Listen & Learn — source-grounded script',
  'listen-and-learn:audio': 'Listen & Learn — audio',
  'podcast:script': 'Podcast transcript — script',
  'podcast:audio': 'Podcast transcript — audio',
  'podcast:sample': 'Podcast voice — live check',
  'article:audio': 'Articles read aloud',
  'intro-music': 'Intro music',
  'podcast:recording-transcript': 'Recording hub, upload to text',
  admin_test: 'AI engine — Test',
  'ai-engine:probe': 'AI engine — weekly check',
  // The Tasks tab's per-task Test (ADR 0034 slice 4): the same one-word
  // prompt, sent down a task's chain until a candidate answers.
  'ai-engine:task-test': 'AI engine — task Test',
  // Replicate image generation (2026-10-05): one row per output image, priced per image.
  'images:cover': 'Cover images (Replicate)',
  'images:manual': 'Images made on the Images pages (Replicate)',
  // A router call whose site named no feature (ADR 0033); the call-sites
  // test keeps production code from writing it.
  'ai:unspecified': 'AI — task not named',
};

/**
 * The prefix the router stamps on the row it writes for every call
 * (functions/src/lib/ai/usage.js featureSource): `ai:<feature>`. The label
 * is the feature's catalogue entry, read from the API with the switches, so
 * a new feature never shows as a raw slug here.
 */
export const FEATURE_SOURCE_PREFIX = 'ai:';

/** A readable name for a usage row's `source`. */
export function labelForSource(source, catalogue = {}) {
  if (SOURCE_LABELS[source]) return SOURCE_LABELS[source];
  if (typeof source === 'string' && source.startsWith(FEATURE_SOURCE_PREFIX)) {
    const feature = source.slice(FEATURE_SOURCE_PREFIX.length);
    return `AI — ${catalogue[feature]?.label || feature}`;
  }
  return source;
}

export default function AIEngineUsageTab() {
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [catalogue, setCatalogue] = useState({});

  // A failed read is said, with a retry. Until ADR 0033 this promise had no
  // catch and a 403 left the spinner turning forever.
  const load = useCallback(() => {
    aiEngine
      .getUsageRecords(200)
      .then((result) => setRecords(result))
      .catch((err) => setError(err?.message || 'Usage could not be read.'))
      .finally(() => setLoading(false));
    // Labels for the `ai:<feature>` rows; a failure here only leaves the slug.
    aiEngine
      .getAiFeatures?.()
      .then((answer) => setCatalogue(answer?.catalogue || {}))
      .catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const retry = () => {
    setLoading(true);
    setError(null);
    load();
  };

  const agg = aiEngine.aggregateByProvider(records);
  const chartData = Object.entries(agg).map(([provider, data]) => ({
    provider,
    tokens: data.tokens,
    cost: data.costUsd,
    calls: data.calls,
    unpriced: data.unpriced,
    webSearches: data.webSearches,
    audioSeconds: data.audioSeconds,
  }));

  // Grouped by what spent the money. Provider answers "which vendor"; this
  // answers "which task" — the audio and image rows carry their task as the
  // source too since ADR 0034 slice 5 — which is the question when one
  // vendor serves several and their rates differ by an order of magnitude.
  const sourceRows = Object.entries(aiEngine.aggregateBySource(records))
    .map(([source, data]) => ({
      source,
      tokens: data.tokens,
      cost: data.costUsd,
      calls: data.calls,
      estimated: data.estimated,
      unpriced: data.unpriced,
      webSearches: data.webSearches,
      audioSeconds: data.audioSeconds,
    }))
    .sort((a, b) => b.cost - a.cost || b.tokens - a.tokens);

  const totalTokens = records.reduce((sum, record) => sum + (record.totalTokens || 0), 0);
  const totalCost = records.reduce(
    (sum, record) => sum + (hasKnownCost(record) ? record.estimatedCostUsd : 0),
    0
  );
  const totalCalls = records.length;
  const unpricedCalls = records.filter((record) => !hasKnownCost(record)).length;

  if (error) {
    return (
      <EmptyState
        variant="error"
        title="Usage could not be read"
        description={error}
        onRetry={retry}
      />
    );
  }

  return (
    <div className="space-y-4">
      <SectionHeading as="h2" title="Usage & cost" className="text-lg">
        Estimates for the last 200 recorded calls, not a provider invoice. Unknown costs are
        excluded from subtotals. The cost of Claude’s web searches is already in its figures. Plaud
        publishes no price per minute, so its rows show minutes and no dollars.
      </SectionHeading>
      <p className="text-sm text-muted-foreground">
        A Claude call this site stopped waiting for is listed as timed out, with no cost; Claude may
        still charge for it. Other providers leave no row for one. The provider’s own page has the
        final figure.
      </p>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: 'Total calls', value: totalCalls.toLocaleString(), icon: Activity },
          { label: 'Total tokens', value: fmtTokens(totalTokens), icon: Zap },
          {
            label: 'Est. Cost (USD)',
            value: fmtCost(totalCost),
            icon: DollarSign,
            note:
              unpricedCalls > 0
                ? `${unpricedCalls} call${unpricedCalls === 1 ? '' : 's'} with unknown cost excluded; subtotal is incomplete`
                : null,
          },
        ].map(({ label, value, icon: Icon, note }) => (
          <Card key={label}>
            <CardContent className="flex items-center gap-3 pt-6">
              <Icon className="h-5 w-5 text-muted-foreground shrink-0" aria-hidden="true" />
              <div>
                <p className="mb-0 text-sm text-muted-foreground">{label}</p>
                <p className="mb-0 text-lg font-semibold">{value}</p>
                {note && <p className={`mb-0 mt-1 text-sm ${WARN.text}`}>{note}</p>}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {chartData.length > 0 && (
        <Card>
          <CardHeading title="Tokens by provider" titleClassName="text-sm" />
          <CardContent>
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={chartData} margin={{ top: 0, right: 0, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="currentColor" opacity={0.1} />
                <XAxis dataKey="provider" tick={AXIS_TICK} stroke={CHART_GREY} />
                <YAxis
                  tick={AXIS_TICK}
                  stroke={CHART_GREY}
                  tickFormatter={(value) => fmtTokens(value)}
                />
                <Tooltip
                  formatter={(value, name) => [
                    name === 'tokens' ? fmtTokens(value) : `$${value.toFixed(6)}`,
                    name === 'tokens' ? 'Tokens' : 'Est. Cost',
                  ]}
                  contentStyle={CHART_TOOLTIP}
                  itemStyle={CHART_TOOLTIP_ITEM}
                  cursor={{ fill: 'hsl(var(--muted))' }}
                />
                <Bar dataKey="tokens" fill={CHART_GREY} radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      {chartData.length > 0 && (
        <Card>
          <CardHeading title="Breakdown by provider" titleClassName="text-sm" />
          <CardContent>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-muted-foreground border-b">
                  <th className="text-left pb-3 font-semibold">Provider</th>
                  <th className="text-right pb-3 font-semibold">Calls</th>
                  <th className="text-right pb-3 font-semibold">Tokens</th>
                  <th className="text-right pb-3 font-semibold">Est. Cost</th>
                </tr>
              </thead>
              <tbody>
                {chartData
                  .sort((a, b) => b.tokens - a.tokens)
                  .map((row) => (
                    <tr key={row.provider} className="border-b border-border">
                      <td className="py-3 font-medium">{row.provider}</td>
                      <td className="py-3 text-right text-muted-foreground">{row.calls}</td>
                      <UsedCell {...row} />
                      <td className="py-3 text-right font-mono">
                        {fmtCost(row.cost)}
                        {row.unpriced > 0 && <span className={`ml-1 ${WARN.text}`}>+ unknown</span>}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {sourceRows.length > 0 && (
        <Card>
          <CardHeading title="Breakdown by task" titleClassName="text-sm">
            What spent the money, rather than who was paid. Reading an episode aloud costs many
            times what writing it does, so a run&apos;s cost sits almost entirely in one row.
          </CardHeading>
          <CardContent>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-muted-foreground border-b">
                  <th className="text-left pb-3 font-semibold">Feature</th>
                  <th className="text-right pb-3 font-semibold">Calls</th>
                  <th className="text-right pb-3 font-semibold">Tokens</th>
                  <th className="text-right pb-3 font-semibold">Est. Cost</th>
                </tr>
              </thead>
              <tbody>
                {sourceRows.map((row) => (
                  <tr key={row.source} className="border-b border-border">
                    <td className="py-3 font-medium">
                      {labelForSource(row.source, catalogue)}
                      {row.unpriced > 0 && (
                        <span
                          className={`ml-2 ${WARN.text} font-normal`}
                          title={`${row.unpriced} of ${row.calls} rows have unknown cost and are excluded from the subtotal`}
                        >
                          {row.unpriced} unpriced
                        </span>
                      )}
                      {row.estimated > 0 && (
                        // Derived counts must never be shown as billed ones.
                        <span
                          className="ml-2 text-muted-foreground font-normal"
                          title={`${row.estimated} of ${row.calls} rows have token counts derived from audio duration rather than reported by the API`}
                        >
                          ~{row.estimated} est.
                        </span>
                      )}
                    </td>
                    <td className="py-3 text-right text-muted-foreground">{row.calls}</td>
                    <UsedCell {...row} />
                    <td className="py-3 text-right font-mono">
                      {fmtCost(row.cost)}
                      {row.unpriced > 0 && <span className={`ml-1 ${WARN.text}`}>+ unknown</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {records.length > 0 && (
        <Card>
          <CardHeading title="Recent calls" titleClassName="text-sm" />
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-muted-foreground border-b">
                    <th className="text-left px-4 py-3 font-semibold">Provider / model</th>
                    <th className="text-left px-4 py-3 font-semibold">Source</th>
                    <th className="text-right px-4 py-3 font-semibold">Tokens</th>
                    <th className="text-right px-4 py-3 font-semibold">Cost</th>
                    <th className="text-right px-4 py-3 font-semibold">When</th>
                  </tr>
                </thead>
                <tbody>
                  {records.slice(0, 20).map((record) => (
                    <tr key={record.id} className="border-b border-border hover:bg-muted">
                      <td className="px-4 py-3 font-mono">
                        {record.provider}/{record.model}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {labelForSource(record.source, catalogue)}
                        {record.timedOut ? ' (timed out)' : ''}
                      </td>
                      <UsedCell
                        tokens={record.totalTokens || 0}
                        audioSeconds={record.audioSeconds}
                        webSearches={record.webSearches}
                        className="px-4"
                      />
                      <td className="px-4 py-3 text-right font-mono">
                        {!hasKnownCost(record) ? (
                          <span title="Cost is unknown; excluded from the subtotal">unpriced</span>
                        ) : (
                          fmtCost(record.estimatedCostUsd)
                        )}
                      </td>
                      <td className="px-4 py-3 text-right text-muted-foreground">
                        {timeAgo(record.timestamp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {!loading && records.length === 0 && (
        <EmptyState
          title="No usage logged yet"
          description="Every call through the AI router records a row here. The Playground is the quickest way to make the first one."
          onRetry={retry}
        />
      )}

      {loading && (
        <div className="flex justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      )}
    </div>
  );
}
