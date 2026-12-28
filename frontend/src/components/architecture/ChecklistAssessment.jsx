/**
 * A design held against its provider's own framework: a score
 * for each pillar, and under it every line that made the score, with the
 * vendor's page for it. Nothing here says who reviewed it, because the lines
 * are there to be checked by whoever reads them.
 */
import React from 'react';
import { CheckCircle2, CircleDashed, CircleDot } from 'lucide-react';
import FrameworkRadar from '@/components/widgets/FrameworkRadar';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { assessmentName } from '@/config/wellArchitectedPillars';
import { formatIsoDay } from '@/lib/designDetails/isoDay';
import { scoreChecklist } from '@/lib/designDetails/checklistScore';

const RESULTS = {
  met: { label: 'In the design', Icon: CheckCircle2, tone: 'text-ok' },
  partly: { label: 'Partly', Icon: CircleDot, tone: 'text-warn' },
  open: { label: 'Yours to add', Icon: CircleDashed, tone: 'text-ink-2' },
};

/** What the lines come from, in words a reader knows. */
const LISTS = {
  aws: 'the questions AWS asks in its own reviews',
  azure: 'Microsoft’s own review checklist',
  gcp: 'the principles of Google’s own framework',
  finops: 'the capabilities in the FinOps Foundation’s framework',
};

/**
 * What a visitor should know before reading the score, for a framework that is
 * about more than a design. Each of the others is a list for one workload.
 */
const SCOPE_NOTES = {
  finops:
    'This framework describes how a whole team manages cloud cost, so one design covers only part of it and a low score is expected.',
};

const LINK = 'text-link underline-offset-2 hover:underline';

function OutLink({ href, className = '', children }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`${LINK} ${className}`}>
      {children}
    </a>
  );
}

function ChecklistLine({ entry }) {
  const { label, Icon, tone } = RESULTS[entry.result] ?? RESULTS.open;
  return (
    <li className="flex items-start gap-3">
      <Icon className={`mt-1 size-5 shrink-0 ${tone}`} aria-hidden="true" />
      <div className="min-w-0">
        <p className="m-0 text-ink">
          <OutLink href={entry.url} className="font-semibold">
            {[entry.code, entry.title].filter(Boolean).join(' ')}
          </OutLink>{' '}
          <span className={`font-semibold ${tone}`}>{label}.</span>
        </p>
        <p className="m-0 text-ink-2">{entry.why}</p>
      </div>
    </li>
  );
}

function PillarCard({ pillar }) {
  const { id, lines, checklistLength, label, score, docUrl } = pillar;
  return (
    <Card className="bg-card" data-testid={`waf-pillar-${id}`}>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-baseline justify-between gap-3 text-lg">
          <OutLink href={docUrl}>{label}</OutLink>
          <span className="shrink-0 font-semibold text-ink">{score} / 100</span>
        </CardTitle>
        {checklistLength > lines.length && (
          <p className="m-0 text-sm text-ink-2">
            {lines.length} of the {checklistLength} in the framework. The others are about how your
            team works, or about something this design does not do.
          </p>
        )}
      </CardHeader>
      <CardContent>
        <ul className="m-0 list-none space-y-4 p-0">
          {lines.map((entry) => (
            <ChecklistLine key={`${entry.code} ${entry.title}`} entry={entry} />
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function radarOf(pillars) {
  return {
    labels: pillars.map(({ label }) => label),
    datasets: [
      {
        label: 'Score',
        data: pillars.map(({ score }) => score),
        backgroundColor: 'rgba(59, 130, 246, 0.2)',
        borderColor: 'rgba(59, 130, 246, 1)',
        borderWidth: 2,
        pointBackgroundColor: 'rgba(59, 130, 246, 1)',
      },
    ],
  };
}

function Overall({ overall, framework, checkedOn }) {
  const scopeNote = SCOPE_NOTES[framework.provider];
  return (
    <Card className="bg-card">
      <CardHeader className="pb-2">
        <CardTitle className="text-lg">Overall</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-ink-2">
        <p className="m-0 text-4xl font-semibold text-ink" data-testid="waf-overall">
          {overall} <span className="text-base font-normal text-ink-2">/ 100</span>
        </p>
        {scopeNote && <p className="m-0">{scopeNote}</p>}
        <p className="m-0">
          This design was read against {LISTS[framework.provider]} on {formatIsoDay(checkedOn)}, one
          line at a time. A line counts as one when the design has it, a half when it has part of
          it, and nothing when it is left to you. The score is the share that counts.
        </p>
        <p className="m-0">
          It is about this design and not about your copy of it. The lines are from the{' '}
          <OutLink href={framework.frameworkUrl}>{framework.frameworkName}</OutLink>.
        </p>
      </CardContent>
    </Card>
  );
}

export default function ChecklistAssessment({ waf }) {
  const result = scoreChecklist(waf);
  if (!result) return null;
  const { framework, pillars, overall } = result;
  return (
    <section aria-label={`${assessmentName(framework.provider)} assessment`} className="space-y-6">
      <div className="grid items-start gap-6 md:grid-cols-2">
        <FrameworkRadar data={radarOf(pillars)} title={framework.frameworkName} max={100} />
        <Overall overall={overall} framework={framework} checkedOn={waf.checkedOn} />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {pillars.map((pillar) => (
          <PillarCard key={pillar.id} pillar={pillar} />
        ))}
      </div>
    </section>
  );
}
